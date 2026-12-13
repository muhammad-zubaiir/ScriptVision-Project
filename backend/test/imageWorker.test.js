const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createImageWorker } = require('../src/workers/imageWorker');
const { createImagePromptBuilder } = require('../src/services/imagePrompt');
const { createGroqService } = require('../src/services/groqService');
const { checkpointImage, replaceImage, reusableWork, requiresAcknowledgedRetry, assetMetadata } = require('../src/services/imageState');
const { ImageError } = require('../src/services/imageErrors');
const { inspectImage } = require('../src/services/imageBytes');
const { png, id, asset } = require('./fixtures/image');
const { plan, prompts, response } = require('./fixtures/analysis');
function harness({ count = 2, single = false, generate, upload, work = [], sceneOverrides = {}, onUpdate } = {}) {
    const scenes = Array.from({ length: count }, (_, i) => ({ id: `scene-${i + 1}`, number: i + 1, revision: 0, prompt: `Edited prompt ${i + 1}`,
        imageStatus: 'pending', image: null, ...sceneOverrides }));
    const job = { id: 'test-job', type: single ? 'image-regeneration' : 'image-generation', claimToken: 'fake-claim', imageWork: work, markModified() {} };
    const storage = new Map(); const updates = []; let generations = 0; let uploads = 0;
    const client = {
        claim: async () => ({ job, payload: { scenes, scene: scenes[0], config: { style: 'anime', aspectRatio: '9:16' }, project: { style: 'anime', aspectRatio: '9:16' }, imageWork: job.imageWork } }),
        update: async (_job, action, body) => {
            updates.push({ action, body });
            if (body?.work) checkpointImage(job, scenes, body.work);
            if (body?.images) for (const result of body.images) replaceImage(scenes.find((s) => s.id === result.sceneId), result.image, assetMetadata(result.asset));
            if (action === 'complete' && single) replaceImage(scenes[0], body.image, body.asset);
            await onUpdate?.(action, body);
        },
    };
    const worker = createImageWorker({ client,
        agnes: { generate: async (...args) => { generations++; return generate ? generate(...args) : { data: png }; } },
        cloudinary: { upload: async (bytes, publicId, options) => { uploads++; assert.deepEqual(bytes, png); return upload ? upload(bytes, publicId, options) : asset(publicId.split('/')[1]); } },
        buildPrompt: async (scene) => ({ prompt: scene.prompt, providerPrompt: scene.prompt }),
        spool: { read: async (key) => storage.get(key) || null, save: async (key, bytes) => storage.set(key, bytes), remove: async (key) => storage.delete(key) },
    });
    return { worker, job, scenes, storage, updates, counts: () => ({ generations, uploads }) };
}

for (const count of [1, 2, 50]) test(`image worker persists ${count} images separately and completes in scene order`, async () => {
    const h = harness({ count });
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.deepEqual(h.counts(), { generations: count, uploads: count });
    assert.equal(h.updates.filter((u) => u.body?.images).length, count + 1); // includes final complete
    assert.ok(h.scenes.every((s) => s.imageStatus === 'done' && s.imageAsset.sha256 === inspectImage(png).sha256));
    assert.deepEqual(h.updates.at(-1).body.images.map((i) => i.sceneId), h.scenes.map((s) => s.id));
    assert.equal(h.storage.size, 0);
});

test('partial failure retains successful images and retry only generates unfinished scenes', async () => {
    let calls = 0;
    const h = harness({ generate: async () => { if (++calls === 2) throw new ImageError('IMAGE_INVALID'); return { data: png }; } });
    assert.equal(await h.worker.runOnce(), 'failed');
    assert.equal(h.scenes[0].imageStatus, 'done'); assert.equal(h.scenes[1].image, null);
    h.job.imageWork = reusableWork(h.job, h.scenes);
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.deepEqual(h.counts(), { generations: 3, uploads: 2 });
});

test('upload failure resumes original bytes without another Agnes call', async () => {
    let calls = 0;
    const h = harness({ count: 1, upload: async (_bytes, publicId) => {
        if (++calls === 1) throw new ImageError('IMAGE_UPLOAD'); return asset(publicId.split('/')[1]);
    } });
    assert.equal(await h.worker.runOnce(), 'failed');
    assert.equal(h.job.imageWork[0].phase, 'generated');
    assert.equal(h.storage.size, 1);
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.deepEqual(h.counts(), { generations: 1, uploads: 2 });
});

test('reserved operation without original bytes is not automatically billed again after recovery', async () => {
    const h = harness({ count: 1, work: [{ sceneId: 'scene-1', operationId: id, revision: 0, phase: 'reserved', prompt: 'old', promptHash: 'a'.repeat(64) }] });
    assert.equal(await h.worker.runOnce(), 'failed');
    assert.deepEqual(h.counts(), { generations: 0, uploads: 0 });
    assert.equal(h.updates.at(-1).body.code, 'IMAGE_OUTCOME_UNKNOWN');
});

