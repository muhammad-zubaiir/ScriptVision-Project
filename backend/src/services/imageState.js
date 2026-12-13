const { problem, safeHttpsUrl, scenePatch } = require('./generationState');
const PHASES = ['reserved', 'generated', 'uploaded'];
const { validateVisual, hash } = require('./visualContinuity');
function saveContinuityFrame(consistency, scene, frame) {
    if (!frame) return;
    if (!consistency?.visual || frame.sceneNumber !== scene.number || frame.promptHash !== hash(scene.prompt)
        || frame.descriptionHash !== hash(scene.description)) throw problem(409, 'Visual continuity context is stale.');
    const checked = validateVisual({ ...consistency.visual, frames: [frame] }).frames[0];
    consistency.visual.frames = [...consistency.visual.frames.filter((f) => f.sceneNumber !== scene.number), checked].sort((a, b) => a.sceneNumber - b.sceneNumber);
}
function originalMetadata(value) {
    if (!value || !['png', 'jpg', 'webp'].includes(value.format) || !/^[a-f0-9]{64}$/.test(value.sha256 || '')
        || ['width', 'height', 'bytes'].some((key) => !Number.isSafeInteger(value[key]) || value[key] <= 0)
        || value.bytes > 30000000 || value.width * value.height > 100000000) throw problem(400, 'Invalid original image metadata.');
    return Object.fromEntries(['format', 'sha256', 'width', 'height', 'bytes'].map((key) => [key, value[key]]));
}
function assetMetadata(value) {
    const original = originalMetadata(value);
    if (!safeHttpsUrl(value.secureUrl) || new URL(value.secureUrl).hostname !== 'res.cloudinary.com'
        || !/^scriptvision\/[a-f0-9-]{36}$/.test(value.publicId || '')
        || typeof value.assetId !== 'string' || !value.assetId || value.assetId.length > 200
        || !Number.isSafeInteger(value.version) || value.version < 1) throw problem(400, 'Invalid stored image metadata.');
    return { ...original, secureUrl: value.secureUrl, publicId: value.publicId, assetId: value.assetId, version: value.version };
}
function checkpointImage(job, scenes, entry, consistency) {
    const scene = scenes.find((s) => String(s.id || s._id) === entry?.sceneId);
    if (!scene || entry.revision !== (scene.revision || 0) || !/^[a-f0-9-]{36}$/.test(entry.operationId || '') || !PHASES.includes(entry.phase)) throw problem(409, 'Image checkpoint is stale or invalid.');
    const work = [...(job.imageWork || [])];
    const index = work.findIndex((item) => item.sceneId === entry.sceneId);
    const previous = work[index];
    if (previous && (previous.operationId !== entry.operationId || previous.revision !== entry.revision)) throw problem(409, 'Another image operation owns this scene.');
    if (!previous && entry.phase !== 'reserved') throw problem(409, 'Reserve the image operation first.');
    if (previous && PHASES.indexOf(entry.phase) < PHASES.indexOf(previous.phase)) return;
    if (previous && PHASES.indexOf(entry.phase) > PHASES.indexOf(previous.phase) + 1) throw problem(409, 'Image checkpoint skipped a step.');
    const prompt = scenePatch({ prompt: entry.prompt }).prompt;
    if (!prompt || !/^[a-f0-9]{64}$/.test(entry.promptHash || '')) throw problem(400, 'Image checkpoint needs its prompt.');
    if (previous && (previous.promptHash !== entry.promptHash || previous.prompt !== prompt)) throw problem(409, 'Image prompt changed during generation.');
    const next = { sceneId: entry.sceneId, operationId: entry.operationId, revision: entry.revision, phase: entry.phase, prompt, promptHash: entry.promptHash };
    if (entry.continuityFrame) {
        const copy = structuredClone(consistency);
        saveContinuityFrame(copy, { ...(typeof scene.toObject === 'function' ? scene.toObject() : scene), prompt }, entry.continuityFrame);
        next.continuityFrame = copy.visual.frames.find((f) => f.sceneNumber === scene.number);
    }
    if (previous && JSON.stringify(previous.continuityFrame) !== JSON.stringify(next.continuityFrame)) throw problem(409, 'Visual continuity changed during generation.');
    if (entry.phase !== 'reserved') next.original = originalMetadata(entry.original);
    if (previous?.original && JSON.stringify(next.original) !== JSON.stringify(previous.original)) throw problem(409, 'Original image changed.');
    if (entry.phase === 'uploaded') {
        next.asset = assetMetadata(entry.asset);
        if (next.asset.publicId !== `scriptvision/${entry.operationId}` || JSON.stringify(originalMetadata(next.asset)) !== JSON.stringify(next.original)) throw problem(400, 'Uploaded image does not match the generated original.');
    }
    if (index < 0) work.push(next); else work[index] = next;
    job.imageWork = work; job.markModified('imageWork');
}
function replaceImage(scene, image, asset) {
    if (asset && asset.secureUrl !== image) throw problem(400, 'Image URL does not match its asset.');
    if (scene.image && scene.image !== image) {
        scene.imageHistory = [...(scene.imageHistory || []), { image: scene.image, asset: scene.imageAsset || null, version: scene.imageVersion || 0, replacedAt: new Date() }].slice(-10);
    }
    if (scene.image !== image) scene.imageVersion = (scene.imageVersion || 0) + 1;
    Object.assign(scene, { image, imageAsset: asset || null, imageStatus: 'done', imageStale: false });
}
function reusableWork(previous, scenes) {
    return (previous?.imageWork || []).filter((entry) => ['generated', 'uploaded'].includes(entry.phase)
        && scenes.some((s) => String(s.id || s._id) === entry.sceneId && (s.revision || 0) === entry.revision));
}
function requiresAcknowledgedRetry(previous) {
    return previous?.errorCode === 'IMAGE_OUTCOME_UNKNOWN' || previous?.errorCode === 'IMAGE_RECOVERY_REQUIRED'
        || (previous?.imageWork || []).some((entry) => entry.phase === 'reserved');
}
module.exports = { checkpointImage, assetMetadata, originalMetadata, replaceImage, reusableWork, requiresAcknowledgedRetry, saveContinuityFrame };
