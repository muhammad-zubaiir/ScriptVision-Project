const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { MongoMemoryReplSet } = require('mongodb-memory-server');

// Isolated credentials and an ephemeral replica set; never use an application DB.
process.env.JWT_SECRET = 'phase-one-test-jwt-not-a-production-secret';
process.env.DATA_ENCRYPTION_KEY = 'phase-one-test-encryption-not-production';
process.env.INTERNAL_JOB_TOKEN = 'phase-one-test-worker-not-production';
process.env.GROQ_WORKER_ENABLED = 'false';
process.env.IMAGE_WORKER_ENABLED = 'false';
const app = require('../src/server');
const User = require('../src/models/User');
const Workspace = require('../src/models/Workspace');
const Project = require('../src/models/Project');
const Job = require('../src/models/Job');
const Scene = require('../src/models/Scene');
const { recoverExpiredJobs } = require('../src/services/jobLifecycle');
const { normalizeScenes, applyScenePatch, scenePatch } = require('../src/services/generationState');
let mongo;
let userNumber = 0;
before(async () => {
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await mongoose.connect(mongo.getUri());
    await Promise.all([User, Workspace, Project, Job, Scene].map((model) => model.init()));
});
after(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });

async function account() {
    const user = await User.create({ name: 'Test User', email: `test${++userNumber}@example.test` });
    const token = jwt.sign({ sub: user.id, ver: 0 }, process.env.JWT_SECRET, { algorithm: 'HS256', issuer: 'scriptvision', audience: 'scriptvision-client', expiresIn: '1h' });
    return { user, call(method, path, body) { return request(app)[method](`/api${path}`).set('Authorization', `Bearer ${token}`).send(body); } };
}
const worker = (method, path, body, token) => {
    const req = request(app)[method](`/api/internal/jobs${path}`).set('x-worker-token', process.env.INTERNAL_JOB_TOKEN);
    if (token) req.set('x-claim-token', token);
    return req.send(body);
};
const { MAX_SCENES } = require('../src/config/generationLimits');
const config = { name: 'Test project', script: 'A traveler walks through a quiet forest and discovers a small house beside the river.', style: 'cinematic', aspectRatio: '16:9', sceneCount: 1 };
const scenes = [{ id: 'scene-1', description: 'A traveler reaches a quiet forest house.', prompt: 'Wide cinematic frame of a traveler and a forest house.' }];
async function start(a, extra = {}) { const result = await a.call('post', '/workspace/generation', { ...config, ...extra }); assert.equal(result.status, 201, JSON.stringify(result.body)); return result.body.session; }
async function analyzed(a, extra = {}) {
    const g = await start(a, extra);
    const queued = await a.call('post', '/workspace/generation/analyze', { sessionId: g.id }); assert.equal(queued.status, 202);
    const claim = await worker('get', '/next?type=script-analysis'); assert.equal(claim.status, 200);
    const done = await worker('post', `/${claim.body.job.id}/complete`, { scenes }, claim.body.job.claimToken); assert.equal(done.status, 200, JSON.stringify(done.body));
    return (await a.call('get', '/workspace/generation')).body.session;
}
async function imageJob(a) {
    const queued = await a.call('post', '/workspace/generation/images'); assert.equal(queued.status, 202);
    const claimed = await worker('get', '/next?type=image-generation'); assert.equal(claimed.status, 200);
    return claimed.body.job;
}

test('analysis validates count, normalized IDs, and persisted field bounds', () => {
    assert.throws(() => normalizeScenes(scenes, 2), /count/);
    assert.throws(() => normalizeScenes([{ ...scenes[0], id: 'scene-2' }, { ...scenes[0], id: undefined }], 'auto'), /unique/);
    assert.throws(() => normalizeScenes([{ ...scenes[0], description: 'x'.repeat(2001) }], 1), /description/);
    assert.throws(() => normalizeScenes(Array.from({ length: 51 }, (_, i) => ({ ...scenes[0], id: String(i) })), 'auto'), /1–50/);
    assert.throws(() => scenePatch({ prompt: 5 }), /prompt/);
});

