const { randomUUID } = require('node:crypto');
const Workspace = require('../models/Workspace');
const Project = require('../models/Project');
const Scene = require('../models/Scene');
const Job = require('../models/Job');
const { encrypt, decrypt } = require('../utils/crypto');
const { MAX_SCENES } = require('../config/generationLimits');
const { problem, checkId, active, publicJob, transact, persist, publicSession, validateConfig, scenePatch, applyScenePatch, safeHttpsUrl, cancelSessionJobs } = require('../services/generationState');
const DEFAULT_SETTINGS = { defaultStyle: 'cinematic', defaultAspectRatio: '16:9', autoSave: true, notifications: false };
const STYLES = new Set(['cinematic', 'anime', '3d']);
const RATIOS = new Set(['16:9', '1:1', '9:16']);
const { reusableWork, requiresAcknowledgedRetry } = require('../services/imageState');
const { sceneData } = require('../services/sceneData');
const { missingSceneNumbers, retryWait } = require('../services/analysisCheckpoint');
function checkImageConfig() {
    if (process.env.IMAGE_WORKER_ENABLED === 'true') {
        try { require('../services/imageErrors').requireImageConfig(); }
        catch (error) { throw Object.assign(problem(503, error.message), { code: 'IMAGE_UNCONFIGURED' }); }
    }
}
async function workspaceFor(owner) { return Workspace.findOneAndUpdate({ owner }, { $setOnInsert: { owner } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }); }
function requireGeneration(workspace, req) {
    const g = workspace.generation;
    if (!g) throw problem(404, 'Start or resume a project first.');
    if (req.body?.sessionId && req.body.sessionId !== g.id) throw problem(409, 'Another project is active. Reload this project.');
    return g;
}
async function getSettings(req, res) {
    const workspace = await workspaceFor(req.user._id);
    res.json({ settings: { ...DEFAULT_SETTINGS, ...workspace.settings.toObject() } });
}

async function updateSettings(req, res) {
    const body = req.body || {};
    const update = {};
    if (Object.hasOwn(body, "defaultStyle")) {
        if (!STYLES.has(body.defaultStyle)) return res.status(400).json({ message: "Choose a supported default style." });
        update["settings.defaultStyle"] = body.defaultStyle;
    }
    if (Object.hasOwn(body, "defaultAspectRatio")) {
        if (!RATIOS.has(body.defaultAspectRatio)) return res.status(400).json({ message: "Choose a supported default aspect ratio." });
        update["settings.defaultAspectRatio"] = body.defaultAspectRatio;
    }
    for (const key of ["autoSave", "notifications"]) if (Object.hasOwn(body, key)) {
        if (typeof body[key] !== "boolean") return res.status(400).json({ message: `${key} must be true or false.` });
        update[`settings.${key}`] = body[key];
    }
    if (!Object.keys(update).length) return res.status(400).json({ message: "Provide a supported preference to update." });
    const workspace = await Workspace.findOneAndUpdate({ owner: req.user._id }, { $set: update, $setOnInsert: { owner: req.user._id } }, { upsert: true, returnDocument: "after", runValidators: true, setDefaultsOnInsert: true });
    res.json({ settings: { ...DEFAULT_SETTINGS, ...workspace.settings.toObject() } });
}

async function getDraft(req, res) {
    const workspace = await workspaceFor(req.user._id);
    const draft = workspace.draft ? { ...workspace.draft, script: decrypt(workspace.draft.scriptEncrypted || "") } : null;
    if (draft) delete draft.scriptEncrypted;
    res.json({ draft });
}

async function saveDraft(req, res) {
    const body = req.body || {};
    const { name = "", script = "", style = "cinematic", aspectRatio = "16:9", sceneCount = "auto" } = body;
    if (typeof name !== "string" || name.length > 120 || typeof script !== "string" || script.length > 100000 || !STYLES.has(style) || !RATIOS.has(aspectRatio)) return res.status(400).json({ message: "Draft contains invalid fields." });
    if (sceneCount !== "auto" && (!Number.isInteger(Number(sceneCount)) || Number(sceneCount) < 1 || Number(sceneCount) > MAX_SCENES)) return res.status(400).json({ message: `Scene count must be auto or between 1 and ${MAX_SCENES}.` });
    const draft = { name, scriptEncrypted: encrypt(script), style, aspectRatio, sceneCount, projectId: body.projectId || null, updatedAt: new Date() };
    await transact(req.user._id, async (workspace, db) => {
        if (draft.projectId) {
            checkId(draft.projectId);
            const project = await Project.findOne({ _id: draft.projectId, owner: req.user._id }).select('+generation').session(db);
            if (!project?.resumable || project.generation?.status !== 'draft') throw problem(409, 'This project is no longer being edited as a script draft.');
            project.generation.config = { name: name.trim() || project.title, scriptEncrypted: draft.scriptEncrypted, style, aspectRatio, sceneCount };
            project.scriptEncrypted = draft.scriptEncrypted; project.title = name.trim() || project.title;
            project.style = style; project.aspectRatio = aspectRatio;
            project.markModified('generation'); await project.save({ session: db });
            if (String(workspace.generation?.projectId) === project.id) {
                workspace.generation = project.generation;
                workspace.markModified('generation');
            }
        }
        workspace.draft = draft; await workspace.save({ session: db });
    });
    res.json({ draft: { name, script, style, aspectRatio, sceneCount, projectId: draft.projectId } });
}

