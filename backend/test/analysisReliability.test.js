const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService } = require('../src/services/groqService');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { publicJob } = require('../src/services/generationState');
const { config, plan, prompts, response } = require('./fixtures/analysis');

function harness(handler) {
    const requests = [], diagnostics = [];
    const groq = createGroqService({ apiKey: 'offline-test', requestAttempts: 1,
        onDiagnostic: (d) => diagnostics.push(d), fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
            const name = body.response_format.json_schema.name;
            requests.push({ name, body, data });
            return handler(name, data, body, requests.length);
        } });
    return { requests, diagnostics, analyze: createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq }) };
}
const rejected = (value) => new Response(JSON.stringify({ error: { code: 'json_validate_failed',
    message: 'Generated JSON did not match expected schema: missing property sceneNumber. private-provider-text',
    failed_generation: typeof value === 'string' ? value : JSON.stringify(value) } }), { status: 400 });

for (const [expected, actual] of [[20, 18], [40, 36], [50, 28], [50, 0], [5, 0]]) {
    test(`observed manual ${expected}/${actual} mismatch recovers exact count without replacing accepted scenes`, async () => {
        const source = plan(expected);
        source.scenes.forEach((s) => { s.description = `Maya follows the story's distinct visual event ${s.sceneNumber} at the Observatory.`; });
        const h = harness((name, data) => {
            if (name === 'storyboard_plan_v2') return response({ ...source, scenes: source.scenes.slice(0, actual) });
            if (name === 'storyboard_plan_recovery_v2') {
                assert.ok(data.requestedSceneNumbers.length <= 5);
                assert.ok(data.requestedSceneNumbers.every((n) => n > actual));
                assert.deepEqual(data.acceptedScenes.slice(0, actual), source.scenes.slice(0, actual));
                return response({ possible: true, scenes: source.scenes.filter((s) => data.requestedSceneNumbers.includes(s.sceneNumber)).reverse() });
            }
            return response(prompts(data.scenes));
        });
        const result = await h.analyze({ ...config, sceneCount: expected });
        assert.deepEqual(result.scenes.map((s) => s.description), source.scenes.map((s) => s.description));
        assert.deepEqual(result.scenes.map((s) => s.number), Array.from({ length: expected }, (_, i) => i + 1));
        assert.equal(h.requests.length, 1 + Math.ceil((expected - actual) / 5) + Math.ceil(expected / 5));
        assert.ok(h.diagnostics.some((d) => d.actual === actual && d.received === actual));
    });
}

for (const count of [1, 2, 3, 5, 8, 20, 40, 50]) test(`manual ${count} plan schema explicitly requires numbered slots`, async () => {
    const h = harness((name, data, body) => {
        if (name === 'storyboard_plan_v2') {
            assert.deepEqual(data.requiredSceneNumbers, Array.from({ length: count }, (_, i) => i + 1));
            assert.deepEqual(body.response_format.json_schema.schema.properties.scenes.items.properties.sceneNumber.enum, data.requiredSceneNumbers);
            assert.ok(body.max_completion_tokens <= 18000);
            return response(plan(count));
        }
        return response(prompts(data.scenes));
    });
    assert.equal((await h.analyze({ ...config, sceneCount: count })).scenes.length, count);
});

test('HTTP 400 missing sceneNumber preserves valid neighbors and repairs only ambiguous slots', async () => {
    const source = plan(5);
    const broken = structuredClone(source);
    delete broken.scenes[1].sceneNumber; broken.scenes[3].sceneNumber = '4';
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return rejected(broken);
        if (name === 'storyboard_plan_recovery_v2') {
            assert.deepEqual(data.requestedSceneNumbers, [2, 4]);
            assert.deepEqual(data.acceptedScenes.map((s) => s.sceneNumber), [1, 3, 5]);
            assert.equal(data.unassignedDescriptions.length, 2);
            return response({ possible: true, scenes: [source.scenes[1], source.scenes[3]] });
        }
        return response(prompts(data.scenes));
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 5 })).scenes.length, 5);
    assert.ok(h.diagnostics.some((d) => d.reason === 'PROVIDER_SCHEMA' && d.httpStatus === 400));
    assert.ok(!JSON.stringify(h.diagnostics).includes('private-provider-text'));
    assert.equal(h.requests.length, 3);
});

test('zero accepted scenes reports the shape failure and recovers without restoring obsolete fields', async () => {
    const source = plan(5), broken = structuredClone(source);
    broken.scenes.forEach((s) => { s.location = 'legacy'; });
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return response(broken);
        if (name === 'storyboard_plan_recovery_v2') return response({ possible: true, scenes: source.scenes });
        return response(prompts(data.scenes));
    });
    const result = await h.analyze({ ...config, sceneCount: 5 });
    assert.ok(h.diagnostics.some((d) => d.reason === 'OBJECT_SHAPE' && d.actual === 0 && d.received === 5 && d.invalid === 5));
    assert.ok(result.scenes.every((s) => !Object.hasOwn(s, 'location')));
});

test('all missing numbers are re-requested, never assigned by local array order', async () => {
    const source = plan(5), broken = structuredClone(source);
    broken.scenes.forEach((s) => { delete s.sceneNumber; });
    let repairs = 0;
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return response(broken);
        if (name === 'storyboard_plan_recovery_v2') {
            repairs++; assert.deepEqual(data.acceptedScenes, []);
            assert.deepEqual(data.requestedSceneNumbers, [1, 2, 3, 4, 5]);
            return response({ possible: true, scenes: source.scenes });
        }
        return response(prompts(data.scenes));
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 5 })).scenes.length, 5);
    assert.equal(repairs, 1);
});