test('editing visual details invalidates prompts and marks old images stale', () => {
    const scene = { ...scenes[0], image: 'https://example.test/old.png', revision: 0 };
    applyScenePatch(scene, scenePatch({ description: 'A traveler reaches a city.' }));
    assert.equal(scene.prompt, ''); assert.equal(scene.promptDirty, true); assert.equal(scene.imageStale, true); assert.equal(scene.revision, 1);
    const promptOnly = { ...scenes[0], image: 'https://example.test/old.png' };
    applyScenePatch(promptOnly, scenePatch({ prompt: 'New composition' }));
    assert.equal(promptOnly.imageStale, true); assert.equal(promptOnly.promptDirty, false);
});

test('concurrent start retries and analysis enqueue create one project and job', async () => {
    const a = await account();
    const responses = await Promise.all(Array.from({ length: 4 }, () => a.call('post', '/workspace/generation', { ...config, requestId: 'same-start' })));
    for (const response of responses) assert.equal(response.status, 201, JSON.stringify(response.body));
    assert.equal(new Set(responses.map((r) => r.body.session.projectId)).size, 1);
    const queued = await Promise.all(Array.from({ length: 5 }, () => a.call('post', '/workspace/generation/analyze')));
    for (const r of queued) assert.equal(r.status, 202, JSON.stringify(r.body));
    assert.equal(new Set(queued.map((r) => r.body.job.id)).size, 1);
    await a.call('post', `/workspace/jobs/${queued[0].body.job.id}/cancel`);
});

test('unfinished projects survive switching sessions and owner checks protect resume', async () => {
    const a = await account(); const b = await account();
    const first = await analyzed(a);
    await start(a, { name: 'Second project' });
    assert.equal((await a.call('get', '/projects')).body.projects.length, 2);
    assert.equal((await b.call('post', `/workspace/generation/resume/${first.projectId}`)).status, 404);
    const resumed = await a.call('post', `/workspace/generation/resume/${first.projectId}`);
    assert.equal(resumed.status, 200); assert.equal(resumed.body.session.scenes.length, 1); assert.equal(resumed.body.session.config.script, config.script);
    const listed = (await a.call('get', '/projects')).body.projects;
    assert.ok(listed.every((p) => !p.generation && !p.scriptEncrypted));
});

test('project list uses each project’s own first completed scene image as its cover', async () => {
    const a = await account();
    const first = await Project.create({ owner: a.user._id, title: 'Forest story' });
    const second = await Project.create({ owner: a.user._id, title: 'Ocean story' });
    const images = new Map([
        [first._id.toString(), 'https://images.example.test/forest.png'],
        [second._id.toString(), 'https://images.example.test/ocean.png'],
    ]);
    await Scene.create([
        { owner: a.user._id, project: first._id, title: 'Scene 1', order: 0, number: 1, image: images.get(first._id.toString()), imageStatus: 'done' },
        { owner: a.user._id, project: second._id, title: 'Scene 1', order: 0, number: 1, image: images.get(second._id.toString()), imageStatus: 'done' },
    ]);

    const listed = (await a.call('get', '/projects')).body.projects;
    assert.equal(listed.find((project) => project.id === first._id.toString()).coverImage, images.get(first._id.toString()));
    assert.equal(listed.find((project) => project.id === second._id.toString()).coverImage, images.get(second._id.toString()));
    assert.notEqual(
        listed.find((project) => project.id === first._id.toString()).coverImage,
        listed.find((project) => project.id === second._id.toString()).coverImage,
    );
});

