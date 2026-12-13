const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { createGroqService } = require('../src/services/groqService');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { createAnalysisWorker } = require('../src/workers/analysisWorker');
const { createImageWorker } = require('../src/workers/imageWorker');
const { createImagePromptBuilder } = require('../src/services/imagePrompt');
const { createAgnesService } = require('../src/services/agnesService');
const { createCloudinaryService } = require('../src/services/cloudinaryService');
const { checkpointImage, replaceImage } = require('../src/services/imageState');
const { applyScenePatch } = require('../src/services/generationState');
const Project = require('../src/models/Project');
const { config, plan, prompts, response } = require('./fixtures/analysis');
const { png } = require('./fixtures/image');

// A regression must fail offline instead of accidentally reaching any provider.
const originalFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => { throw new Error('Unexpected unmocked network request'); }; });
after(() => { globalThis.fetch = originalFetch; });

function analysisHarness(count = 7, selection = count) {
    const calls = [], updates = [];
    const beats = [
        'Maya in a red wool coat enters the stone Observatory carrying a silver lantern.',
        'Maya sets her lantern beside the brass telescope inside the Observatory.',
        'Maya unfolds a star chart on the Observatory table.',
        'Maya studies the star chart beneath the curved Observatory windows.',
        'Maya rotates the brass telescope towards the Observatory dome.',
        'Maya opens the Observatory dome to reveal the stars.',
        'Maya looks through the brass telescope while her silver lantern lights her red wool coat.',
    ];
    const groq = createGroqService({ apiKey: 'offline-only', requestAttempts: 1, onDiagnostic: () => {},
        fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
            const name = body.response_format.json_schema.name;
            calls.push(name);
            if (name === 'storyboard_plan_v2') {
                const result = plan(count);
                result.scenes.forEach((scene, i) => { scene.description = beats[i % beats.length]; });
                return response(result);
            }
            assert.equal(name, 'storyboard_prompts_v2', 'production must never call profiles/frames/source-reference stages');
            assert.ok(!Object.hasOwn(data, 'sourceWords'));
            assert.ok(data.consistency.characters[0].appearance.includes('red wool coat'));
            const generated = prompts(data.scenes);
            return response({ prompts: Object.fromEntries(generated.prompts.map((p) => [`scene_${p.sceneNumber}`, { imagePrompt: p.imagePrompt }])) });
        } });
    const analyze = createStoryboardAnalyzer({ groq }); // no legacy injection
    let result;
    const worker = createAnalysisWorker({ analyze, client: {
        claim: async () => ({ job: { id: 'analysis', type: 'script-analysis', claimToken: 'mock' }, payload: { config: { ...config, script: beats.join(' '), sceneCount: selection } } }),
        update: async (_job, action, body) => { updates.push({ action, body }); if (action === 'complete') result = body; },
    } });
    return { calls, updates, worker, get result() { return result; } };
}

