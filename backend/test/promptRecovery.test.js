const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService } = require('../src/services/groqService');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { createAnalysisWorker } = require('../src/workers/analysisWorker');
const { config, plan, prompts, response } = require('./fixtures/analysis');

function harness(count, respond) {
    const requests = [];
    const diagnostics = [];
    const source = plan(count);
    source.scenes.forEach((scene) => { scene.description = `Maya studies chart ${scene.sceneNumber} inside the Observatory.`; });
    const groq = createGroqService({
        apiKey: 'mock-test-key', requestAttempts: 1,
        onDiagnostic: (d) => diagnostics.push(d),
        fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body);
            const data = JSON.parse(body.messages[1].content);
            requests.push({ body, data });
            if (body.response_format.json_schema.name === 'storyboard_plan_v2') return response(source);
            assert.deepEqual(data.consistency.characters, source.characters);
            assert.deepEqual(data.consistency.locations, source.locations);
            assert.equal(body.messages.length, 2, 'transport must not repeat a whole batch for content repair');
            return respond(data, body);
        },
    });
    return { analyze: createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq }), requests, diagnostics, source };
}

for (const count of [2, 5, 8, 10, 20]) test(`${count} scenes: preserve valid prompts, recover oversized/missing/non-text entries in order`, async () => {
    const saved = new Map();
    const repairs = new Map();
    const h = harness(count, (data) => {
        const value = prompts(data.scenes);
        if (data.recovery) {
            assert.equal(data.scenes.length, 1);
            const number = data.scenes[0].sceneNumber;
            assert.ok(!saved.has(number), 'valid initial prompts must never be regenerated');
            repairs.set(number, (repairs.get(number) || 0) + 1);
            // Exercise a second bounded attempt for an oversized scene.
            if (data.recovery.failure.reason === 'TEXT_LENGTH') {
                assert.equal(data.recovery.failure.actual, 1641);
                assert.equal(data.recovery.failure.max, 1500);
                value.prompts[0].imagePrompt = null;
            }
            return response(value);
        }
        // First entry stays valid, second is too long, third is not text,
        // fourth/fifth are omitted. Return reversed order deliberately.
        saved.set(value.prompts[0].sceneNumber, value.prompts[0].imagePrompt);
        if (value.prompts[1]) value.prompts[1].imagePrompt = value.prompts[1].imagePrompt.padEnd(1641, 'x');
        if (value.prompts[2]) value.prompts[2].imagePrompt = null;
        value.prompts = value.prompts.slice(0, 3).reverse();
        return response(value);
    });
    const progress = [];
    const result = await h.analyze({ ...config, sceneCount: count }, { onProgress: async (p) => progress.push(p) });
    assert.equal(result.scenes.length, count);
    assert.deepEqual(result.scenes.map((s) => s.number), Array.from({ length: count }, (_, i) => i + 1));
    for (const scene of result.scenes) {
        assert.ok(scene.prompt.includes(scene.description));
        assert.ok(scene.prompt.includes('Maya'));
        assert.ok(scene.prompt.includes('Observatory'));
        assert.equal(scene.promptDirty, false);
        if (saved.has(scene.number)) assert.ok(scene.prompt.includes(saved.get(scene.number)));
        else assert.ok(repairs.get(scene.number) >= 1 && repairs.get(scene.number) <= 2);
    }
    assert.equal(h.requests.filter((r) => r.body.response_format.json_schema.name === 'storyboard_plan_v2').length, 1);
    assert.ok(h.requests.length <= 1 + Math.ceil(count / 5) + 2 * count);
    assert.ok(progress.every((p, i) => !i || p >= progress[i - 1]));
    assert.equal(progress.at(-1), 90);
});

test('exact expected-five/received-one failure retains the one valid prompt', async () => {
    const recoveryNumbers = [];
    const h = harness(5, (data) => {
        if (!data.recovery) return response(prompts([data.scenes[0]]));
        recoveryNumbers.push(data.scenes[0].sceneNumber);
        return response(prompts(data.scenes));
    });
    const result = await h.analyze({ ...config, sceneCount: 5 });
    assert.equal(result.scenes.length, 5);
    assert.deepEqual(recoveryNumbers, [2, 3, 4, 5]);
    assert.ok(h.diagnostics.some((d) => d.reason === 'ARRAY_COUNT' && d.expected === 5 && d.actual === 1));
    assert.equal(h.requests.length, 6);
});

for (const kind of ['truncated', 'malformed', 'wrong shape']) test(`${kind} batch recovers with single-scene requests without unsafe parsing`, async () => {
    const h = harness(5, (data) => {
        if (data.recovery) return response(prompts(data.scenes));
        if (kind === 'truncated') return response(null, { finish_reason: 'length', message: { content: JSON.stringify(prompts(data.scenes)).slice(0, -20) } });
        if (kind === 'malformed') return response(null, { message: { content: '{"prompts":[' } });
        return response({ unexpected: 'private-provider-text' });
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 5 })).scenes.length, 5);
    assert.equal(h.requests.length, 7);
    assert.ok(!JSON.stringify(h.diagnostics).includes('private-provider-text'));
});