test('expired leases recover; stale workers cannot finish a reclaimed job', async () => {
    const a = await account(); await start(a);
    const queued = await a.call('post', '/workspace/generation/analyze');
    const first = (await worker('get', '/next?type=script-analysis')).body.job;
    assert.equal(first.id, queued.body.job.id);
    await Job.updateOne({ _id: first.id }, { $set: { leaseExpiresAt: new Date(0) } });
    await recoverExpiredJobs();
    assert.equal((await Job.findById(first.id)).status, 'queued');
    const second = (await worker('get', '/next?type=script-analysis')).body.job;
    assert.equal(second.attempts, 2);
    assert.equal((await worker('post', `/${first.id}/complete`, { scenes }, first.claimToken)).status, 409);
    assert.equal((await worker('post', `/${first.id}/complete`, { scenes })).status, 409);
    assert.equal((await worker('post', `/${first.id}/heartbeat`, {}, second.claimToken)).status, 200);
    assert.equal((await worker('post', `/${first.id}/complete`, { scenes }, second.claimToken)).status, 200);
});

test('recovery stops retrying after the maximum attempts', async () => {
    const a = await account(); await start(a);
    const queued = await a.call('post', '/workspace/generation/analyze');
    await Job.updateOne({ _id: queued.body.job.id }, { $set: { status: 'processing', attempts: 3, leaseExpiresAt: new Date(0) } });
    await recoverExpiredJobs();
    assert.equal((await Job.findById(queued.body.job.id)).status, 'failed');
    assert.equal((await a.call('get', '/workspace/generation')).body.session.status, 'analysis-failed');
});

test('cancellation and completion race produces one consistent terminal state', async () => {
    const a = await account(); await start(a);
    await a.call('post', '/workspace/generation/analyze');
    const job = (await worker('get', '/next?type=script-analysis')).body.job;
    await Promise.all([a.call('post', `/workspace/jobs/${job.id}/cancel`), worker('post', `/${job.id}/complete`, { scenes }, job.claimToken)]);
    const saved = await Job.findById(job.id);
    const g = (await a.call('get', '/workspace/generation')).body.session;
    assert.ok(['cancelled', 'completed'].includes(saved.status));
    assert.equal(g.status, saved.status === 'completed' ? 'analyzed' : 'draft');
    if (saved.status === 'cancelled') assert.equal(g.scenes.length, 0);
});

test('cancelling an old job does not modify the new generation session', async () => {
    const a = await account(); await start(a);
    const queued = await a.call('post', '/workspace/generation/analyze');
    const next = await start(a, { name: 'New session' });
    await a.call('post', `/workspace/jobs/${queued.body.job.id}/cancel`);
    const g = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(g.id, next.id); assert.equal(g.status, 'draft');
});

test('partial images survive failure and retry; finalization is idempotent', async () => {
    const a = await account(); const g = await analyzed(a);
    let job = await imageJob(a);
    const image = { sceneId: 'scene-1', image: 'https://example.test/original.png' };
    assert.equal((await worker('patch', `/${job.id}/progress`, { progress: 80, images: [image] }, job.claimToken)).status, 200);
    await worker('post', `/${job.id}/fail`, { message: 'do-not-echo-provider-secret' }, job.claimToken);
    const failed = (await a.call('get', '/workspace/generation')).body.session;
    assert.equal(failed.scenes[0].image, image.image); assert.ok(!failed.imageJob.error.includes('secret'));
    job = await imageJob(a);
    assert.equal((await worker('post', `/${job.id}/complete`, { images: [] }, job.claimToken)).status, 200);
    const results = await Promise.all([a.call('post', '/workspace/generation/complete'), a.call('post', '/workspace/generation/complete')]);
    for (const r of results) assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(await Project.countDocuments({ owner: a.user.id }), 1);
    assert.equal(await Scene.countDocuments({ project: g.projectId }), 1);
    assert.equal((await Project.findById(g.projectId)).status, 'completed');
});

