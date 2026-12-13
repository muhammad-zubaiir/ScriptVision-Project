const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService } = require('../src/services/groqService');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { createAnalysisWorker, WorkerError } = require('../src/workers/analysisWorker');
const { applyAnalysisCheckpoint, analysisResume, missingSceneNumbers } = require('../src/services/analysisCheckpoint');
const { applyScenePatch } = require('../src/services/generationState');
const { config, plan, prompts, response } = require('./fixtures/analysis');

function setup(count, respond) {
    let g = { id: 'session', config: { ...config, sceneCount: count }, scenes: [], status: 'analyzing' };
    const requests = [], updates = [];
    let status, token = 0, loseReply = false;
    const groq = createGroqService({ apiKey: 'offline-only', requestAttempts: 1, onDiagnostic: () => {}, fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content), name = body.response_format.json_schema.name;
        requests.push({ name, data });
        const value = respond(name, data, requests.length);
        return value instanceof Response ? value : response(value);
    } });
    const worker = createAnalysisWorker({ analyze: createStoryboardAnalyzer({ groq }), client: {
        claim: async () => { status = 'processing'; g.status = 'analyzing'; return { job: { id: 'job', type: 'script-analysis', claimToken: String(++token) }, payload: { config: g.config, resume: analysisResume(g) } }; },
        update: async (job, action, body) => {
            if (job.claimToken !== String(token) || status !== 'processing') throw new WorkerError(409);
            updates.push({ action, body });
            if (action === 'progress' && body.analysisCheckpoint) {
                applyAnalysisCheckpoint(g, body.analysisCheckpoint);
                // Simulate durable storage/reopen, not shared closure objects.
                g = JSON.parse(JSON.stringify(g));
                if (loseReply && g.scenes.length) { loseReply = false; throw new WorkerError(503); }
            }
            if (action === 'complete') {
                applyAnalysisCheckpoint(g, { count: g.analysisRecovery.count, scenes: body.scenes });
                assert.deepEqual(missingSceneNumbers(g), []);
                status = 'completed'; g.status = 'analyzed';
            }
            if (action === 'fail') { status = 'failed'; g.status = g.scenes.length ? 'analysis-partial' : 'analysis-failed'; }
        },
    } });
    return { worker, requests, updates, get generation() { return g; }, get status() { return status; }, loseCheckpointReply() { loseReply = true; } };
}
const keyed = (scenes) => ({ prompts: Object.fromEntries(prompts(scenes).prompts.map((p) => [`scene_${p.sceneNumber}`, { imagePrompt: p.imagePrompt }])) });

for (const count of [1, 2]) test(`${count}-scene boundary resumes a failed first slot without re-planning`, async () => {
    let fail = true;
    const h = setup(count, (name, data) => {
        if (name === 'storyboard_plan_v2') return plan(count);
        const result = keyed(data.scenes);
        if (fail && result.prompts.scene_1) result.prompts.scene_1.imagePrompt = '';
        return result;
    });
    assert.equal(await h.worker.runOnce(), 'failed');
    assert.deepEqual(missingSceneNumbers(h.generation), [1]);
    const before = h.requests.length; fail = false;
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.equal(h.requests.length - before, 1);
    assert.equal(h.requests.at(-1).data.scenes[0].sceneNumber, 1);
    assert.equal(h.generation.scenes.length, count);
});

for (const count of [5, 20, 50]) test(`${count} scenes: preserve partial success, resume only failed slot, retain edits/images and original numbering`, async () => {
    let fail = true;
    const h = setup(count, (name, data) => {
        if (name === 'storyboard_plan_v2') return plan(count);
        const result = keyed(data.scenes);
        if (fail && result.prompts.scene_3) result.prompts.scene_3.imagePrompt = '';
        return result;
    });
    assert.equal(await h.worker.runOnce(), 'failed');
    assert.equal(h.status, 'failed');
    assert.equal(h.generation.status, 'analysis-partial');
    assert.equal(h.generation.scenes.length, count - 1, 'later batches still save successes');
    assert.deepEqual(h.generation.analysisRecovery.missingSceneNumbers, [3]);
    assert.equal(h.requests.filter((q) => q.data.recovery && q.data.scenes[0].sceneNumber === 3).length, 2);
    assert.equal(h.updates.some((u) => u.action === 'complete'), false);
    const first = h.generation.scenes[0];
    h.generation.consistency.visual = { legacyMetadata: 'Retain without activating old validation' };
    applyScenePatch(first, { prompt: 'Maya now wears a blue jacket in a garden at dawn. A wide shot follows her carrying a silver lantern.' });
    first.image = 'https://images.example.test/previous.png'; first.imageHistory = [{ image: 'https://images.example.test/older.png' }];
    const saved = JSON.stringify(first), before = h.requests.length;
    fail = false;
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.equal(h.requests.length - before, 1);
    assert.deepEqual(h.requests.at(-1).data.scenes.map((s) => s.sceneNumber), [3]);
    assert.equal(JSON.stringify(h.generation.scenes[0]), saved);
    assert.equal(h.generation.consistency.visual.legacyMetadata, 'Retain without activating old validation');
    assert.deepEqual(h.generation.scenes.map((s) => s.number), Array.from({ length: count }, (_, i) => i + 1));
    assert.deepEqual(h.generation.scenes.map((s) => s.order), Array.from({ length: count }, (_, i) => i));
    assert.equal(h.generation.scenes.length, count);
    const done = h.requests.length;
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.equal(h.requests.length, done, 'completion replay spends no provider requests');
});

