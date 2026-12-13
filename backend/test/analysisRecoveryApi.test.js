const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Workspace = require('../src/models/Workspace');
const Project = require('../src/models/Project');
const User = require('../src/models/User');
const Job = require('../src/models/Job');
const jobsApi = require('../src/controllers/jobController');
const workspaceApi = require('../src/controllers/workspaceController');
const { settleContext } = require('../src/services/jobLifecycle');

const query = (value) => ({ select() { return this; }, sort() { return this; },
    session: async () => value, lean: async () => value,
    then: (yes, no) => Promise.resolve(value).then(yes, no) });
function setup(t) {
    const owner = new mongoose.Types.ObjectId(), id = new mongoose.Types.ObjectId().toString();
    const g = { id: 'session', projectId: new mongoose.Types.ObjectId().toString(),
        config: { name: 'Offline', sceneCount: 5, style: 'cinematic', aspectRatio: '16:9', scriptEncrypted: '' },
        status: 'analyzing', scenes: [], analysisJobId: id };
    const job = { _id: id, id, owner, type: 'script-analysis', payload: { sessionId: 'session' },
        attempts: 1, status: 'processing', claimToken: 'claim', progress: 1, leaseExpiresAt: new Date(Date.now() + 300000), async save() {} };
    const jobs = new Map([[id, job]]), snapshots = [];
    const workspace = { owner, generation: g, markModified() {}, async save() {} };
    let creates = 0, serial = Promise.resolve();
    // Exercise real controllers, persistence calls and transaction serialization
    // using in-memory model doubles. No MongoDB URI/process/network is used.
    t.mock.method(mongoose.connection, 'transaction', (fn) => {
        const result = serial.then(() => fn({ isolatedTest: true })); serial = result.catch(() => {}); return result;
    });
    t.mock.method(Workspace, 'findOneAndUpdate', () => query(workspace));
    t.mock.method(User, 'exists', () => query(true));
    t.mock.method(Project, 'updateOne', async (_filter, update) => { snapshots.push(JSON.parse(JSON.stringify(update.$set.generation))); return { matchedCount: 1 }; });
    t.mock.method(Job, 'findById', (key) => query(jobs.get(String(key))));
    t.mock.method(Job, 'findOne', (filter) => query(jobs.get(String(filter._id))));
    t.mock.method(Job, 'create', async ([data]) => {
        creates++;
        const nextId = new mongoose.Types.ObjectId().toString();
        const next = { ...data, _id: nextId, id: nextId, status: 'queued', progress: 0, attempts: 0, async save() {} };
        jobs.set(nextId, next); return [next];
    });
    function req(body = {}, claimToken = 'claim') { return { user: { _id: owner }, params: { jobId: id }, body: { sessionId: 'session', ...body }, get: () => claimToken }; }
    function res() { return { headers: {}, status(code) { this.statusCode = code; return this; }, set(key, value) { this.headers[key] = value; return this; }, json(body) { this.body = body; return this; } }; }
    return { g, job, jobs, workspace, snapshots, req, res, get creates() { return creates; } };
}
const entry = (n) => ({ number: n, description: `Maya studies the telescope in scene ${n}.`, prompt: `Maya in a red wool coat studies the brass telescope in scene ${n}, framed by curved windows and warm lantern light.` });

test('checkpoint identities survive conflicting analysis completion and image-worker metadata callbacks', async (t) => {
    const h = setup(t);
    const consistency = { masterStyle: 'Stable film light', characters: [{ name: 'Maya', appearance: '28-year-old woman, dark braided hair, red wool coat' }], locations: [] };
    await jobsApi.progress(h.req({ progress: 40, analysisCheckpoint: { count: 5, consistency, scenes: [entry(1)] } }), h.res());
    const canonical = JSON.stringify(h.g.consistency.characters);
    assert.match(h.g.consistency.characters[0].id, /^character-/);
    await jobsApi.complete(h.req({ scenes: [1, 2, 3, 4, 5].map(entry), consistency: { characters: [{ name: 'Maya', appearance: 'Unrelated new outfit' }] } }), h.res());
    assert.equal(JSON.stringify(h.g.consistency.characters), canonical);
    assert.equal(h.g.consistency.sceneCharacters.length, 5);
    assert.equal(JSON.stringify(h.snapshots.at(-1).consistency.characters), canonical);
    h.job.type = 'image-generation'; h.job.status = 'processing'; h.g.imageJobId = h.job.id;
    await jobsApi.progress(h.req({ progress: 40, consistency: { masterStyle: '', characters: [], locations: [] } }), h.res());
    assert.equal(JSON.stringify(h.g.consistency.characters), canonical);
});