test('Auto repairs a missing number while retaining its chosen count and valid scenes', async () => {
    const source = plan(3), broken = structuredClone(source); delete broken.scenes[1].sceneNumber;
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return response(broken);
        if (name === 'storyboard_plan_recovery_v2') {
            assert.deepEqual(data.requestedSceneNumbers, [2]);
            return response({ possible: true, scenes: [source.scenes[1]] });
        }
        return response(prompts(data.scenes));
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 'auto' })).scenes.length, 3);
});

test('Auto does not accept a shortened truncated plan as its chosen count', async () => {
    let plans = 0;
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return ++plans === 1 ? response(plan(2), { finish_reason: 'length' }) : response(plan(8));
        return response(prompts(data.scenes));
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 'auto' })).scenes.length, 8);
    assert.equal(plans, 2);
});

test('persistent HTTP 400 schema errors are bounded output errors, never quota or scene-count errors', async () => {
    const h = harness(() => rejected('{invalid'));
    await assert.rejects(h.analyze({ ...config, sceneCount: 50 }), (e) => e.code === 'GROQ_INVALID_OUTPUT' && !/quota|busy/i.test(e.message));
    assert.equal(h.requests.length, 2);
});

test('partial schema-rejected prompts retain valid entries and repair only invalid prompts', async () => {
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return response(plan(5));
        if (data.recovery) { assert.equal(data.scenes[0].sceneNumber, 3); return response(prompts(data.scenes)); }
        const value = prompts(data.scenes); delete value.prompts[2].sceneNumber;
        return rejected(value);
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 5 })).scenes.length, 5);
    assert.equal(h.requests.length, 3);
});

test('complete JSON in length-marked manual response retains validated slots without parsing fragments', async () => {
    const source = plan(5);
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return response({ ...source, scenes: source.scenes.slice(0, 3) }, { finish_reason: 'length' });
        if (name === 'storyboard_plan_recovery_v2') {
            assert.deepEqual(data.requestedSceneNumbers, [4, 5]);
            return response({ possible: true, scenes: source.scenes.slice(3) });
        }
        return response(prompts(data.scenes));
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 5 })).scenes.length, 5);
});

test('legacy saved errors are remapped on reads without mutating the stored job', () => {
    for (const code of ['SCENE_LOCATION', 'PROMPT_LOCATION_MISSING', 'GROQ_REQUEST', 'GROQ_INVALID_OUTPUT', 'GROQ_SCENE_COUNT', 'GROQ_UNAVAILABLE']) {
        const job = { _id: 'test', type: 'script-analysis', status: 'failed', errorCode: code, error: 'busy or quota' };
        const result = publicJob(job);
        assert.doesNotMatch(result.error, /quota|busy/i);
        assert.equal(job.error, 'busy or quota');
    }
    assert.match(publicJob({ _id: 'test', type: 'script-analysis', status: 'failed', errorCode: 'GROQ_RATE_LIMIT' }).error, /HTTP 429/);
});

test('persistent zero-scene output uses a finite batch then singleton budget and an actionable count error', async () => {
    const h = harness((name) => name === 'storyboard_plan_v2' ? response(plan(0)) : response({ possible: true, scenes: [] }));
    await assert.rejects(h.analyze({ ...config, sceneCount: 50 }), (e) => e.code === 'GROQ_SCENE_COUNT' && /Auto Scenes/.test(e.message));
    assert.equal(h.requests.length, 1 + 10 + 50);
    assert.ok(h.requests.every((r) => r.name !== 'storyboard_prompts_v2'));
});

test('a real 429 during recovery remains a rate limit and never starts further semantic retries', async () => {
    const h = harness((name) => name === 'storyboard_plan_v2' ? response(plan(0)) : new Response('', { status: 429, headers: { 'Retry-After': '3600' } }));
    await assert.rejects(h.analyze({ ...config, sceneCount: 50 }), { code: 'GROQ_RATE_LIMIT' });
    assert.equal(h.requests.length, 2);
});

test('non-output HTTP 400 errors are not retried or mislabeled as quota', async () => {
    const h = harness(() => new Response(JSON.stringify({ error: { code: 'invalid_request_error', message: 'unsupported schema configuration private-text' } }), { status: 400 }));
    await assert.rejects(h.analyze(config), (e) => e.code === 'GROQ_REQUEST' && !/quota|private-text/.test(e.message));
    assert.equal(h.requests.length, 1);
});

test('persistent malformed scenes fail as output errors rather than claiming the script cannot support its count', async () => {
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return response(plan(0));
        return response({ possible: true, scenes: data.requestedSceneNumbers.map((n) => ({ sceneNumber: n, description: '' })) });
    });
    await assert.rejects(h.analyze({ ...config, sceneCount: 5 }), (e) => e.code === 'GROQ_INVALID_OUTPUT' && e.diagnostic.reason === 'TEXT_LENGTH');
    assert.equal(h.requests.length, 7);
});

test('partial recovery from HTTP 400 never trusts provider text as instructions or diagnostics', async () => {
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return response(plan(1));
        if (name === 'storyboard_plan_recovery_v2') {
            const s = plan(2).scenes[1];
            return rejected({ possible: true, scenes: [s] });
        }
        return response(prompts(data.scenes));
    });
    assert.equal((await h.analyze(config)).scenes.length, 2);
    assert.ok(!JSON.stringify(h.diagnostics).includes('private-provider-text'));
});