async function clearDraft(req, res) {
    await Workspace.findOneAndUpdate({ owner: req.user._id }, { $set: { draft: null }, $setOnInsert: { owner: req.user._id } }, { upsert: true });
    res.json({ message: "Draft cleared." });
}

async function startGeneration(req, res) {
    validateConfig(req.body);
    const input = req.body;
    const generation = await transact(req.user._id, async (workspace, db) => {
        // A client retry of the same start request must not create a second project.
        if (input.requestId && workspace.generation?.requestId === input.requestId) return workspace.generation;
        if (input.requestId != null && (typeof input.requestId !== 'string' || input.requestId.length > 100)) throw problem(400, 'Invalid request ID.');
        await cancelSessionJobs(workspace, db);
        let projectId = null;
        if (input.projectId) {
            checkId(input.projectId);
            const project = await Project.findOne({ _id: input.projectId, owner: req.user._id, status: { $ne: 'completed' } }).session(db);
            if (!project) throw problem(404, 'Unfinished project not found.');
            projectId = project.id;
        }
        const g = { id: randomUUID(), requestId: input.requestId, projectId, config: { name: input.name.trim(), scriptEncrypted: encrypt(input.script.trim()), style: input.style || 'cinematic', aspectRatio: input.aspectRatio || '16:9', sceneCount: input.sceneCount ?? 'auto' }, status: 'draft', startedAt: new Date(), scenes: [], analysisJobId: null, imageJobId: null };
        workspace.draft = null;
        return persist(workspace, g, db);
    });
    res.status(201).json({ session: await publicSession(generation, req.user._id) });
}

async function getGeneration(req, res) {
    const workspace = await workspaceFor(req.user._id);
    let generation = workspace.generation;
    if (generation && !generation.projectId && generation.status !== 'complete') {
        generation = await transact(req.user._id, async (current, db) => {
            if (current.generation && !current.generation.projectId) return persist(current, current.generation, db);
            return current.generation;
        });
    }
    res.json({ session: await publicSession(generation, req.user._id) });
}

async function resumeGeneration(req, res) {
    checkId(req.params.projectId);
    const generation = await transact(req.user._id, async (workspace, db) => {
        const project = await Project.findOne({ _id: req.params.projectId, owner: req.user._id }).select('+generation').session(db);
        if (!project?.generation) throw problem(404, 'No saved generation session exists for this project.');
        if (String(workspace.generation?.projectId) === project.id) {
            if (workspace.generation.status === 'draft') {
                workspace.draft = { ...workspace.generation.config, projectId: project.id, updatedAt: new Date() };
                await workspace.save({ session: db });
            }
            return workspace.generation;
        }
        await cancelSessionJobs(workspace, db);
        if (project.generation.status === 'draft') workspace.draft = { ...project.generation.config, projectId: project.id, updatedAt: new Date() };
        if (project.generation.status === 'complete') {
            workspace.generation = project.generation;
            await workspace.save({ session: db });
            return project.generation;
        }
        return persist(workspace, project.generation, db);
    });
    res.json({ session: await publicSession(generation, req.user._id) });
}