test('partial planning is saved and usable planned slots receive prompts; resume requests only missing plan/prompt slot', async () => {
    let recover = false;
    const h = setup(5, (name, data) => {
        if (name === 'storyboard_plan_v2') { const value = plan(5); value.scenes.splice(2, 1); return value; }
        if (name === 'storyboard_plan_recovery_v2') return { possible: recover, scenes: recover ? [plan(5).scenes[2]] : [] };
        return keyed(data.scenes);
    });
    assert.equal(await h.worker.runOnce(), 'failed');
    assert.deepEqual(h.generation.scenes.map((s) => s.number), [1, 2, 4, 5]);
    assert.deepEqual(missingSceneNumbers(h.generation), [3]);
    const before = h.requests.length;
    recover = true;
    assert.equal(await h.worker.runOnce(), 'completed');
    const requests = h.requests.slice(before);
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0].data.requestedSceneNumbers, [3]);
    assert.deepEqual(requests[1].data.scenes.map((s) => s.sceneNumber), [3]);
});

test('429 stops immediately, preserves prior scene checkpoints and forwards provider cooldown without quota relabeling', async () => {
    const h = setup(20, (name, data) => {
        if (name === 'storyboard_plan_v2') return plan(20);
        if (data.scenes[0].sceneNumber > 5) return Response.json({ error: { message: 'tokens per minute limit reached' } }, { status: 429, headers: { 'retry-after': '120' } });
        return keyed(data.scenes);
    });
    assert.equal(await h.worker.runOnce(), 'failed');
    assert.equal(h.requests.length, 3);
    assert.equal(h.generation.scenes.length, 5);
    assert.deepEqual(h.updates.at(-1), { action: 'fail', body: { code: 'GROQ_RATE_TPM', retryAfterMs: 120000 } });
    assert.equal(h.generation.analysisRecovery.missingSceneNumbers.length, 15);
});

test('lost checkpoint reply/reclaimed lease reuses persisted successes without duplicating provider work', async () => {
    const h = setup(20, (name, data) => name === 'storyboard_plan_v2' ? plan(20) : keyed(data.scenes));
    h.loseCheckpointReply();
    assert.equal(await h.worker.runOnce(), 'interrupted');
    assert.equal(h.generation.scenes.length, 5);
    const before = h.requests.length;
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.equal(h.requests.length - before, 3);
    assert.ok(h.requests.slice(before).every((q) => q.name === 'storyboard_prompts_v2' && q.data.scenes.every((s) => s.sceneNumber > 5)));
    assert.equal(new Set(h.generation.scenes.map((s) => s.id)).size, 20);
});

test('Auto resumes its selected count and an intentionally edited description without re-planning saved slots', async () => {
    let fail = true;
    const h = setup('auto', (name, data) => {
        if (name === 'storyboard_plan_v2') return plan(5);
        const value = keyed(data.scenes);
        if (fail && value.prompts.scene_3) value.prompts.scene_3.imagePrompt = '';
        return value;
    });
    assert.equal(await h.worker.runOnce(), 'failed');
    applyScenePatch(h.generation.scenes[0], { description: 'Maya enters a quiet garden in a blue jacket.' });
    const saved = JSON.stringify(h.generation.scenes[0]); fail = false;
    assert.equal(await h.worker.runOnce(), 'completed');
    assert.equal(JSON.stringify(h.generation.scenes[0]), saved);
    assert.equal(h.generation.scenes.length, 5);
    assert.equal(h.requests.filter((q) => q.name === 'storyboard_plan_v2').length, 1);
});

test('duplicate/out-of-range checkpoint slots are rejected; replays cannot overwrite prompts, images or history', () => {
    const g = { config: { sceneCount: 5 }, scenes: [] };
    const entry = { number: 3, description: 'A lantern lights the telescope.', prompt: 'A detailed view shows a silver lantern illuminating a brass telescope beneath the curved observatory windows.' };
    applyAnalysisCheckpoint(g, { count: 5, scenes: [entry] });
    g.scenes[0].image = 'https://images.example.test/saved.png';
    g.scenes[0].revision = 2;
    const snapshot = JSON.stringify(g);
    applyAnalysisCheckpoint(g, { count: 5, scenes: [{ ...entry, prompt: 'Outdated provider text' }] });
    assert.equal(JSON.stringify(g), snapshot);
    for (const scenes of [[entry, entry], [{ ...entry, number: 6 }]]) assert.throws(() => applyAnalysisCheckpoint(g, { count: 5, scenes }), { status: 400 });
    assert.equal(JSON.stringify(g), snapshot);
});
