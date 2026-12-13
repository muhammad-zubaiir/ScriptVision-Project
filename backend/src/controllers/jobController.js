const { randomUUID } = require('node:crypto');
const Job = require('../models/Job');
const Scene = require('../models/Scene');
const Project = require('../models/Project');
const { decrypt } = require('../utils/crypto');
const { LEASE_MS, MAX_SCENES } = require('../config/generationLimits');
const { problem, checkId, publicJob, jobKey, transact, persist, normalizeScenes, safeHttpsUrl, scenePatch } = require('../services/generationState');
const { recoverExpiredJobs, settleContext } = require('../services/jobLifecycle');
const { MESSAGES, analysisFailure } = require('../services/analysisErrors');
const { validateConsistency } = require('../services/storyboardAnalysis');
const { checkpointImage, assetMetadata, replaceImage, saveContinuityFrame } = require('../services/imageState');
const { MESSAGES: IMAGE_MESSAGES } = require('../services/imageErrors');
const TYPES = new Set(['script-analysis', 'image-generation', 'image-regeneration']);
const { sceneData } = require('../services/sceneData');
const { applyAnalysisCheckpoint, missingSceneNumbers, analysisResume } = require('../services/analysisCheckpoint');
const { updateCharacterIdentity, preserveCharacterIdentity } = require('../services/characterIdentity');

function context(workspace, job) {
    const g = workspace.generation;
    if (!g || g[jobKey(job.type)] !== job.id || (job.payload.sessionId && g.id !== job.payload.sessionId)) throw problem(409, 'This job is no longer active for this generation session.');
    return g;
}

async function claim(req, res) {
    if (req.query.type && !TYPES.has(req.query.type)) throw problem(400, 'Unsupported job type.');
    await recoverExpiredJobs();
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = await Job.findOne({ status: 'queued', ...(req.query.type ? { type: req.query.type } : {}) }).sort({ createdAt: 1 });
        if (!candidate) break;
        const result = await transact(candidate.owner, async (workspace, db) => {
            const job = await Job.findOne({ _id: candidate.id, status: 'queued' }).select('+claimToken +imageWork').session(db);
            if (!job) return null;
            let payload;
            try {
                if (job.type === 'image-regeneration') {
                    const scene = await Scene.findOne({ _id: job.payload.sceneId, owner: job.owner }).session(db).lean();
                    const project = scene ? await Project.findOne({ _id: scene.project, owner: job.owner }).select('title style aspectRatio +generation +scriptEncrypted').session(db).lean() : null;
                    if (!scene || !project) throw problem(409, 'Scene or project no longer exists.');
                    if (job.payload.revision != null && job.payload.revision !== (scene.revision || 0)) throw problem(409, 'Scene changed before regeneration began.');
                    payload = { scene: sceneData(scene), project: { id: String(project._id), title: project.title, style: project.style, aspectRatio: project.aspectRatio }, consistency: project.generation?.consistency,
                        originalScript: project.generation?.consistency?.visual ? undefined : decrypt(project.scriptEncrypted || '') };
                } else {
                    const g = context(workspace, job);
                    const { scriptEncrypted, ...config } = g.config;
                    payload = { config };
                    if (job.type === 'script-analysis') { payload.config.script = decrypt(scriptEncrypted || ''); payload.resume = analysisResume(g); }
                    else { payload.scenes = g.scenes.map(sceneData); payload.consistency = g.consistency;
                        if (!g.consistency?.visual) payload.originalScript = decrypt(scriptEncrypted || ''); }
                }
            } catch (error) {
                if (!error.status) throw error;
                job.status = 'failed'; job.error = 'Job input is no longer available.'; job.errorCode = 'JOB_INPUT_STALE'; job.completedAt = new Date();
                await job.save({ session: db });
                await settleContext(workspace, job, db);
                return null;
            }
            job.status = 'processing'; job.progress = Math.max(1, job.progress);
            job.attempts += 1; job.startedAt = new Date(); job.leaseExpiresAt = new Date(Date.now() + LEASE_MS);
            job.claimToken = randomUUID(); job.claimedBy = String(req.get('x-worker-id') || 'worker').slice(0, 120); job.error = ''; job.errorCode = '';
            if (job.type !== 'script-analysis') payload.imageWork = job.imageWork || [];
            await job.save({ session: db });
            return { job: { ...publicJob(job), claimToken: job.claimToken, leaseExpiresAt: job.leaseExpiresAt }, payload };
        });
        if (result) return res.json(result);
    }
    res.status(204).end();
}

