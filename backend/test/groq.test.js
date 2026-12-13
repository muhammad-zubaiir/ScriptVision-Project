const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService, DEFAULT_MODEL } = require('../src/services/groqService');
const { invalidOutput } = require('../src/services/analysisErrors');
const { createStoryboardAnalyzer, validatePlan } = require('../src/services/storyboardAnalysis');
const { config, plan, prompts, response } = require('./fixtures/analysis');

const service = (fetchImpl, extra = {}) => createGroqService({ apiKey: 'mock-groq-test-key', fetchImpl, sleep: async () => {}, onDiagnostic: () => {}, ...extra });
const query = { system: 'Return JSON', data: { text: 'Test' }, name: 'test', schema: { type: 'object', properties: {}, required: [], additionalProperties: false }, validate: (v) => v };

test('Groq uses fixed HTTPS endpoint, server credentials and strict schema with tested model', async () => {
    const groq = service(async (url, options) => {
        assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
        assert.equal(options.headers.Authorization, 'Bearer mock-groq-test-key');
        assert.equal(options.redirect, 'error');
        const body = JSON.parse(options.body);
        assert.equal(body.model, DEFAULT_MODEL); assert.equal(body.reasoning_effort, 'low');
        assert.equal(body.response_format.json_schema.strict, true);
        assert.ok(!options.body.includes('mock-groq-test-key'));
        return response({ ok: true });
    });
    assert.deepEqual(await groq.structured(query), { ok: true });
});

test('manual analysis and batched prompts share continuity, style and aspect ratio', async () => {
    const requests = [];
    const groq = service(async (_url, options) => {
        const body = JSON.parse(options.body); requests.push(body);
        const data = JSON.parse(body.messages[1].content);
        return response(body.response_format.json_schema.name === 'storyboard_plan_v2' ? plan(6) : prompts(data.scenes));
    });
    const progress = [];
    const result = await createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq })({ ...config, sceneCount: 6, style: 'anime', aspectRatio: '9:16' }, { onProgress: async (value) => progress.push(value) });
    assert.equal(result.scenes.length, 6); assert.equal(requests.length, 3);
    assert.deepEqual(JSON.parse(requests[1].messages[1].content).consistency, JSON.parse(requests[2].messages[1].content).consistency);
    for (const scene of result.scenes) {
        assert.match(scene.prompt, /Anime storyboard/); assert.match(scene.prompt, /Aspect ratio 9:16/);
        assert.match(scene.prompt, /red wool coat/); assert.match(scene.prompt, /brass telescope/);
        assert.equal(scene.promptDirty, false); assert.ok(scene.prompt.length <= 2000);
    }
    assert.deepEqual(progress, [10, 40, 82, 90]);
});

test('Auto Scenes uses meaningful scene instruction and accepts a valid chosen count', async () => {
    const groq = service(async (_url, options) => {
        const body = JSON.parse(options.body); const data = JSON.parse(body.messages[1].content);
        if (body.response_format.json_schema.name === 'storyboard_plan_v2') {
            assert.match(body.messages[0].content, /Choose 1–50 meaningful scenes/);
            assert.ok(!body.messages[0].content.includes(config.script));
            assert.equal(data.script, config.script);
            return response(plan(3));
        }
        return response(prompts(data.scenes));
    });
    assert.equal((await createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq })({ ...config, sceneCount: 'auto' })).scenes.length, 3);
});

test('scene validation rejects wrong counts, numbers, shapes and oversized descriptions', () => {
    assert.throws(() => validatePlan(plan(1), config), { code: 'GROQ_INVALID_OUTPUT' });
    assert.throws(() => validatePlan(plan(51), { ...config, sceneCount: 'auto' }), { code: 'GROQ_INVALID_OUTPUT' });
    for (const change of [(v) => { v.scenes[1].sceneNumber = 1; }, (v) => { v.scenes[0].unexpected = 'field'; }, (v) => { v.scenes[0].description = ''; }, (v) => { v.scenes[0].description = 'x'.repeat(2001); }]) {
        const value = plan(); change(value); assert.throws(() => validatePlan(value, config), { code: 'GROQ_INVALID_OUTPUT' });
    }
});