test('duplicate numbers invalidate both candidates while unrelated valid entries survive', async () => {
    const repairs = [];
    const h = harness(5, (data) => {
        if (data.recovery) { repairs.push(data.scenes[0].sceneNumber); return response(prompts(data.scenes)); }
        const value = prompts(data.scenes);
        value.prompts[1].sceneNumber = 1;
        return response(value);
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 5 })).scenes.length, 5);
    assert.deepEqual(repairs, [1, 2]);
});

test('unknown/string scene IDs cannot overwrite a validated scene', async () => {
    const h = harness(2, (data) => {
        const value = prompts(data.scenes);
        if (!data.recovery) value.prompts[1].sceneNumber = 'scene-2';
        else {
            assert.equal(data.scenes[0].sceneNumber, 2);
            assert.equal(data.recovery.failure.reason, 'PROMPT_SCENE_NUMBER');
        }
        return response(value);
    });
    assert.equal((await h.analyze(config)).scenes.length, 2);
    assert.equal(h.requests.length, 3);
});

test('persistent invalid prompt exhausts two singleton attempts, never completes with placeholders', async () => {
    const h = harness(20, (data) => {
        const value = prompts(data.scenes);
        const invalid = value.prompts.find((p) => p.sceneNumber === 2);
        if (invalid) invalid.imagePrompt = 'x'.repeat(1641);
        return response(value);
    });
    await assert.rejects(h.analyze({ ...config, sceneCount: 20 }), (error) =>
        error.code === 'GROQ_INVALID_OUTPUT' && error.diagnostic.reason === 'TEXT_LENGTH' && error.diagnostic.actual === 1641);
    assert.equal(h.requests.length, 4, 'one plan, one batch, two singleton attempts; stop before next batch');
});

test('all-invalid first attempts use a bounded worst-case request budget', async () => {
    const attempts = new Map();
    const h = harness(20, (data) => {
        if (!data.recovery) return response({ prompts: [] });
        const n = data.scenes[0].sceneNumber;
        attempts.set(n, (attempts.get(n) || 0) + 1);
        return response(attempts.get(n) === 1 ? { prompts: [] } : prompts(data.scenes));
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 20 })).scenes.length, 20);
    assert.equal(h.requests.length, 45); // 1 plan + 4 batches + 2 * 20 repairs
});

test('cancellation after partial acceptance stops recovery before any next request', async () => {
    const controller = new AbortController();
    const h = harness(5, (data) => response(prompts([data.scenes[0]])));
    await assert.rejects(h.analyze({ ...config, sceneCount: 5 }, { signal: controller.signal,
        onProgress: async (p) => { if (p > 40) controller.abort(); } }), { name: 'AbortError' });
    assert.equal(h.requests.length, 2);
});

for (const status of [401, 429, 503]) test(`HTTP ${status} does not trigger semantic recovery`, async () => {
    const h = harness(5, () => new Response('', { status }));
    await assert.rejects(h.analyze({ ...config, sceneCount: 5 }));
    assert.equal(h.requests.length, 2);
});

test('provider refusal is terminal, with no single-scene recovery', async () => {
    const h = harness(5, () => response(null, { message: { refusal: 'private text' } }));
    await assert.rejects(h.analyze({ ...config, sceneCount: 5 }), { code: 'GROQ_REFUSAL' });
    assert.equal(h.requests.length, 2);
});

for (const recoverable of [true, false]) test(`worker ${recoverable ? 'completes recovered scenes once' : 'fails without submitting partial scenes'}`, async () => {
    const h = harness(5, (data) => response(data.recovery
        ? (recoverable ? prompts(data.scenes) : { prompts: [] })
        : prompts([data.scenes[0]])));
    const updates = [];
    const client = {
        claim: async () => ({ job: { id: 'job', type: 'script-analysis', claimToken: 'fake-claim' }, payload: { config: { ...config, sceneCount: 5 } } }),
        update: async (_job, action, body) => { updates.push({ action, body }); },
    };
    const status = await createAnalysisWorker({ client, analyze: h.analyze }).runOnce();
    if (recoverable) {
        assert.equal(status, 'completed');
        const completed = updates.filter((u) => u.action === 'complete');
        assert.equal(completed.length, 1);
        assert.equal(completed[0].body.scenes.length, 5);
        assert.deepEqual(completed[0].body.consistency.characters, h.source.characters);
        assert.deepEqual(completed[0].body.scenes.map((s) => s.number), [1, 2, 3, 4, 5]);
    } else {
        assert.equal(status, 'failed');
        assert.equal(updates.filter((u) => u.action === 'complete').length, 0);
        assert.deepEqual(updates.at(-1), { action: 'fail', body: { code: 'GROQ_INVALID_OUTPUT' } });
    }
});