async function enqueue(req, res, type) {
    if (type === 'image-generation') checkImageConfig();
    if (type === 'script-analysis' && process.env.GROQ_WORKER_ENABLED === 'true' && (!process.env.GROQ_API_KEY?.trim() || !process.env.INTERNAL_JOB_TOKEN?.trim())) throw Object.assign(problem(503, 'Script analysis is not configured. Ask the administrator to configure the server-side Groq worker.'), { code: 'ANALYSIS_UNCONFIGURED' });
    const result = await transact(req.user._id, async (workspace, db) => {
        const g = requireGeneration(workspace, req);
        const key = type === 'script-analysis' ? 'analysisJobId' : 'imageJobId';
        const prior = g[key] ? await Job.findOne({ _id: g[key], owner: req.user._id }).select('+imageWork').session(db) : null;
        if (active(prior) || (prior?.status === 'completed' && (type === 'script-analysis' || ['images-complete', 'complete'].includes(g.status)))) return { job: prior, generation: g };
        if (type === 'image-generation' && prior && ['failed', 'cancelled'].includes(prior.status)) {
            if (requiresAcknowledgedRetry(prior) && req.body?.retryUncertain !== true) throw problem(409, 'The previous image request may have incurred a charge. Check provider usage, then explicitly retry unfinished scenes.');
        }
        if (g.status === 'complete') throw problem(409, 'This storyboard is already complete.');
        if (type === 'image-generation' && (!g.scenes?.length || g.scenes.length > MAX_SCENES || g.status === 'analyzing' || missingSceneNumbers(g).length)) throw problem(409, 'Complete scene analysis first. Retry missing scenes before generating images.');
        if (type === 'script-analysis') {
            if (g.status === 'generating') throw problem(409, 'Stop image generation before retrying analysis.');
            const wait = retryWait(g);
            if (wait) { res.set('Retry-After', String(Math.ceil(wait / 1000))); throw problem(429, 'Groq requested a cooldown. Wait before retrying failed scenes.'); }
            // Checkpoints, prior image-work references and scene edits/images
            // survive explicit retry.
        }
        // persist also promotes legacy workspace-only sessions to durable projects.
        await persist(workspace, g, db);
        const [job] = await Job.create([{ owner: req.user._id, project: g.projectId, type, payload: { sessionId: g.id },
            imageWork: type === 'image-generation' && prior?.errorCode !== 'IMAGE_RECOVERY_REQUIRED' ? reusableWork(prior, g.scenes) : [] }], { session: db });
        g[key] = job.id;
        g.status = type === 'script-analysis' ? 'analyzing' : 'generating';
        g.scenes = g.scenes.map((s) => ({ ...s, imageStatus: s.image && !s.imageStale ? 'done' : 'pending' }));
        await persist(workspace, g, db);
        return { job, generation: g };
    });
    res.status(202).json({ job: publicJob(result.job), session: await publicSession(result.generation, req.user._id) });
}
const enqueueAnalysis = (req, res) => enqueue(req, res, 'script-analysis');
const enqueueImages = (req, res) => enqueue(req, res, 'image-generation');

async function updateGenerationScene(req, res) {
    const patch = scenePatch(req.body);
    const generation = await transact(req.user._id, async (workspace, db) => {
        const g = requireGeneration(workspace, req);
        if (['analyzing', 'generating', 'complete'].includes(g.status)) throw problem(409, 'Stop generation before editing scenes.');
        const scene = g.scenes.find((s) => s.id === req.params.sceneId);
        if (!scene) throw problem(404, 'Scene not found.');
        if (g.analysisRecovery && ((patch.number != null && patch.number !== scene.number) || (patch.order != null && patch.order !== scene.order))) throw problem(400, 'Scene numbers cannot change during analysis recovery.');
        applyScenePatch(scene, patch);
        if (scene.imageStale) { scene.imageStatus = 'pending'; g.status = missingSceneNumbers(g).length ? 'analysis-partial' : 'analyzed'; }
        return persist(workspace, g, db);
    });
    res.json({ session: await publicSession(generation, req.user._id) });
}

async function saveSessionDraft(req, res) {
    validateConfig(req.body);
    const input = req.body;
    await transact(req.user._id, async (workspace, db) => {
        const g = requireGeneration(workspace, req);
        if (g.status === 'complete') throw problem(409, 'This storyboard is already complete.');
        await cancelSessionJobs(workspace, db);
        g.config = { name: input.name.trim(), scriptEncrypted: encrypt(input.script.trim()), style: input.style || 'cinematic', aspectRatio: input.aspectRatio || '16:9', sceneCount: input.sceneCount ?? 'auto' };
        g.scenes = []; g.status = 'draft'; g.analysisJobId = null; g.imageJobId = null;
        delete g.consistency; delete g.analysis; delete g.analysisRecovery;
        await persist(workspace, g, db);
        workspace.draft = { ...g.config, projectId: g.projectId, updatedAt: new Date() };
        await persist(workspace, null, db);
    });
    res.json({ message: 'Script saved as a draft.' });
}