test('uploaded receipt resumes callbacks without generation or upload', async () => {
    const a = asset();
    const h = harness({ count: 1, work: [{ sceneId: 'scene-1', operationId: id, revision: 0, phase: 'uploaded',
        prompt: 'old', promptHash: 'a'.repeat(64), original: inspectImage(png), asset: a }] });
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.deepEqual(h.counts(), { generations: 0, uploads: 0 });
    assert.equal(h.scenes[0].image, a.secureUrl);
});

test('regeneration preserves previous image until upload and completion succeed', async () => {
    const old = 'https://example.test/old.png';
    let h;
    h = harness({ count: 1, single: true, sceneOverrides: { image: old, imageVersion: 2 }, upload: async (_bytes, publicId) => {
        assert.equal(h.scenes[0].image, old); return asset(publicId.split('/')[1]);
    } });
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.equal(h.scenes[0].imageHistory[0].image, old);
    assert.equal(h.scenes[0].imageVersion, 3);
    assert.deepEqual(h.counts(), { generations: 1, uploads: 1 });
    const failed = harness({ count: 1, single: true, sceneOverrides: { image: old }, upload: async () => { throw new ImageError('IMAGE_UPLOAD'); } });
    assert.equal(await failed.worker.runOnce(), 'failed'); assert.equal(failed.scenes[0].image, old);
});

test('cancellation after durable reservation prevents generation and completion', async () => {
    const controller = new AbortController();
    const h = harness({ onUpdate: async (_action, body) => { if (body?.work?.phase === 'reserved') controller.abort(); },
        generate: async (_prompt, _ratio, { signal }) => { signal.throwIfAborted(); assert.fail('must not generate'); } });
    assert.equal(await h.worker.runOnce(controller.signal), 'interrupted');
    assert.equal(h.updates.some((u) => u.action === 'complete'), false);
});

test('checkpoint rejects stale revisions and changing prompt or operation ownership', () => {
    const job = { imageWork: [], markModified() {} }; const scenes = [{ id: 's', revision: 1 }];
    const entry = { sceneId: 's', revision: 1, operationId: id, phase: 'reserved', prompt: 'latest prompt', promptHash: 'a'.repeat(64) };
    checkpointImage(job, scenes, entry);
    assert.throws(() => checkpointImage(job, scenes, { ...entry, revision: 0 }), { status: 409 });
    assert.throws(() => checkpointImage(job, scenes, { ...entry, prompt: 'changed' }), { status: 409 });
    assert.throws(() => checkpointImage(job, scenes, { ...entry, phase: 'uploaded', original: inspectImage(png), asset: asset() }), { status: 409 });
    assert.deepEqual(reusableWork(job, scenes), []);
});

test('edited dirty prompt is rebuilt from latest scene and saved consistency; explicit prompt is retained', async () => {
    let calls = 0;
    const bible = plan(); delete bible.scenes;
    const builder = createImagePromptBuilder({ groqFactory: () => createGroqService({ apiKey: 'mock-only', fetchImpl: async (_url, options) => {
        calls++; const data = JSON.parse(JSON.parse(options.body).messages[1].content);
        assert.equal(data.scene.description, 'Maya opens the newly discovered chest.');
        assert.deepEqual(data.consistency, bible);
        return response(prompts([data.scene]));
    } }) });
    const scene = { number: 1, description: 'Maya opens the newly discovered chest.', prompt: '', promptDirty: true };
    const rebuilt = await builder(scene, { style: 'anime', aspectRatio: '9:16' }, bible);
    assert.ok(rebuilt.providerPrompt.includes('red wool coat'));
    assert.ok(rebuilt.providerPrompt.includes('brass telescope'));
    const manual = await builder({ ...scene, prompt: 'My latest edited framing', promptDirty: false }, { style: 'anime', aspectRatio: '9:16' }, bible);
    assert.equal(manual.prompt, 'My latest edited framing');
    assert.equal(calls, 1);
});

test('legacy project style still produces a defined provider style', async () => {
    const builder = createImagePromptBuilder();
    const scene = { prompt: 'A quiet observatory under moonlight.', promptDirty: false };
    const result = await builder(scene, { style: '3D Render', aspectRatio: '16:9' });
    assert.match(result.providerPrompt, /^3D rendered storyboard/);
    assert.ok(!result.providerPrompt.includes('undefined'));
});

test('uncertain reserved operations require an explicit retry while uploaded receipts do not', () => {
    assert.equal(requiresAcknowledgedRetry({ imageWork: [{ phase: 'reserved' }] }), true);
    assert.equal(requiresAcknowledgedRetry({ errorCode: 'IMAGE_OUTCOME_UNKNOWN', imageWork: [] }), true);
    assert.equal(requiresAcknowledgedRetry({ errorCode: 'IMAGE_RECOVERY_REQUIRED', imageWork: [{ phase: 'generated' }] }), true);
    assert.equal(requiresAcknowledgedRetry({ errorCode: 'IMAGE_UPLOAD', imageWork: [{ phase: 'generated' }] }), false);
    assert.equal(requiresAcknowledgedRetry({ imageWork: [{ phase: 'uploaded' }] }), false);
});