test('real progress/completion controllers persist slots idempotently and fence stale claims/sessions', async (t) => {
    const h = setup(t);
    await jobsApi.progress(h.req({ progress: 60, analysisCheckpoint: { count: 5, scenes: [entry(1), entry(3)] } }), h.res());
    assert.deepEqual(h.snapshots.at(-1).scenes.map((s) => s.number), [1, 3]);
    const scene = h.g.scenes[0]; scene.prompt = 'Latest edited blue jacket prompt'; scene.revision = 3;
    scene.image = 'https://images.example.test/original.png'; scene.imageHistory = [{ image: 'https://images.example.test/older.png' }];
    const saved = JSON.stringify(scene);
    await jobsApi.progress(h.req({ progress: 65, analysisCheckpoint: { count: 5, scenes: [entry(1), entry(3)] } }), h.res());
    assert.equal(JSON.stringify(h.g.scenes[0]), saved);
    await assert.rejects(jobsApi.progress(h.req({ progress: 70 }, 'stale'), h.res()), { status: 409 });
    h.job.payload.sessionId = 'older-session';
    await assert.rejects(jobsApi.progress(h.req({ progress: 70, analysisCheckpoint: { count: 5, scenes: [entry(2)] } }), h.res()), { status: 409 });
    h.job.payload.sessionId = 'session';
    await assert.rejects(jobsApi.complete(h.req({ scenes: [entry(1), entry(3)] }), h.res()), { status: 400 });
    assert.equal(h.job.status, 'processing');
    h.g.consistency.visual = { oldMetadata: 'Preserved without revalidation' };
    await jobsApi.complete(h.req({ scenes: [1, 2, 3, 4, 5].map(entry), consistency: { masterStyle: '', characters: [], locations: [] } }), h.res());
    assert.equal(h.job.status, 'completed'); assert.equal(h.g.status, 'analyzed');
    assert.equal(JSON.stringify(h.g.scenes[0]), saved);
    assert.equal(h.g.consistency.visual.oldMetadata, 'Preserved without revalidation');
    assert.deepEqual(h.snapshots.at(-1).analysisRecovery.missingSceneNumbers, []);
    await jobsApi.complete(h.req({ scenes: [] }), h.res()); // lost-reply replay
    assert.equal(h.g.scenes.length, 5);
});

test('real retry endpoint enforces provider cooldown, blocks partial image generation and deduplicates concurrent retries', async (t) => {
    const h = setup(t);
    await jobsApi.progress(h.req({ progress: 45, analysisCheckpoint: { count: 5, scenes: [entry(1)] } }), h.res());
    await jobsApi.fail(h.req({ code: 'GROQ_RATE_TPM', retryAfterMs: 120000 }), h.res());
    assert.equal(h.g.status, 'analysis-partial'); assert.equal(h.job.errorCode, 'GROQ_RATE_TPM');
    const response = h.res();
    await assert.rejects(workspaceApi.enqueueAnalysis(h.req(), response), { status: 429 });
    assert.ok(Number(response.headers['Retry-After']) >= 119);
    assert.equal(h.creates, 0);
    await assert.rejects(workspaceApi.enqueueImages(h.req(), h.res()), { status: 409 });
    h.g.analysisRecovery.retryAt = new Date(Date.now() - 1).toISOString();
    const a = h.res(), b = h.res();
    await Promise.all([workspaceApi.enqueueAnalysis(h.req(), a), workspaceApi.enqueueAnalysis(h.req(), b)]);
    assert.equal(h.creates, 1);
    assert.equal(a.body.job.id, b.body.job.id);
    assert.equal(h.g.scenes.length, 1);
    assert.deepEqual(h.g.analysisRecovery.missingSceneNumbers, [2, 3, 4, 5]);
    await assert.rejects(jobsApi.progress(h.req({ progress: 80 }), h.res()), { status: 409 });
});

test('failure/cancellation settlement retains ready scenes, image status and persisted recovery state', async (t) => {
    const h = setup(t);
    await jobsApi.progress(h.req({ progress: 70, analysisCheckpoint: { count: 5, scenes: [entry(1)] } }), h.res());
    h.g.scenes[0].image = 'https://images.example.test/saved.png'; h.g.scenes[0].imageStatus = 'done';
    const saved = JSON.stringify(h.g.scenes);
    await settleContext(h.workspace, h.job, {}, true);
    assert.equal(h.g.status, 'analysis-partial');
    assert.equal(JSON.stringify(h.g.scenes), saved);
    assert.equal(h.snapshots.at(-1).analysisRecovery.count, 5);
});

test('planning-only recovery keeps exact missing numbers and a resumable partial state even with zero ready scenes', async (t) => {
    const h = setup(t);
    await jobsApi.progress(h.req({ progress: 20, analysisCheckpoint: { count: 5, plannedScenes: [{ sceneNumber: 1, description: 'Maya enters the observatory.' }], scenes: [] } }), h.res());
    await jobsApi.fail(h.req({ code: 'GROQ_SCENE_COUNT' }), h.res());
    assert.equal(h.g.status, 'analysis-partial');
    assert.equal(h.g.scenes.length, 0);
    assert.deepEqual(h.g.analysisRecovery.missingSceneNumbers, [1, 2, 3, 4, 5]);
    assert.equal(h.snapshots.at(-1).analysisRecovery.plannedScenes.length, 1);
});