test('worker rejects unknown/duplicate image IDs and invalid scene counts', async () => {
    const a = await account(); await analyzed(a); const job = await imageJob(a);
    const image = { sceneId: 'scene-1', image: 'https://example.test/1.png' };
    assert.equal((await worker('post', `/${job.id}/complete`, { images: [image, image] }, job.claimToken)).status, 400);
    assert.equal((await worker('patch', `/${job.id}/progress`, { progress: 50, images: [{ ...image, sceneId: 'unknown' }] }, job.claimToken)).status, 400);
    await a.call('post', `/workspace/jobs/${job.id}/cancel`);
});

test('scene limit is enforced on creation, never on reading legacy projects', async () => {
    const a = await account();
    const project = await Project.create({ owner: a.user.id, title: 'Existing', sceneCount: MAX_SCENES, status: 'completed' });
    await Scene.insertMany(Array.from({ length: MAX_SCENES }, (_, i) => ({ owner: a.user.id, project: project.id, title: `Scene ${i}`, number: i + 1, order: i })));
    assert.equal((await a.call('post', `/scenes/project/${project.id}`, { title: 'Too many' })).status, 409);
    assert.equal((await a.call('get', `/scenes/project/${project.id}`)).body.scenes.length, MAX_SCENES);
});

test('script editing preserves project identity and encrypted draft content', async () => {
    const a = await account(); const g = await analyzed(a);
    assert.equal((await a.call('post', '/workspace/generation/return-to-script', { ...config, sessionId: g.id })).status, 200);
    const script = config.script + ' The traveler knocks on the door.';
    assert.equal((await a.call('put', '/workspace/draft', { ...config, script, projectId: g.projectId })).status, 200);
    const restored = (await a.call('get', '/workspace/draft')).body.draft;
    assert.equal(restored.projectId, g.projectId); assert.equal(restored.script, script);
    const resumed = await start(a, { script, projectId: g.projectId });
    assert.equal(resumed.projectId, g.projectId);
    const saved = await Project.findById(g.projectId).select('+scriptEncrypted');
    assert.ok(!saved.scriptEncrypted.includes('traveler'));
});

test('polling has a separate rate budget from mutations', async () => {
    const a = await account(); await start(a);
    for (let i = 0; i < 310; i++) {
        const result = await a.call('get', '/workspace/generation');
        assert.equal(result.status, 200, `poll ${i}: ${JSON.stringify(result.body)}`);
    }
    assert.equal((await a.call('post', '/workspace/generation', { ...config, name: 'After polling' })).status, 201);
});

test('settings hydration and updates preserve the frontend contract', async () => {
    const a = await account();
    const initial = await a.call('get', '/workspace/settings');
    assert.equal(initial.status, 200, JSON.stringify(initial.body));
    assert.equal(initial.body.settings.autoSave, true);
    const saved = await a.call('patch', '/workspace/settings', { autoSave: false });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.settings.autoSave, false);
});

test('resumed script drafts remain synchronized after database reconnect', async () => {
    const a = await account(); const g = await start(a);
    await start(a, { name: 'Other project' });
    assert.equal((await a.call('post', `/workspace/generation/resume/${g.projectId}`)).status, 200);
    assert.equal((await a.call('get', '/workspace/draft')).body.draft.projectId, g.projectId);
    const script = 'Still writing'; // Incomplete drafts must remain editable, not auto-analyzed.
    assert.equal((await a.call('put', '/workspace/draft', { ...config, script, projectId: g.projectId })).status, 200);
    await mongoose.disconnect();
    await mongoose.connect(mongo.getUri());
    const restored = await a.call('post', `/workspace/generation/resume/${g.projectId}`);
    assert.equal(restored.body.session.config.script, script);
    assert.equal(restored.body.session.status, 'draft');
    assert.equal((await a.call('get', '/workspace/draft')).body.draft.script, script);
});

