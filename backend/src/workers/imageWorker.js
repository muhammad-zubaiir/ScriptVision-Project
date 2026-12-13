const { randomUUID, createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { createInternalClient, WorkerError, workerOptions } = require('./analysisWorker');
const { createAgnesService } = require('../services/agnesService');
const { createCloudinaryService } = require('../services/cloudinaryService');
const { createImageSpool } = require('../services/imageSpool');
const { createImagePromptBuilder } = require('../services/imagePrompt');
const { inspectImage } = require('../services/imageBytes');
const { ImageError, requireImageConfig } = require('../services/imageErrors');
const { MAX_SCENES } = require('../config/generationLimits');

function createImageWorker({ client, agnes = createAgnesService(), cloudinary = createCloudinaryService(),
    spool = createImageSpool(), buildPrompt = createImagePromptBuilder(), prepareContinuity = async (consistency) => consistency, heartbeatMs = 10000, jobTimeoutMs,
} = {}) {
    async function runOnce(signal) {
        const claimed = await client.claim(signal);
        if (!claimed) return 'idle';
        const { job, payload } = claimed;
        if (!['image-generation', 'image-regeneration'].includes(job.type) || !job.claimToken) throw new WorkerError(409);
        const single = job.type === 'image-regeneration';
        const scenes = single ? [payload.scene] : payload.scenes;
        const config = single ? payload.project : payload.config;
        const controller = new AbortController();
        const deadline = AbortSignal.timeout(jobTimeoutMs ?? Math.max(2 * 60 * 60 * 1000, (Array.isArray(scenes) ? scenes.length : 1) * 12 * 60 * 1000));
        const workSignal = AbortSignal.any([controller.signal, deadline, ...(signal ? [signal] : [])]);
        let heartbeat;
        let done = 0;
        const results = [];
        const errors = [];
        const completedOperations = [];
        const progress = (body = {}) => client.update(job, 'progress', { progress: Math.max(1, Math.min(99, Math.round(99 * done / scenes.length))), ...body }, workSignal);
        try {
            await client.update(job, 'heartbeat', {}, workSignal);
            heartbeat = (async () => {
                try {
                    while (!workSignal.aborted) {
                        await delay(heartbeatMs, undefined, { signal: workSignal });
                        await client.update(job, 'heartbeat', {}, workSignal);
                    }
                } catch (error) { if (!workSignal.aborted) controller.abort(error); }
            })();
            if (!Array.isArray(scenes) || !scenes.length || scenes.length > MAX_SCENES) throw new ImageError('IMAGE_PROMPT');
            let consistency = payload.consistency;
            // Upload-only recovery needs no new AI calls or altered profiles.
            const needsPrompt = scenes.some((s) => (single || !s.image || s.imageStale || s.imageStatus !== 'done')
                && !(payload.imageWork || []).some((w) => w.sceneId === String(s.id || s._id) && w.revision === (s.revision || 0)));
            if (needsPrompt) {
                consistency = await prepareContinuity(consistency, payload.originalScript, config, { signal: workSignal });
                if (consistency !== payload.consistency) await progress({ consistency });
            }
            for (const scene of scenes) {
                workSignal.throwIfAborted();
                const sceneId = String(scene.id || scene._id);
                if (!single && scene.image && !scene.imageStale && scene.imageStatus === 'done') { done++; await progress(); continue; }
                try {
                    let work = (payload.imageWork || []).find((entry) => entry.sceneId === sceneId && entry.revision === (scene.revision || 0));
                    let providerPrompt;
                    if (!work) {
                        const prepared = await buildPrompt(scene, config, consistency, { signal: workSignal });
                        providerPrompt = prepared.providerPrompt;
                        work = { sceneId, revision: scene.revision || 0, operationId: randomUUID(), phase: 'reserved',
                            prompt: prepared.prompt, promptHash: createHash('sha256').update(providerPrompt).digest('hex'),
                            ...(prepared.continuityFrame ? { continuityFrame: prepared.continuityFrame } : {}) };
                        await progress({ work }); // Must be durable BEFORE a potentially billable request.
                        workSignal.throwIfAborted();
                    } else if (work.phase === 'reserved' && !await spool.read(work.operationId)) {
                        throw new ImageError('IMAGE_OUTCOME_UNKNOWN');
                    }
                    let asset = work.asset;
                    if (work.phase !== 'uploaded') {
                        let bytes = await spool.read(work.operationId);
                        if (!bytes) {
                            if (!providerPrompt || work.phase !== 'reserved') throw new ImageError('IMAGE_RECOVERY_REQUIRED');
                            const generated = await agnes.generate(providerPrompt, config.aspectRatio, { signal: workSignal });
                            bytes = generated.data;
                            try { await spool.save(work.operationId, bytes); }
                            catch { throw new ImageError('IMAGE_RECOVERY_REQUIRED'); }
                        }
                        workSignal.throwIfAborted();
                        const original = inspectImage(bytes);
                        if (work.original && work.original.sha256 !== original.sha256) throw new ImageError('IMAGE_RECOVERY_REQUIRED');
                        work = { ...work, phase: 'generated', original };
                        await progress({ work });
                        asset = await cloudinary.upload(bytes, `scriptvision/${work.operationId}`, { signal: workSignal });
                        workSignal.throwIfAborted();
                        work = { ...work, phase: 'uploaded', asset };
                        await progress({ work });
                    }
                    const result = { sceneId, image: asset.secureUrl, asset, prompt: work.prompt,
                        ...(work.continuityFrame ? { continuityFrame: work.continuityFrame } : {}) };
                    if (!single) await progress({ images: [result] }); // Save each image immediately.
                    results.push(result); done++;
                    completedOperations.push(work.operationId);
                    await progress();
                    if (!single) await spool.remove(work.operationId).catch(() => {});
                } catch (error) {
                    workSignal.throwIfAborted();
                    if (error instanceof WorkerError) throw error;
                    errors.push(error instanceof ImageError ? error : new ImageError('IMAGE_INVALID'));
                    if (!single) await progress({ scenes: [{ sceneId, status: 'error' }] });
                    if (!['IMAGE_INVALID', 'IMAGE_PROMPT', 'IMAGE_UPLOAD'].includes(error.code)) break;
                }
            }
            workSignal.throwIfAborted();
            if (errors.length) throw errors[0];
            await client.update(job, 'complete', single ? results[0] : { images: results }, workSignal);
            for (const id of completedOperations) await spool.remove(id).catch(() => {});
            return 'completed';
        } catch (error) {
            if (signal?.aborted || controller.signal.aborted || error instanceof WorkerError) return 'interrupted';
            const code = deadline.aborted ? 'IMAGE_TIMEOUT'
                : error.code?.startsWith('GROQ_RATE_') || error.code === 'GROQ_USAGE_LIMIT' ? 'IMAGE_PROMPT_RATE_LIMIT'
                    : error.code?.startsWith('GROQ_') ? 'IMAGE_PROMPT' : error.code || 'IMAGE_PARTIAL';
            try { await client.update(job, 'fail', { code }, signal); } catch { return 'interrupted'; }
            return 'failed';
        } finally {
            controller.abort();
            await heartbeat;
        }
    }
    return { runOnce };
}

function startImageWorker(options = {}) {
    requireImageConfig();
    const settings = { ...workerOptions(), ...options };
    const controller = new AbortController();
    // One sequential lane shares pacing across full batches and regenerations.
    const agnes = createAgnesService();
    const cloudinary = createCloudinaryService();
    const workers = ['image-generation', 'image-regeneration'].map((jobType) => createImageWorker({
        client: createInternalClient({ ...settings, jobType }), agnes, cloudinary,
    }));
    const done = (async () => {
        while (!controller.signal.aborted) {
            for (const worker of workers) {
                if (controller.signal.aborted) break;
                try { await worker.runOnce(controller.signal); }
                catch { if (!controller.signal.aborted) console.error('Image worker could not reach the job API.'); }
            }
            try { await delay(settings.pollMs, undefined, { signal: controller.signal }); } catch { break; }
        }
    })();
    return { stop: () => controller.abort(), done };
}
module.exports = { createImageWorker, startImageWorker };
