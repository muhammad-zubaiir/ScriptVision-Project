const { createLegacyImagePromptBuilder } = require('./fixtures/legacyContinuity');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
process.env.JWT_SECRET = 'phase-three-test-jwt-not-a-production-secret';
process.env.DATA_ENCRYPTION_KEY = 'phase-three-test-encryption-not-production';
process.env.INTERNAL_JOB_TOKEN = 'phase-three-test-worker-not-production';
process.env.GROQ_WORKER_ENABLED = 'false';
process.env.IMAGE_WORKER_ENABLED = 'false';
const app = require('../src/server');
const User = require('../src/models/User');
const Project = require('../src/models/Project');
const Workspace = require('../src/models/Workspace');
const Job = require('../src/models/Job');
const Scene = require('../src/models/Scene');
const { createInternalClient } = require('../src/workers/analysisWorker');
const { createImageWorker } = require('../src/workers/imageWorker');
const { ImageError } = require('../src/services/imageErrors');
const { png, asset } = require('./fixtures/image');
const { hash, composeFrame } = require('../src/services/visualContinuity');
const { STYLES } = require('../src/services/storyboardAnalysis');

test('continuity profiles and provider bindings persist through MongoDB completion, reopen and regeneration', async () => {
    const a = await account();
    const script = 'House is an abandoned wooden house with a red door beside a large oak tree. Rain falls around the House.';
    const entity = { id: 'house', kind: 'location', isHuman: false, name: 'House', evidence: script,
        attributes: [{ key: 'color', value: 'red door', evidence: script }, { key: 'architecture', value: 'abandoned wooden house', evidence: script }] };
    const frame = { sceneNumber: 1, evidence: 'Rain falls around the House.', entityIds: ['house'], overrides: [], direction: 'Rain falls while a wide stationary camera frames the exterior and its surroundings.' };
    const compiled = composeFrame([entity], frame, `${STYLES.cinematic}. Stable film grain`, '16:9');
    const scene = { id: 'scene-1', number: 1, description: 'Rain falls around the House.', prompt: compiled.prompt };
    const consistency = { masterStyle: 'Stable film grain', characters: [], locations: [{ name: 'House', visualIdentity: 'red door' }],
        visual: { version: 1, scriptHash: hash(script), artDirection: 'Stable film grain', entities: [entity],
            frames: [{ ...frame, descriptionHash: hash(scene.description), promptHash: hash(scene.prompt) }] } };
    const started = await a.call('post', '/workspace/generation', { name: 'Continuity persistence', script, style: 'cinematic', aspectRatio: '16:9', sceneCount: 1 });
    assert.equal(started.status, 201);
    const session = started.body.session;
    await a.call('post', '/workspace/generation/analyze', { sessionId: session.id });
    const claim = await analysisClient.claim();
    await analysisClient.update(claim.job, 'complete', { scenes: [scene], consistency });
    await a.call('post', '/workspace/generation/images', { sessionId: session.id });
    const builder = createLegacyImagePromptBuilder({ groqFactory: () => { throw new Error('Stored frame must be reused'); } });
    assert.equal(await worker(imageClient, { buildPrompt: builder, generate: async (prompt) => {
        assert.match(prompt, /red door/); assert.match(prompt, /abandoned wooden house/); assert.match(prompt, /No people/);
        return { data: png };
    } }).runOnce(), 'completed');
    assert.equal((await a.call('post', '/workspace/generation/complete', { sessionId: session.id })).status, 201);
    const stored = await Project.findById(session.projectId).select('+generation');
    assert.deepEqual(stored.generation.consistency.visual, consistency.visual);
    const savedScene = await Scene.findOne({ project: session.projectId });
    const oldImage = savedScene.image;
    assert.equal((await a.call('post', `/scenes/${savedScene.id}/regenerate-image`)).status, 202);
    assert.equal(await worker(regenClient, { buildPrompt: builder }).runOnce(), 'completed');
    const reopened = await Scene.findById(savedScene.id);
    assert.equal(reopened.imageHistory.at(-1).image, oldImage);
    assert.equal((await Project.findById(session.projectId).select('+generation')).generation.consistency.visual.frames[0].promptHash, hash(reopened.prompt));
});

