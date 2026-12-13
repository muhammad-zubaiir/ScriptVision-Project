const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
process.env.JWT_SECRET = 'phase-two-test-jwt-not-a-production-secret';
process.env.DATA_ENCRYPTION_KEY = 'phase-two-test-encryption-not-production';
process.env.INTERNAL_JOB_TOKEN = 'phase-two-test-worker-not-production';
process.env.GROQ_WORKER_ENABLED = 'false';
process.env.IMAGE_WORKER_ENABLED = 'false';
const app = require('../src/server');
const User = require('../src/models/User');
const Project = require('../src/models/Project');
const Workspace = require('../src/models/Workspace');
const Job = require('../src/models/Job');
const Scene = require('../src/models/Scene');
const { createGroqService } = require('../src/services/groqService');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { createInternalClient, createAnalysisWorker } = require('../src/workers/analysisWorker');
const { recoverExpiredJobs } = require('../src/services/jobLifecycle');
const { config, plan, prompts, response } = require('./fixtures/analysis');
let mongo, server, client;
let counter = 0;
before(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongo.getUri());
    await Promise.all([User, Project, Workspace, Job, Scene].map((model) => model.init()));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    client = createInternalClient({ baseUrl: `http://127.0.0.1:${server.address().port}/api`, token: process.env.INTERNAL_JOB_TOKEN });
});
after(async () => {
    if (server) { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); }
    await mongoose.disconnect(); if (mongo) await mongo.stop();
});
async function account() {
    const user = await User.create({ name: 'Phase Two Test', email: `phase2-${++counter}@example.test` });
    const token = jwt.sign({ sub: user.id, ver: 0 }, process.env.JWT_SECRET, { issuer: 'scriptvision', audience: 'scriptvision-client', expiresIn: '1h' });
    return { user, call: (method, path, body) => request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`).send(body) };
}
async function enqueue(a, extra = {}) {
    const started = await a.call('post', '/workspace/generation', { ...config, ...extra });
    assert.equal(started.status, 201);
    const queued = await a.call('post', '/workspace/generation/analyze', { sessionId: started.body.session.id });
    assert.equal(queued.status, 202);
    return { session: started.body.session, job: queued.body.job };
}
function analyzer(fetchImpl) {
    return createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq: createGroqService({ apiKey: 'mock-groq-only', sleep: async () => {}, fetchImpl: fetchImpl || (async (_url, options) => {
        const body = JSON.parse(options.body); const data = JSON.parse(body.messages[1].content);
        return response(body.response_format.json_schema.name === 'storyboard_plan_v2' ? plan() : prompts(data.scenes));
    }) }) });
}

test('real HTTP worker interfaces complete Groq analysis and persist review scenes and continuity', async () => {
    const a = await account(); const { session, job } = await enqueue(a);
    assert.equal(await createAnalysisWorker({ client, analyze: analyzer() }).runOnce(), 'completed');
    const restored = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(restored.status, 'analyzed'); assert.equal(restored.analysisJob.status, 'completed');
    assert.equal(restored.scenes.length, 2); assert.ok(restored.scenes.every((scene) => scene.prompt && !scene.promptDirty));
    assert.equal(restored.consistency.characters[0].name, 'Maya');
    assert.equal(restored.analysis.model, 'openai/gpt-oss-20b');
    assert.ok(!JSON.stringify(restored).includes('mock-groq-only')); assert.ok(!restored.analysisJob.claimToken);
    const project = await Project.findById(session.projectId).select('+generation');
    const savedIdentities = JSON.stringify(project.generation.consistency.characters);
    assert.match(project.generation.consistency.characters[0].id, /^character-/);
    assert.match(project.generation.consistency.characters[0].traits.defaultClothing, /red wool coat/);
    assert.equal(project.generation.consistency.sceneCharacters.length, 2);
    assert.equal(project.generation.scenes[0].prompt, restored.scenes[0].prompt);
    await a.call('patch', '/workspace/generation/scenes/scene-1', { description: 'Maya steps outside.', sessionId: session.id });
    const completedClaim = await Job.findById(job.id).select('+claimToken');
    // A duplicate completion after user editing cannot overwrite the newer edit.
    assert.equal((await client.update({ id: job.id, claimToken: completedClaim.claimToken }, 'complete', { scenes: restored.scenes })).job.status, 'completed');
    assert.equal((await a.call('get', '/workspace/generation')).body.session.scenes[0].description, 'Maya steps outside.');
    await a.call('delete', '/workspace/generation');
    const resumed = await a.call('post', `/workspace/generation/resume/${session.projectId}`);
    assert.equal(resumed.body.session.consistency.locations[0].name, 'Observatory');
    assert.equal(JSON.stringify(resumed.body.session.consistency.characters), savedIdentities);
});

test('partial analysis persists in MongoDB; concurrent retry requests resume only the failed scene and retain an edited prompt', async () => {
    const a = await account();
    const { session } = await enqueue(a, { sceneCount: 5 });
    const requests = [];
    let fail = true;
    const analyze = analyzer(async (_url, options) => {
        const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
        requests.push({ name: body.response_format.json_schema.name, data });
        if (body.response_format.json_schema.name === 'storyboard_plan_v2') return response(plan(5));
        const value = prompts(data.scenes);
        if (fail) value.prompts.forEach((p) => { if (p.sceneNumber === 3) p.imagePrompt = ''; });
        return response(value);
    });
    const worker = createAnalysisWorker({ client, analyze });
    assert.equal(await worker.runOnce(), 'failed');
    let saved = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(saved.status, 'analysis-partial');
    assert.deepEqual(saved.scenes.map((s) => s.number), [1, 2, 4, 5]);
    assert.deepEqual(saved.analysisRecovery.missingSceneNumbers, [3]);
    const edited = 'Maya in a blue jacket studies the brass telescope from a low camera angle.';
    assert.equal((await a.call('patch', '/workspace/generation/scenes/scene-1', { sessionId: session.id, prompt: edited })).status, 200);
    const [one, two] = await Promise.all([a.call('post', '/workspace/generation/analyze', { sessionId: session.id }), a.call('post', '/workspace/generation/analyze', { sessionId: session.id })]);
    assert.equal(one.status, 202); assert.equal(two.status, 202);
    assert.equal(one.body.job.id, two.body.job.id);
    const before = requests.length; fail = false;
    assert.equal(await worker.runOnce(), 'completed');
    assert.equal(requests.length - before, 1);
    assert.deepEqual(requests.at(-1).data.scenes.map((s) => s.sceneNumber), [3]);
    saved = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(saved.status, 'analyzed'); assert.equal(saved.scenes.length, 5);
    assert.equal(saved.scenes[0].prompt, edited);
    const restored = await Project.findById(session.projectId).select('+generation');
    assert.equal(restored.generation.scenes[0].prompt, edited);
    assert.deepEqual(restored.generation.analysisRecovery.missingSceneNumbers, []);
});

test('worker supports Auto Scenes and leaves image jobs untouched', async () => {
    const a = await account(); await enqueue(a, { sceneCount: 'auto' });
    const worker = createAnalysisWorker({ client, analyze: analyzer() });
    assert.equal(await worker.runOnce(), 'completed');
    const generation = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(generation.scenes.length, 2);
    const imageJob = await a.call('post', '/workspace/generation/images');
    assert.equal(imageJob.status, 202);
    assert.equal(await worker.runOnce(), 'idle');
    assert.equal((await Job.findById(imageJob.body.job.id)).status, 'queued');
    await a.call('post', `/workspace/jobs/${imageJob.body.job.id}/cancel`);
});

test('refusals become safe terminal errors with no raw provider disclosure', async () => {
    const a = await account(); const { job } = await enqueue(a);
    const analyze = analyzer(async () => response(null, { message: { refusal: 'PRIVATE_PROVIDER_TEXT' } }));
    assert.equal(await createAnalysisWorker({ client, analyze }).runOnce(), 'failed');
    const result = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(result.status, 'analysis-failed'); assert.equal(result.scenes.length, 0);
    assert.match(result.analysisJob.error, /declined/); assert.ok(!result.analysisJob.error.includes('PRIVATE_PROVIDER_TEXT'));
    assert.equal((await Job.findById(job.id)).status, 'failed');
});

test('cancellation aborts in-flight Groq transport through worker heartbeat', async () => {
    const a = await account(); const { job } = await enqueue(a);
    let reachedProvider;
    const reached = new Promise((resolve) => { reachedProvider = resolve; });
    let aborted = false;
    const analyze = analyzer(async (_url, { signal }) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => { aborted = true; reject(signal.reason); }, { once: true });
        reachedProvider();
    }));
    const running = createAnalysisWorker({ client, analyze, heartbeatMs: 20 }).runOnce();
    await reached;
    assert.equal((await a.call('post', `/workspace/jobs/${job.id}/cancel`)).status, 200);
    assert.equal(await running, 'interrupted'); assert.equal(aborted, true);
    const current = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(current.status, 'draft'); assert.equal(current.scenes.length, 0);
});

test('switching sessions fences a late Groq result even before the next heartbeat', async () => {
    const a = await account(); await enqueue(a);
    let release, entered;
    const ready = new Promise((resolve) => { entered = resolve; });
    const held = new Promise((resolve) => { release = resolve; });
    const realAnalyze = analyzer();
    const worker = createAnalysisWorker({ client, heartbeatMs: 60000, analyze: async (input, options) => {
        const result = await realAnalyze(input, options); entered(); await held; return result;
    } });
    const running = worker.runOnce(); await ready;
    const next = await a.call('post', '/workspace/generation', { ...config, name: 'Newer session' });
    release(); assert.equal(await running, 'interrupted');
    const current = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(current.id, next.body.session.id); assert.equal(current.scenes.length, 0);
});

test('expired worker leases recover to a new claim and stale callbacks are rejected', async () => {
    const a = await account(); const { job } = await enqueue(a);
    const stale = await client.claim();
    await Job.updateOne({ _id: job.id }, { $set: { leaseExpiresAt: new Date(0) } });
    await recoverExpiredJobs();
    assert.equal(await createAnalysisWorker({ client, analyze: analyzer() }).runOnce(), 'completed');
    await assert.rejects(client.update(stale.job, 'complete', { scenes: [] }), (error) => error.status === 409);
    assert.equal((await Job.findById(job.id)).attempts, 2);
});

test('missing configured Groq key returns actionable 503 without creating a job', async () => {
    const a = await account();
    await a.call('post', '/workspace/generation', config);
    const previousKey = process.env.GROQ_API_KEY;
    process.env.GROQ_WORKER_ENABLED = 'true'; delete process.env.GROQ_API_KEY;
    try {
        const result = await a.call('post', '/workspace/generation/analyze');
        assert.equal(result.status, 503); assert.match(result.body.message, /not configured/);
        assert.equal(await Job.countDocuments({ owner: a.user.id }), 0);
    } finally {
        process.env.GROQ_WORKER_ENABLED = 'false';
        if (previousKey === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = previousKey;
    }
});
