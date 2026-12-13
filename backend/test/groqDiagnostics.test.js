const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService } = require('../src/services/groqService');
const { safeDiagnostic } = require('../src/services/analysisErrors');
const { createStoryboardAnalyzer, validatePrompts, validatePlan, promptSchemaFor } = require('../src/services/storyboardAnalysis');
const { runSmoke } = require('../scripts/groq-smoke');
const { config, plan, prompts, response } = require('./fixtures/analysis');

const service = (fetchImpl, extra = {}) => createGroqService({
    apiKey: 'mock-key-not-a-secret', fetchImpl, requestAttempts: 1, repairAttempts: 1,
    onDiagnostic: () => {}, ...extra,
});
const promptQuery = { name: 'storyboard_prompts_v2', system: 'Return JSON', data: {}, schema: promptSchemaFor(plan().scenes),
    validate: (value) => validatePrompts(value, plan().scenes, plan(), config) };

for (const [name, change, reason, field] of [
    ['wrong root shape', () => [], 'OBJECT_SHAPE', 'prompts'],
    ['missing prompts', () => ({}), 'OBJECT_SHAPE', 'prompts'],
    ['extra field', (v) => ({ ...v, privateUnexpectedField: 'private text' }), 'OBJECT_SHAPE', 'prompts'],
    ['non-collection prompts', () => ({ prompts: null }), 'ARRAY_TYPE', 'prompts'],
    ['wrong count', () => ({ prompts: [] }), 'ARRAY_COUNT', 'prompts'],
    ['missing prompt field', (v) => { delete v.prompts[0].imagePrompt; return v; }, 'OBJECT_SHAPE', 'prompt'],
    ['string scene number', (v) => { v.prompts[0].sceneNumber = '1'; return v; }, 'PROMPT_SCENE_NUMBER'],
    ['frontend scene ID', (v) => { v.prompts[0].sceneNumber = 'scene-1'; return v; }, 'PROMPT_SCENE_NUMBER'],
    ['unknown scene number', (v) => { v.prompts[0].sceneNumber = 9; return v; }, 'PROMPT_SCENE_NUMBER'],
    ['duplicate scene number', (v) => { v.prompts[1].sceneNumber = 1; return v; }, 'DUPLICATE_PROMPT'],
    ['non-string prompt', (v) => { v.prompts[0].imagePrompt = {}; return v; }, 'TEXT_TYPE', 'imagePrompt'],
    ['short prompt', (v) => { v.prompts[0].imagePrompt = 'too short'; return v; }, 'TEXT_LENGTH', 'imagePrompt'],
    ['long prompt', (v) => { v.prompts[0].imagePrompt = 'x'.repeat(1501); return v; }, 'TEXT_LENGTH', 'imagePrompt'],
]) test(`prompt diagnostic: ${name}`, () => {
    assert.throws(() => promptQuery.validate(change(prompts(plan().scenes))), (error) => {
        assert.equal(error.code, 'GROQ_INVALID_OUTPUT');
        assert.equal(error.diagnostic.reason, reason);
        if (field) assert.equal(error.diagnostic.field, field);
        return true;
    });
});

test('prompt text boundaries remain strict, with no truncation or placeholder prompts', () => {
    for (const length of [80, 1500]) {
        const value = { prompts: plan().scenes.map((s) => ({ sceneNumber: s.sceneNumber,
            imagePrompt: 'Maya Observatory '.padEnd(length, 'x') })) };
        assert.equal(promptQuery.validate(value).size, 2);
    }
    for (const imagePrompt of [' '.repeat(80), 'Maya Observatory '.padEnd(79, 'x'), 'Maya Observatory '.padEnd(1501, 'x')]) {
        const value = prompts(plan().scenes);
        value.prompts[0].imagePrompt = imagePrompt;
        assert.throws(() => promptQuery.validate(value), { code: 'GROQ_INVALID_OUTPUT' });
    }
});

for (const [name, makeResponse, reason] of [
    ['invalid response JSON', () => new Response('{not json'), 'RESPONSE_JSON'],
    ['no choices', () => new Response(JSON.stringify({ choices: [] })), 'CHOICES_SHAPE'],
    ['truncation', () => response({}, { finish_reason: 'length' }), 'COMPLETION_TRUNCATED'],
    ['non-stop completion', () => response({}, { finish_reason: 'private-provider-text' }), 'COMPLETION_NOT_STOPPED'],
    ['missing content', () => response({}, { message: {} }), 'CONTENT_TYPE'],
    ['empty content', () => response({}, { message: { content: '' } }), 'CONTENT_LENGTH'],
    ['malformed content JSON', () => response({}, { message: { content: '{private-provider-text' } }), 'CONTENT_JSON'],
    ['oversized content', () => response({}, { message: { content: 'x'.repeat(250001) } }), 'CONTENT_LENGTH'],
]) test(`HTTP 200 parser diagnostic: ${name}`, async () => {
    const diagnostics = [];
    await assert.rejects(service(async () => makeResponse(), { onDiagnostic: (d) => diagnostics.push(d) }).structured(promptQuery),
        (error) => error.code === 'GROQ_INVALID_OUTPUT' && error.diagnostic.reason === reason);
    assert.deepEqual(diagnostics.map((d) => [d.stage, d.reason, d.attempt]), [['prompts', reason, 1]]);
    assert.ok(!JSON.stringify(diagnostics).includes('private-provider-text'));
});