let mongo, server, analysisClient, imageClient, regenClient, counter = 0;
before(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongo.getUri());
    await Promise.all([User, Project, Workspace, Job, Scene].map((model) => model.init()));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
    analysisClient = createInternalClient({ baseUrl, token: process.env.INTERNAL_JOB_TOKEN });
    imageClient = createInternalClient({ baseUrl, token: process.env.INTERNAL_JOB_TOKEN, jobType: 'image-generation' });
    regenClient = createInternalClient({ baseUrl, token: process.env.INTERNAL_JOB_TOKEN, jobType: 'image-regeneration' });
});
after(async () => {
    if (server) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
    await mongoose.disconnect(); if (mongo) await mongo.stop();
});
async function account() {
    const user = await User.create({ name: 'Phase Three Test', email: `phase3-${++counter}@example.test` });
    const token = jwt.sign({ sub: user.id, ver: 0 }, process.env.JWT_SECRET, { issuer: 'scriptvision', audience: 'scriptvision-client', expiresIn: '1h' });
    return { user, call: (method, route, body) => request(app)[method](`/api${route}`).set('Authorization', `Bearer ${token}`).send(body) };
}
async function analyzed(a, count = 2) {
    const script = 'Maya enters the observatory with a lantern. She finds a brass telescope and opens the roof to see the stars.';
    const started = await a.call('post', '/workspace/generation', { name: 'Offline image test', script, style: 'cinematic', aspectRatio: '16:9', sceneCount: count });
    assert.equal(started.status, 201);
    assert.equal((await a.call('post', '/workspace/generation/analyze', { sessionId: started.body.session.id })).status, 202);
    const claim = await analysisClient.claim();
    const scenes = Array.from({ length: count }, (_, i) => ({ id: `scene-${i + 1}`, number: i + 1, title: `Scene ${i + 1}`,
        description: `Maya in a red coat observes star ${i + 1} in the observatory with wonder.`, prompt: `Detailed image prompt ${i + 1}` }));
    await analysisClient.update(claim.job, 'complete', { scenes });
    return started.body.session;
}
function worker(client, { generate, upload, storage = new Map(), buildPrompt = async (scene) => ({ prompt: scene.prompt, providerPrompt: scene.prompt }) } = {}) {
    let generations = 0, uploads = 0;
    const instance = createImageWorker({ client, heartbeatMs: 100000,
        prepareContinuity: async (consistency) => consistency, // these tests isolate the existing image lifecycle
        agnes: { generate: async (...args) => { generations++; return generate ? generate(...args) : { data: png }; } },
        cloudinary: { upload: async (bytes, publicId, options) => { uploads++; assert.deepEqual(bytes, png);
            return upload ? upload(bytes, publicId, options) : asset(publicId.split('/')[1]); } },
        buildPrompt,
        spool: { read: async (id) => storage.get(id) || null, save: async (id, bytes) => storage.set(id, bytes), remove: async (id) => storage.delete(id) },
    });
    return { ...instance, counts: () => ({ generations, uploads }), storage };
}

test('real HTTP image job checkpoints two originals, persists assets and reopens the storyboard', async () => {
    const a = await account(); const session = await analyzed(a);
    const queued = await a.call('post', '/workspace/generation/images', { sessionId: session.id });
    assert.equal(queued.status, 202);
    const w = worker(imageClient);
    assert.equal(await w.runOnce(), 'completed');
    assert.deepEqual(w.counts(), { generations: 2, uploads: 2 });
    const restored = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(restored.status, 'images-complete');
    assert.ok(restored.scenes.every((scene) => scene.imageStatus === 'done' && scene.imageAsset.bytes === png.length));
    const completed = await a.call('post', '/workspace/generation/complete', { sessionId: session.id });
    assert.equal(completed.status, 201);
    const dbScenes = await Scene.find({ project: session.projectId }).sort({ order: 1 });
    assert.deepEqual(dbScenes.map((scene) => scene.imageAsset.publicId), restored.scenes.map((scene) => scene.imageAsset.publicId));
    const rawScenes = await Scene.collection.find({ project: new mongoose.Types.ObjectId(session.projectId) }).toArray();
    const savedProject = await Project.findById(session.projectId).select('+generation');
    const savedWorkspace = await Workspace.findOne({ owner: a.user._id });
    for (const scene of [...rawScenes, ...savedProject.generation.scenes, ...savedWorkspace.generation.scenes]) {
        for (const key of ['characters', 'location', 'mood']) assert.equal(Object.hasOwn(scene, key), false);
    }
    const board = await a.call('get', `/scenes/project/${session.projectId}/storyboard`);
    assert.equal(board.status, 200);
    assert.equal(board.body.scenes.length, 2);
});

test('partial upload failure retains the first image and resumes original bytes on retry', async () => {
    const a = await account(); const session = await analyzed(a);
    await a.call('post', '/workspace/generation/images', { sessionId: session.id });
    let uploads = 0;
    const shared = new Map();
    const w = worker(imageClient, { storage: shared, upload: async (_bytes, publicId) => {
        if (++uploads === 2) throw new ImageError('IMAGE_UPLOAD');
        return asset(publicId.split('/')[1]);
    } });
    assert.equal(await w.runOnce(), 'failed');
    const failed = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(failed.status, 'image-generation-failed');
    assert.equal(failed.scenes[0].imageStatus, 'done');
    assert.equal(failed.scenes[1].imageStatus, 'error');
    assert.equal((await a.call('post', '/workspace/generation/images', { sessionId: session.id })).status, 202);
    assert.equal(await w.runOnce(), 'completed');
    assert.deepEqual(w.counts(), { generations: 2, uploads: 3 });
    assert.equal((await a.call('get', '/workspace/generation')).body.session.scenes[0].image, failed.scenes[0].image);
});