test('legacy workspace-only generations become durable without losing scenes', async () => {
    const a = await account();
    const { encrypt } = require('../src/utils/crypto');
    const { script, ...settings } = config;
    await Workspace.create({ owner: a.user.id, generation: { config: { ...settings, scriptEncrypted: encrypt(script) }, scenes: normalizeScenes(scenes, 1), status: 'analyzed' } });
    const responses = await Promise.all([a.call('get', '/workspace/generation'), a.call('get', '/workspace/generation')]);
    for (const response of responses) assert.equal(response.status, 200);
    assert.equal(responses[0].body.session.projectId, responses[1].body.session.projectId);
    assert.equal(await Project.countDocuments({ owner: a.user.id }), 1);
    await a.call('delete', '/workspace/generation');
    const resumed = await a.call('post', `/workspace/generation/resume/${responses[0].body.session.projectId}`);
    assert.equal(resumed.body.session.scenes.length, 1);
});

test('completed snapshots cannot reset an edited storyboard or overwrite its count', async () => {
    const a = await account(); const g = await analyzed(a); const job = await imageJob(a);
    await worker('post', `/${job.id}/complete`, { images: [{ sceneId: 'scene-1', image: 'https://example.test/1.png' }] }, job.claimToken);
    assert.equal((await a.call('post', '/workspace/generation/complete')).status, 201);
    assert.equal((await a.call('post', `/scenes/project/${g.projectId}`, { title: 'Added later' })).status, 201);
    assert.equal((await a.call('post', '/workspace/generation/return-to-script', config)).status, 409);
    const other = await start(a, { name: 'Other' });
    assert.equal((await a.call('post', `/workspace/generation/resume/${g.projectId}`)).status, 200);
    assert.equal((await a.call('delete', `/projects/${other.projectId}`)).status, 200);
    assert.equal((await Project.findById(g.projectId)).sceneCount, 2);
    assert.equal(await Scene.countDocuments({ project: g.projectId }), 2);
});

test('duplicate regeneration, cancellation races, and scene deletion preserve images', async () => {
    const a = await account(); const b = await account();
    const project = await Project.create({ owner: a.user.id, title: 'Regeneration', status: 'completed' });
    const scene = await Scene.create({ owner: a.user.id, project: project.id, title: 'Original', image: 'https://example.test/old.png', imageStatus: 'done' });
    const queued = await Promise.all([a.call('post', `/scenes/${scene.id}/regenerate-image`), a.call('post', `/scenes/${scene.id}/regenerate-image`)]);
    for (const result of queued) assert.equal(result.status, 202, JSON.stringify(result.body));
    assert.equal(queued[0].body.job.id, queued[1].body.job.id);
    const job = (await worker('get', '/next?type=image-regeneration')).body.job;
    assert.equal((await a.call('patch', `/scenes/${scene.id}`, { prompt: 'Edit during generation' })).status, 409);
    assert.equal((await b.call('post', `/workspace/jobs/${job.id}/cancel`)).status, 404);
    await Promise.all([a.call('post', `/workspace/jobs/${job.id}/cancel`), worker('post', `/${job.id}/complete`, { image: 'https://example.test/new.png' }, job.claimToken)]);
    const saved = await Job.findById(job.id); const updated = await Scene.findById(scene.id);
    assert.equal(updated.image, saved.status === 'completed' ? 'https://example.test/new.png' : 'https://example.test/old.png');
    assert.equal(updated.imageStatus, 'done');
    await a.call('post', `/scenes/${scene.id}/regenerate-image`);
    const next = (await worker('get', '/next?type=image-regeneration')).body.job;
    assert.equal((await a.call('delete', `/scenes/${scene.id}`)).status, 200);
    assert.equal((await worker('post', `/${next.id}/complete`, { image: 'https://example.test/late.png' }, next.claimToken)).status, 409);
    assert.equal((await Project.findById(project.id)).sceneCount, 0);
});

test('stale tabs cannot clear another session and internal callbacks require authentication', async () => {
    const a = await account(); const first = await start(a); const second = await start(a);
    assert.equal((await a.call('delete', '/workspace/generation', { sessionId: first.id })).status, 409);
    assert.equal((await a.call('get', '/workspace/generation')).body.session.id, second.id);
    assert.equal((await request(app).get('/api/internal/jobs/next')).status, 401);
});