function imageHarness(generation, { single = false, index = 0, failUpload = false, abort } = {}) {
    const scenes = generation.scenes;
    const oldImages = scenes.map((s) => s.image);
    const job = { id: 'images', type: single ? 'image-regeneration' : 'image-generation', claimToken: 'mock', imageWork: [], markModified() {} };
    const requests = [], uploads = [], updates = [], files = new Map();
    const agnes = createAgnesService({ apiKey: 'offline-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body); requests.push(body);
        assert.equal(body.model, 'agnes-image-2.5-flash'); assert.equal(body.ratio, '16:9');
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    const cloudinary = createCloudinaryService({ cloudName: 'offline-cloud', apiKey: 'offline-only', apiSecret: 'offline-only',
        sleep: async () => {}, fetchImpl: async (_url, options) => {
            const form = options.body;
            assert.deepEqual(Buffer.from(await form.get('file').arrayBuffer()), png, 'original image bytes must survive upload unchanged');
            assert.equal(form.has('transformation'), false);
            const publicId = form.get('public_id'); uploads.push(publicId);
            if (single) assert.equal(scenes[index].image, oldImages[index], 'old image stays until successful completion');
            if (failUpload) return Response.json({ error: 'offline failure' }, { status: 400 });
            return Response.json({ public_id: publicId, asset_id: `asset-${publicId}`, version: 1, width: 1, height: 1,
                bytes: png.length, format: 'png', secure_url: `https://res.cloudinary.com/offline-cloud/image/upload/v1/${publicId}.png` });
        } });
    const worker = createImageWorker({ agnes, cloudinary, // default production prompt builder and preparation
        spool: { read: async (id) => files.get(id), save: async (id, bytes) => files.set(id, bytes), remove: async (id) => files.delete(id) },
        client: {
            claim: async () => ({ job, payload: { scenes, scene: scenes[index], config, project: config,
                originalScript: config.script, consistency: generation.consistency, imageWork: job.imageWork } }),
            update: async (_job, action, body) => {
                updates.push({ action, body });
                if (body.work) { checkpointImage(job, scenes, body.work, generation.consistency); if (abort) abort.abort(); }
                const results = body.images || (single && action === 'complete' ? [body] : []);
                for (const result of results) {
                    const scene = scenes.find((s) => s.id === result.sceneId);
                    scene.prompt = result.prompt; scene.promptDirty = false;
                    replaceImage(scene, result.image, result.asset);
                }
            },
        } });
    return { worker, requests, uploads, updates, files, job };
}

test('default seven-scene pipeline analyzes, generates, uploads, reopens and regenerates the latest prompt', async () => {
    const h = analysisHarness();
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.deepEqual(h.calls, ['storyboard_plan_v2', 'storyboard_prompts_v2', 'storyboard_prompts_v2']);
    assert.equal(h.result.consistency.visual, undefined);
    assert.equal(h.result.analysis.promptVersion, 2);
    assert.deepEqual(h.result.scenes.map((s) => s.number), [1, 2, 3, 4, 5, 6, 7]);
    for (const scene of h.result.scenes) {
        assert.equal(scene.promptDirty, false);
        assert.ok(!Object.hasOwn(scene, 'characters') && !Object.hasOwn(scene, 'location') && !Object.hasOwn(scene, 'mood'));
    }
    const images = imageHarness(h.result);
    assert.equal(await images.worker.runOnce(), 'completed');
    assert.equal(images.requests.length, 7); assert.equal(images.uploads.length, 7);
    images.requests.forEach((body, i) => {
        assert.ok(body.prompt.includes(h.result.scenes[i].prompt));
        assert.match(body.prompt, /red wool coat/); assert.match(body.prompt, /brass telescope/);
    });
    assert.equal(images.updates.some((u) => u.body.consistency || u.body.continuityFrame || u.body.work?.continuityFrame), false);

    // Mongoose serialization/hydration only; no database connection or user data.
    const project = new Project({ owner: new mongoose.Types.ObjectId(), title: 'Offline recovery', generation: h.result });
    const reopened = Project.hydrate(project.toObject()).generation;
    assert.equal(reopened.scenes.length, 7);
    const old = reopened.scenes.map((s) => s.image);
    const edited = 'Maya now wears a blue jacket beside the brass telescope inside the Observatory. A close shot shows her turning the instrument towards the open dome.';
    applyScenePatch(reopened.scenes[3], { prompt: edited });
    const regen = imageHarness(reopened, { single: true, index: 3 });
    assert.equal(await regen.worker.runOnce(), 'completed');
    assert.equal(regen.requests.length, 1); assert.equal(regen.uploads.length, 1);
    assert.ok(regen.requests[0].prompt.includes(edited));
    assert.doesNotMatch(regen.requests[0].prompt, /red wool coat|red coat/);
    assert.equal(reopened.scenes[3].prompt, edited);
    assert.equal(reopened.scenes[3].imageHistory.at(-1).image, old[3]);
    assert.deepEqual(reopened.scenes.filter((_, i) => i !== 3).map((s) => s.image), old.filter((_, i) => i !== 3));
    assert.equal(h.calls.length, 3, 'image generation and prompt-only regeneration require no additional Groq requests');
});

test('stored advanced metadata cannot block image generation or overwrite an intentional prompt edit', async () => {
    const h = analysisHarness(); await h.worker.runOnce();
    h.result.consistency.visual = { version: 1, frames: [{ promptHash: 'old-format' }], entities: [{ name: 'Maya', clothing: 'old red coat' }] };
    const saved = JSON.stringify(h.result.consistency);
    applyScenePatch(h.result.scenes[0], { prompt: 'Maya wears a blue jacket in a quiet garden, viewed from a low camera angle.' });
    const image = imageHarness(h.result, { single: true });
    assert.equal(await image.worker.runOnce(), 'completed');
    assert.match(image.requests[0].prompt, /blue jacket/);
    assert.doesNotMatch(image.requests[0].prompt, /old red coat|red wool coat|Observatory/);
    assert.equal(JSON.stringify(h.result.consistency), saved, 'historical profiles are not rewritten or removed');
    assert.equal(image.updates.some((u) => u.body.consistency || u.body.continuityFrame), false);
});

test('failed regeneration upload preserves previous image, history, and edited prompt', async () => {
    const h = analysisHarness(); await h.worker.runOnce();
    await imageHarness(h.result).worker.runOnce();
    const scene = h.result.scenes[2], oldImage = scene.image, oldHistory = JSON.stringify(scene.imageHistory || []);
    applyScenePatch(scene, { prompt: 'Maya in a blue jacket studies a brass telescope in the observatory, framed from above.' });
    const fail = imageHarness(h.result, { single: true, index: 2, failUpload: true });
    assert.equal(await fail.worker.runOnce(), 'failed');
    assert.equal(scene.image, oldImage); assert.equal(JSON.stringify(scene.imageHistory || []), oldHistory);
    assert.match(scene.prompt, /blue jacket/);
    assert.equal(fail.files.size, 1, 'original bytes remain available for upload recovery');
});

test('description edits rebuild only that prompt using simple profiles, without advanced metadata', async () => {
    const h = analysisHarness(); await h.worker.runOnce();
    h.result.consistency.visual = { version: 1, entities: [], frames: [] };
    const scene = h.result.scenes[0];
    applyScenePatch(scene, { description: 'Maya in a green coat enters the Observatory beside the brass telescope.' });
    let calls = 0;
    const builder = createImagePromptBuilder({ groqFactory: () => ({ structured: async (query) => {
        calls++; assert.equal(query.name, 'storyboard_prompts_v2');
        assert.equal(query.data.consistency.visual, undefined); assert.equal(query.data.sourceWords, undefined);
        assert.equal(query.data.scene.description, scene.description);
        return query.validate({ prompts: { scene_1: { imagePrompt: `${scene.description} A wide camera establishes the stone dome and curved windows with natural film lighting.` } } });
    } }) });
    const prepared = await builder(scene, config, h.result.consistency);
    assert.equal(calls, 1); assert.match(prepared.providerPrompt, /green coat/);
    assert.equal(prepared.continuityFrame, undefined);
});

for (const [count, selection] of [[1, 'auto'], [8, 'auto'], [20, 20], [50, 50]]) test(`basic analysis retains ${selection} selection producing ${count} scenes`, async () => {
    const h = analysisHarness(count, selection);
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.equal(h.result.scenes.length, count);
    assert.equal(h.calls.length, 1 + Math.ceil(count / 5));
    assert.ok(h.result.scenes.every((s) => s.prompt && !s.promptDirty));
});

test('cancellation after reservation stops the basic image path before provider charges', async () => {
    const h = analysisHarness(); await h.worker.runOnce();
    const abort = new AbortController();
    const images = imageHarness(h.result, { abort });
    assert.equal(await images.worker.runOnce(abort.signal), 'interrupted');
    assert.equal(images.requests.length, 0); assert.equal(images.uploads.length, 0);
});