test('missing prompts recover individually while keeping the valid plan', async () => {
    let planning = 0; let prompting = 0;
    const groq = service(async (_url, options) => {
        const body = JSON.parse(options.body);
        if (body.response_format.json_schema.name === 'storyboard_plan_v2') { planning++; return response(plan()); }
        prompting++;
        return response(prompting === 1 ? { prompts: [] } : prompts(JSON.parse(body.messages[1].content).scenes));
    });
    assert.equal((await createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq })(config)).scenes.length, 2);
    assert.equal(planning, 1); assert.equal(prompting, 3);
});

test('malformed JSON gets one repair and persistently invalid output fails safely', async () => {
    let calls = 0;
    const groq = service(async () => ++calls === 1 ? response(null, { message: { content: '{bad' } }) : response({ valid: true }));
    assert.deepEqual(await groq.structured(query), { valid: true }); assert.equal(calls, 2);
    calls = 0;
    await assert.rejects(service(async () => { calls++; return response({}); }).structured({ ...query, validate: () => { throw invalidOutput(); } }), { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(calls, 2);
});

test('Groq refusals and authentication errors never retry or reveal provider text', async () => {
    for (const code of ['GROQ_REFUSAL', 'GROQ_AUTH', 'GROQ_REQUEST']) {
        let calls = 0;
        const groq = service(async () => {
            calls++;
            return code === 'GROQ_REFUSAL' ? response(null, { message: { refusal: 'private-provider-text' } }) : new Response('private-provider-text', { status: code === 'GROQ_AUTH' ? 401 : 400 });
        });
        await assert.rejects(groq.structured(query), (error) => error.code === code && !error.message.includes('private-provider-text'));
        assert.equal(calls, 1);
    }
});

test('429 and transient failures retry with backoff; long Retry-After is not ignored', async () => {
    let calls = 0; const waits = [];
    const groq = service(async () => {
        calls++;
        return calls === 1 ? new Response('', { status: 429, headers: { 'retry-after': '3' } }) : calls === 2 ? new Response('', { status: 503 }) : response({ ok: true });
    }, { sleep: async (ms) => { waits.push(ms); } });
    await groq.structured(query); assert.equal(calls, 3); assert.deepEqual(waits, [3000, 2000]);
    calls = 0;
    await assert.rejects(service(async () => { calls++; return new Response('', { status: 429, headers: { 'retry-after': '3600' } }); }).structured(query), { code: 'GROQ_RATE_LIMIT' });
    assert.equal(calls, 1);
});

test('timeouts are bounded and cancellation stops retrying immediately', async () => {
    let calls = 0;
    const hangingFetch = async (_url, { signal }) => { calls++; return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true })); };
    // Keep the event loop alive while AbortSignal.timeout's unref timer runs.
    const keepAlive = setInterval(() => {}, 1000);
    try {
        await assert.rejects(service(hangingFetch, { timeoutMs: 5 }).structured(query), { code: 'GROQ_TIMEOUT' });
        assert.equal(calls, 3); calls = 0;
        const controller = new AbortController();
        const pending = service(hangingFetch).structured(query, { signal: controller.signal });
        controller.abort();
        await assert.rejects(pending, { name: 'AbortError' }); assert.equal(calls, 1);
    } finally { clearInterval(keepAlive); }
});

test('missing key fails before any network request', () => {
    assert.throws(() => service(() => { throw new Error('Must not fetch'); }, { apiKey: '' }), { code: 'GROQ_CONFIGURATION' });
});

for (const count of [1, 20]) test(`manual ${count}-scene boundary completes with bounded prompt batches`, async () => {
    let calls = 0;
    const groq = service(async (_url, options) => {
        calls++;
        const body = JSON.parse(options.body); const data = JSON.parse(body.messages[1].content);
        if (body.response_format.json_schema.name === 'storyboard_plan_v2') return response(plan(count));
        assert.ok(data.scenes.length <= 5);
        return response(prompts(data.scenes));
    });
    const result = await createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq })({ ...config, sceneCount: count });
    assert.equal(result.scenes.length, count);
    assert.equal(calls, 1 + Math.ceil(count / 5));
    assert.deepEqual(result.scenes.map((scene) => scene.number), Array.from({ length: count }, (_, i) => i + 1));
});

test('truncated completion and empty model content fail after a bounded repair', async () => {
    for (const extras of [{ finish_reason: 'length' }, { message: { content: '' } }]) {
        let calls = 0;
        await assert.rejects(service(async () => { calls++; return response({}, extras); }).structured(query), { code: 'GROQ_INVALID_OUTPUT' });
        assert.equal(calls, 2);
    }
});