test('diagnostics only permit fixed labels and bounded structural numbers', () => {
    const privateText = 'sensitive script prompt or credential';
    assert.deepEqual(safeDiagnostic({ reason: privateText, stage: privateText, field: privateText,
        actual: privateText, min: -1, max: Infinity, index: 1000001, attempt: 1, prompt: privateText }),
    { reason: 'VALIDATION_FAILED', attempt: 1 });
});

test('specific failure guides one repair without including rejected output or redoing planning', async () => {
    let calls = 0;
    const requests = [];
    const diagnostics = [];
    const groq = service(async (_url, options) => {
        const body = JSON.parse(options.body);
        requests.push(body);
        calls++;
        if (calls === 1) return response(plan());
        if (calls === 2) {
            const value = prompts(plan().scenes);
            value.prompts[0].imagePrompt = 'private-invalid-prompt';
            return response(value);
        }
        return response(prompts(JSON.parse(body.messages[1].content).scenes));
    }, { repairAttempts: 2, onDiagnostic: (d) => diagnostics.push(d) });
    const result = await createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq })(config);
    assert.equal(calls, 3);
    assert.equal(result.scenes.length, 2);
    const repair = requests[2].messages.at(-1).content;
    assert.match(repair, /TEXT_LENGTH/);
    assert.match(repair, /imagePrompt/);
    for (const text of ['private-invalid-prompt', config.script, 'mock-key-not-a-secret']) {
        assert.ok(!JSON.stringify(diagnostics).includes(text));
        assert.ok(!repair.includes(text));
    }
    assert.equal(diagnostics[0].stage, 'prompts');
});

test('batch-specific schema constrains scene numbers; reversed prompt order maps to correct scenes', async () => {
    const sourcePlan = plan(6);
    sourcePlan.scenes.forEach((scene) => { scene.description = `Maya studies star chart number ${scene.sceneNumber} at the Observatory.`; });
    const groq = service(async (_url, options) => {
        const body = JSON.parse(options.body);
        const data = JSON.parse(body.messages[1].content);
        if (body.response_format.json_schema.name === 'storyboard_plan_v2') return response(sourcePlan);
        const numbers = data.scenes.map((s) => s.sceneNumber);
        assert.deepEqual(body.response_format.json_schema.schema.properties.prompts.required, numbers.map((n) => `scene_${n}`));
        assert.equal(body.response_format.json_schema.schema.properties.prompts.additionalProperties, false);
        assert.deepEqual(data.requirements, { promptCount: numbers.length, sceneNumbers: numbers, minPromptCharacters: 80, maxPromptCharacters: 1500 });
        const value = prompts(data.scenes);
        value.prompts.reverse();
        return response(value);
    });
    const result = await createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq })({ ...config, sceneCount: 6 });
    assert.deepEqual(result.scenes.map((s) => s.id), Array.from({ length: 6 }, (_, i) => `scene-${i + 1}`));
    result.scenes.forEach((scene) => assert.ok(scene.prompt.includes(scene.description)));
});

test('closed plan shape rejects extra fields instead of silently dropping them', () => {
    assert.throws(() => validatePlan({ ...plan(), extra: true }, config),
        (error) => error.diagnostic.reason === 'OBJECT_SHAPE');
});

test('controlled smoke reports exact prompt failure with two mocked requests and no retries', async () => {
    let calls = 0;
    const result = await runSmoke({ apiKey: 'mock-key-not-a-secret', onDiagnostic: () => {},
        fetchImpl: async () => response(++calls === 1 ? plan() : { prompts: [] }) });
    assert.equal(calls, 2);
    assert.deepEqual(result, { success: false, code: 'GROQ_INVALID_OUTPUT',
        diagnostic: { reason: 'ARRAY_COUNT', stage: 'prompts', field: 'prompts', expected: 2, actual: 0, attempt: 1 },
        sceneAnalysisValid: true, imagePromptsValid: false, requests: 2, statusCodes: [200, 200], databaseUsed: false });
});

test('controlled smoke success and plan failure stay within the two-request budget', async () => {
    let calls = 0;
    const success = await runSmoke({ apiKey: 'mock-key-not-a-secret', onDiagnostic: () => {},
        fetchImpl: async () => response(++calls === 1 ? plan() : prompts(plan().scenes)) });
    assert.equal(success.success, true); assert.equal(success.requests, 2); assert.equal(success.promptsValid, true);
    calls = 0;
    const failure = await runSmoke({ apiKey: 'mock-key-not-a-secret', onDiagnostic: () => {},
        fetchImpl: async () => { calls++; return response(plan(1)); } });
    assert.equal(calls, 1); assert.equal(failure.requests, 1);
    assert.equal(failure.sceneAnalysisValid, false); assert.equal(failure.diagnostic.stage, 'plan');
});

test('diagnostic sink failure cannot cause additional provider requests', async () => {
    let calls = 0;
    await assert.rejects(service(async () => { calls++; return response({ prompts: [] }); },
        { onDiagnostic: () => { throw new Error('sink unavailable'); } }).structured(promptQuery),
    { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(calls, 1);
});