async function callback(req, res, operation) {
    checkId(req.params.jobId);
    const existing = await Job.findById(req.params.jobId).select('owner');
    if (!existing) throw problem(404, 'Job not found.');
    const result = await transact(existing.owner, async (workspace, db) => {
        const job = await Job.findById(req.params.jobId).select('+claimToken +imageWork').session(db);
        if (!job) throw problem(404, 'Job not found.');
        const token = req.get('x-claim-token') || req.body?.claimToken;
        // Legacy first-attempt workers remain compatible. Reclaims require a token.
        if ((token && token !== job.claimToken) || (job.attempts > 1 && token !== job.claimToken)) throw problem(409, 'Worker claim is stale.');
        if (operation === 'complete' && job.status === 'completed') return publicJob(job);
        if (job.status !== 'processing' || (job.leaseExpiresAt && job.leaseExpiresAt <= new Date())) throw problem(409, 'Job is not active or its lease has expired.');
        await operations[operation](req.body || {}, workspace, job, db);
        await job.save({ session: db });
        return publicJob(job);
    });
    res.json({ job: result });
}

function mergeImages(g, images, complete = false) {
    if (!Array.isArray(images) || images.length > MAX_SCENES) throw problem(400, 'Provide a bounded list of scene image results.');
    const seen = new Set();
    for (const entry of images) {
        const scene = entry && g.scenes.find((s) => s.id === entry.sceneId);
        if (!scene || seen.has(entry.sceneId) || !safeHttpsUrl(entry.image)) throw problem(400, 'Image results must have unique known scene IDs and HTTPS URLs.');
        seen.add(entry.sceneId);
        if (entry.prompt != null) { scene.prompt = scenePatch({ prompt: entry.prompt }).prompt; scene.promptDirty = !scene.prompt; }
        saveContinuityFrame(g.consistency, scene, entry.continuityFrame);
        replaceImage(scene, entry.image, entry.asset ? assetMetadata(entry.asset) : null);
    }
    if (complete && g.scenes.some((s) => s.imageStatus !== 'done' || s.imageStale || !safeHttpsUrl(s.image))) throw problem(400, 'Some scenes still need generated images.');
}