test('uncertain image work cannot auto-retry and cancellation prevents upload or completion', async () => {
    const a = await account(); const session = await analyzed(a, 1);
    await a.call('post', '/workspace/generation/images', { sessionId: session.id });
    const w = worker(imageClient, { generate: async () => { throw new ImageError('IMAGE_OUTCOME_UNKNOWN'); } });
    assert.equal(await w.runOnce(), 'failed');
    const blocked = await a.call('post', '/workspace/generation/images', { sessionId: session.id });
    assert.equal(blocked.status, 409);
    assert.equal((await a.call('post', '/workspace/generation/images', { sessionId: session.id, retryUncertain: true })).status, 202);
    const cancelled = worker(imageClient, { generate: async () => {
        const current = (await a.call('get', '/workspace/generation')).body.session;
        assert.equal((await a.call('post', `/workspace/jobs/${current.imageJob.id}/cancel`)).status, 200);
        return { data: png };
    } });
    assert.equal(await cancelled.runOnce(), 'interrupted');
    assert.deepEqual(cancelled.counts(), { generations: 1, uploads: 0 });
    const final = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(final.imageJob.status, 'cancelled');
    assert.equal(final.scenes[0].image, null);
});

test('regeneration uses the latest edited prompt and atomically preserves the old image history', async () => {
    const a = await account(); const session = await analyzed(a, 1);
    await a.call('post', '/workspace/generation/images', { sessionId: session.id });
    assert.equal(await worker(imageClient).runOnce(), 'completed');
    assert.equal((await a.call('post', '/workspace/generation/complete', { sessionId: session.id })).status, 201);
    const scene = await Scene.findOne({ project: session.projectId });
    const oldImage = scene.image;
    assert.equal((await a.call('patch', `/scenes/${scene.id}`, { prompt: 'New close-up framing with the same lantern.' })).status, 200);
    assert.equal((await a.call('post', `/scenes/${scene.id}/regenerate-image`)).status, 202);
    const w = worker(regenClient, { upload: async (_bytes, publicId) => {
        assert.equal((await Scene.findById(scene.id)).image, oldImage);
        return asset(publicId.split('/')[1]);
    } });
    assert.equal(await w.runOnce(), 'completed');
    const refreshed = await Scene.findById(scene.id);
    assert.notEqual(refreshed.image, oldImage);
    assert.equal(refreshed.imageHistory.at(-1).image, oldImage);
    assert.equal(refreshed.prompt, 'New close-up framing with the same lantern.');
    assert.equal(refreshed.imageAsset.bytes, png.length);
});

test('legacy MongoDB scenes remain readable and editable without deleting historical fields or images', async () => {
    const a = await account();
    const project = await Project.create({ owner: a.user._id, title: 'Legacy storyboard', status: 'completed' });
    const id = new mongoose.Types.ObjectId();
    const oldImage = 'https://example.test/legacy.png';
    await Scene.collection.insertOne({ _id: id, owner: a.user._id, project: project._id, title: 'Legacy scene', number: 1, order: 0,
        content: 'Maya reaches the observatory at dusk.', characters: ['Maya'], location: 'Observatory', mood: 'Curious',
        prompt: 'Original prompt with red coat and stone observatory.', promptDirty: false, image: oldImage, imageVersion: 1,
        imageStatus: 'done', imageHistory: [], revision: 0 });
    const read = await a.call('get', `/scenes/${id}`);
    assert.equal(read.status, 200);
    assert.equal(read.body.scene.description, 'Maya reaches the observatory at dusk.');
    assert.equal(read.body.scene.image, oldImage);
    for (const key of ['characters', 'location', 'mood']) assert.equal(Object.hasOwn(read.body.scene, key), false);
    const edited = await a.call('patch', `/scenes/${id}`, { prompt: 'Latest edited close-up of the silver lantern.', location: 'Ignored legacy input' });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.scene.prompt, 'Latest edited close-up of the silver lantern.');
    const raw = await Scene.collection.findOne({ _id: id });
    assert.deepEqual(raw.characters, ['Maya']); assert.equal(raw.location, 'Observatory'); assert.equal(raw.mood, 'Curious');
    assert.equal(raw.image, oldImage);
    assert.equal((await a.call('post', `/scenes/${id}/regenerate-image`)).status, 202);
    const w = worker(regenClient, { generate: async (prompt) => {
        assert.equal(prompt, 'Latest edited close-up of the silver lantern.'); return { data: png };
    } });
    assert.equal(await w.runOnce(), 'completed');
    const after = await Scene.collection.findOne({ _id: id });
    assert.equal(after.location, 'Observatory'); assert.equal(after.imageHistory.at(-1).image, oldImage);
    const created = await a.call('post', `/scenes/project/${project.id}`, { description: 'A bright observatory window.', prompt: 'Wide framing of sunlight through a curved stone window.', characters: ['ignored'], location: 'ignored', mood: 'ignored' });
    assert.equal(created.status, 201);
    const newRaw = await Scene.collection.findOne({ _id: new mongoose.Types.ObjectId(created.body.scene.id) });
    for (const key of ['characters', 'location', 'mood']) {
        assert.equal(Object.hasOwn(newRaw, key), false);
        assert.equal(Object.hasOwn(created.body.scene, key), false);
    }
});