async function clearGeneration(req, res) {
    await transact(req.user._id, async (workspace, db) => {
        if (workspace.generation) requireGeneration(workspace, req);
        await cancelSessionJobs(workspace, db);
        await persist(workspace, null, db);
    });
    res.json({ message: 'Generation session cleared. The unfinished project remains saved.' });
}

async function completeGeneration(req, res) {
    const result = await transact(req.user._id, async (workspace, db) => {
        const g = requireGeneration(workspace, req);
        if (g.status === 'complete') return { generation: g, project: await Project.findOne({ _id: g.projectId, owner: req.user._id }).session(db) };
        const job = g.imageJobId ? await Job.findOne({ _id: g.imageJobId, owner: req.user._id }).session(db) : null;
        if (g.status !== 'images-complete' || job?.status !== 'completed' || !g.scenes?.length || g.scenes.some((s) => s.imageStatus !== 'done' || s.imageStale || !safeHttpsUrl(s.image))) throw problem(409, 'Finish image generation before saving the storyboard.');
        await persist(workspace, g, db);
        await Scene.deleteMany({ project: g.projectId, owner: req.user._id }, { session: db });
        await Scene.insertMany(g.scenes.map(sceneData).map(({ id, _id, ...scene }) => ({ ...scene, owner: req.user._id, project: g.projectId })), { session: db });
        g.status = 'complete'; g.completedAt = new Date();
        await persist(workspace, g, db);
        return { generation: g, project: await Project.findOne({ _id: g.projectId, owner: req.user._id }).session(db) };
    });
    res.status(201).json({ project: result.project, session: await publicSession(result.generation, req.user._id) });
}

async function enqueueSceneRegeneration(req, res) {
    checkImageConfig();
    checkId(req.params.sceneId);
    const job = await transact(req.user._id, async (_workspace, db) => {
        const scene = await Scene.findOne({ _id: req.params.sceneId, owner: req.user._id }).session(db);
        if (!scene) throw problem(404, 'Scene not found.');
        const existing = await Job.findOne({ owner: req.user._id, 'payload.sceneId': scene.id, type: 'image-regeneration', status: { $in: ['queued', 'processing'] } }).session(db);
        if (existing) return existing;
        const previous = await Job.findOne({ owner: req.user._id, 'payload.sceneId': scene.id, type: 'image-regeneration', status: { $in: ['failed', 'cancelled'] } }).sort({ createdAt: -1 }).select('+imageWork').session(db);
        const [created] = await Job.create([{ owner: req.user._id, project: scene.project, type: 'image-regeneration', payload: { sceneId: scene.id, revision: scene.revision || 0 },
            imageWork: previous?.errorCode === 'IMAGE_RECOVERY_REQUIRED' ? [] : reusableWork(previous, [scene]) }], { session: db });
        scene.imageStatus = 'generating'; await scene.save({ session: db });
        return created;
    });
    res.status(202).json({ job: publicJob(job) });
}

async function getJob(req, res) {
    checkId(req.params.jobId);
    const job = await Job.findOne({ _id: req.params.jobId, owner: req.user._id });
    if (!job) throw problem(404, 'Job not found.');
    res.json({ job: publicJob(job) });
}

async function cancelJob(req, res) {
    checkId(req.params.jobId);
    const job = await transact(req.user._id, async (workspace, db) => {
        const current = await Job.findOne({ _id: req.params.jobId, owner: req.user._id }).session(db);
        if (!current) throw problem(404, 'Job not found.');
        if (!active(current)) return current;
        current.status = 'cancelled'; current.error = 'Cancelled by user.'; current.completedAt = new Date(); current.leaseExpiresAt = null;
        await current.save({ session: db });
        await require('../services/jobLifecycle').settleContext(workspace, current, db, true);
        return current;
    });
    res.json({ job: publicJob(job) });
}

async function deleteAccount(req, res) {
    await transact(req.user._id, async (_workspace, db) => {
        for (const Model of [Project, Scene, Job, Workspace]) await Model.deleteMany({ owner: req.user._id }, { session: db });
        await require('../models/User').deleteOne({ _id: req.user._id }, { session: db });
    });
    res.json({ message: 'Account and associated ScriptVision data deleted.' });
}

module.exports = { getSettings, updateSettings, getDraft, saveDraft, clearDraft, startGeneration, getGeneration, resumeGeneration, enqueueAnalysis, updateGenerationScene, saveSessionDraft, clearGeneration, enqueueImages, completeGeneration, enqueueSceneRegeneration, getJob, cancelJob, deleteAccount };