const operations = {
    async progress(body, workspace, job, db) {
        if (!Number.isInteger(body.progress) || body.progress < 1 || body.progress > 99) throw problem(400, 'Progress must be an integer from 1 to 99.');
        if (job.type === 'script-analysis') {
            const g = context(workspace, job);
            if (body.analysisCheckpoint) { applyAnalysisCheckpoint(g, body.analysisCheckpoint); await persist(workspace, g, db); }
        } else if (job.type === 'image-generation') {
            const g = context(workspace, job);
            if (body.consistency && !g.consistency?.visual) g.consistency = preserveCharacterIdentity(g.consistency, validateConsistency(body.consistency));
            if (body.work) checkpointImage(job, g.scenes, body.work, g.consistency);
            if (body.images != null) mergeImages(g, body.images);
            if (body.scenes != null) {
                if (!Array.isArray(body.scenes) || body.scenes.length > MAX_SCENES) throw problem(400, 'Invalid scene status list.');
                const seen = new Set();
                for (const entry of body.scenes) {
                    const scene = entry && g.scenes.find((s) => s.id === entry.sceneId);
                    if (!scene || seen.has(entry.sceneId) || !['pending', 'generating', 'error'].includes(entry.status)) throw problem(400, 'Invalid scene status.');
                    seen.add(entry.sceneId);
                    if (scene.imageStatus !== 'done') scene.imageStatus = entry.status;
                }
            }
            await persist(workspace, g, db);
        } else if (job.type === 'image-regeneration' && (body.work || body.consistency)) {
            const scene = await Scene.findOne({ _id: job.payload.sceneId, owner: job.owner }).session(db);
            if (!scene || (scene.revision || 0) !== job.payload.revision) throw problem(409, 'Scene changed during regeneration.');
            if (body.work) {
                const project = body.work.continuityFrame ? await Project.findOne({ _id: scene.project, owner: job.owner }).select('+generation').session(db) : null;
                checkpointImage(job, [scene], body.work, project?.generation?.consistency);
            }
            if (body.consistency) {
                const consistency = validateConsistency(body.consistency);
                const project = await Project.findOne({ _id: scene.project, owner: job.owner }).select('+generation').session(db);
                if (!project.generation?.consistency?.visual) {
                    project.generation = { ...(project.generation || {}), consistency: preserveCharacterIdentity(project.generation?.consistency, consistency) };
                    project.markModified('generation'); await project.save({ session: db });
                }
            }
        }
        job.progress = Math.max(job.progress, body.progress);
        job.leaseExpiresAt = new Date(Date.now() + LEASE_MS);
    },
    async heartbeat(_body, _workspace, job) { job.leaseExpiresAt = new Date(Date.now() + LEASE_MS); },
    async complete(body, workspace, job, db) {
        if (job.type === 'script-analysis') {
            const g = context(workspace, job);
            if (g.analysisRecovery) {
                applyAnalysisCheckpoint(g, { count: g.analysisRecovery.count, scenes: body.scenes });
                if (missingSceneNumbers(g).length) throw problem(400, 'Analysis is incomplete. Retry missing scenes.');
                delete g.analysisRecovery.retryAt;
            } else g.scenes = normalizeScenes(body.scenes, g.config.sceneCount);
            if (body.consistency != null) {
                try {
                    const incoming = validateConsistency(body.consistency);
                    // A completion/retry may not replace identities locked by
                    // the first checkpoint with a newly generated profile.
                    g.consistency = preserveCharacterIdentity(g.consistency, incoming);
                    g.consistency = updateCharacterIdentity(g.consistency, g.analysisRecovery?.plannedScenes, g.scenes);
                } catch { throw problem(400, 'Invalid visual consistency metadata.'); }
                if (g.scenes.some((scene) => !scene.prompt && !scene.promptDirty)) throw problem(400, 'Every analyzed scene requires an image prompt.');
                g.analysis = { provider: 'groq', model: typeof body.analysis?.model === 'string' ? body.analysis.model.slice(0, 100) : 'unknown', promptVersion: g.consistency.visual ? 3 : 2 };
            }
            g.status = 'analyzed'; g.analyzedAt = new Date();
            await persist(workspace, g, db);
        } else if (job.type === 'image-generation') {
            const g = context(workspace, job);
            mergeImages(g, body.images, true);
            g.status = 'images-complete';
            await persist(workspace, g, db);
        } else {
            if (!safeHttpsUrl(body.image)) throw problem(400, 'A valid HTTPS image URL is required.');
            const scene = await Scene.findOne({ _id: job.payload.sceneId, owner: job.owner }).session(db);
            if (!scene) throw problem(404, 'Scene not found.');
            if (job.payload.revision != null && job.payload.revision !== scene.revision) throw problem(409, 'Scene has changed since generation started.');
            if (body.prompt != null) { scene.prompt = scenePatch({ prompt: body.prompt }).prompt; scene.promptDirty = !scene.prompt; }
            replaceImage(scene, body.image, body.asset ? assetMetadata(body.asset) : null);
            if (body.continuityFrame) {
                const project = await Project.findOne({ _id: scene.project, owner: job.owner }).select('+generation').session(db);
                saveContinuityFrame(project.generation?.consistency, scene, body.continuityFrame);
                project.markModified('generation'); await project.save({ session: db });
            }
            await scene.save({ session: db });
            await Project.updateOne({ _id: scene.project, owner: job.owner }, { $set: { updatedAt: new Date() } }, { session: db });
        }
        job.status = 'completed'; job.progress = 100; job.error = ''; job.errorCode = ''; job.completedAt = new Date(); job.leaseExpiresAt = null;
    },
    async fail(body, workspace, job, db) {
        const messages = job.type === 'script-analysis' ? MESSAGES : IMAGE_MESSAGES;
        if (job.type === 'script-analysis') body = { ...body, code: analysisFailure(body.code)?.errorCode || body.code };
        const message = Object.hasOwn(messages, body.code || '') ? messages[body.code] : 'Background processing failed. Please retry.';
        job.status = 'failed'; job.error = message; job.errorCode = Object.hasOwn(messages, body.code || '') ? body.code : 'JOB_FAILED'; job.completedAt = new Date(); job.leaseExpiresAt = null;
        if (job.type === 'script-analysis') {
            const g = context(workspace, job);
            if (g.analysisRecovery && /^GROQ_(?:RATE_|USAGE_LIMIT)/.test(job.errorCode) && Number.isFinite(body.retryAfterMs) && body.retryAfterMs > 0) {
                g.analysisRecovery.retryAt = new Date(Date.now() + Math.min(body.retryAfterMs, 7 * 86400000)).toISOString();
            }
        }
        await settleContext(workspace, job, db);
    },
};
module.exports = { claim, progress: (req, res) => callback(req, res, 'progress'), heartbeat: (req, res) => callback(req, res, 'heartbeat'), complete: (req, res) => callback(req, res, 'complete'), fail: (req, res) => callback(req, res, 'fail') };
