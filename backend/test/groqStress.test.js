const { createLegacyAnalyzer, createLegacyImagePromptBuilder } = require('./fixtures/legacyContinuity');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService } = require('../src/services/groqService');
const { promptSchemaFor, validatePrompts } = require('../src/services/storyboardAnalysis');
const { createContinuityService } = require('../src/services/visualContinuity');
const { createAgnesService } = require('../src/services/agnesService');
const { createAnalysisWorker } = require('../src/workers/analysisWorker');
const { createImageWorker } = require('../src/workers/imageWorker');
const { analysisFailure } = require('../src/services/analysisErrors');
const { config, plan, prompts, response } = require('./fixtures/analysis');
const { png } = require('./fixtures/image');

function harness(handler, options = {}) {
    const requests = [], diagnostics = [];
    const groq = createGroqService({ apiKey: 'mock-only', requestAttempts: 1, onDiagnostic: (d) => diagnostics.push(d),
        fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
            requests.push({ body, data });
            return handler(body.response_format.json_schema.name, data, body, requests.length);
        }, ...options });
    return { groq, requests, diagnostics };
}
const keyed = (scenes) => ({ prompts: Object.fromEntries(prompts(scenes).prompts.map((p) => [`scene_${p.sceneNumber}`, { imagePrompt: p.imagePrompt }])) });
const rejected = (value) => Response.json({ error: { code: 'json_validate_failed',
    message: 'Generated JSON did not match schema: missing required sceneNumber. private-provider-content',
    failed_generation: JSON.stringify(value) } }, { status: 400 });

test('batch and singleton provider schemas require exact keyed slots, without redundant sceneNumber fields', () => {
    for (const ids of [[1, 2, 3, 4, 5], [37]]) {
        const scenes = ids.map((sceneNumber) => ({ sceneNumber, description: 'Maya crosses the Observatory.' }));
        const schema = promptSchemaFor(scenes);
        assert.equal(schema.properties.prompts.type, 'object');
        assert.deepEqual(schema.properties.prompts.required, ids.map((id) => `scene_${id}`));
        assert.equal(schema.properties.prompts.additionalProperties, false);
        for (const slot of Object.values(schema.properties.prompts.properties)) {
            assert.deepEqual(slot.required, ['imagePrompt']); assert.equal(slot.additionalProperties, false);
        }
        assert.deepEqual([...validatePrompts(keyed(scenes), scenes, plan(), config).keys()], ids);
    }
});

for (const count of [20, 50]) test(`${count}-scene draft recovery retains valid prompts through repeated schema/count/1672-character failures`, async () => {
    const source = plan(count), repairs = new Map();
    const h = harness((name, data, body) => {
        if (name === 'storyboard_plan_v2') return response(source);
        const ids = data.scenes.map((s) => s.sceneNumber);
        assert.deepEqual(body.response_format.json_schema.schema.properties.prompts.required, ids.map((n) => `scene_${n}`));
        if (!data.recovery) {
            const single = prompts([data.scenes[0]]);
            return ids[0] % 10 === 1 ? rejected(single) : response(single);
        }
        assert.equal(ids.length, 1);
        assert.match(body.messages[0].content, /not a default of five/);
        const n = ids[0]; repairs.set(n, (repairs.get(n) || 0) + 1);
        if (n % 5 === 2 && repairs.get(n) === 1) return response({ prompts: [{ sceneNumber: n, imagePrompt: 'x'.repeat(1672) }] });
        // The observed singleton-returning-five failure, including attempts to
        // overwrite the already valid first prompt from its batch.
        const start = Math.floor((n - 1) / 5) * 5;
        const batch = prompts(source.scenes.slice(start, start + 5));
        batch.prompts[0].imagePrompt = 'UNREQUESTED OVERWRITE '.repeat(8);
        return response(batch);
    });
    const result = await createLegacyAnalyzer({ groq: h.groq, draftPrompts: true, enrichContinuity: async (r) => r })({ ...config, sceneCount: count });
    assert.equal(result.scenes.length, count);
    assert.deepEqual(result.scenes.map((s) => s.number), Array.from({ length: count }, (_, i) => i + 1));
    assert.ok(result.scenes.every((s) => !s.prompt.includes('UNREQUESTED OVERWRITE')));
    assert.ok([...repairs.values()].every((n) => n <= 2));
    assert.equal(h.requests.length, 1 + Math.ceil(count / 5) * 6);
    assert.ok(h.diagnostics.filter((d) => d.reason === 'PROVIDER_SCHEMA' && d.httpStatus === 400).length >= 2);
    assert.ok(h.diagnostics.some((d) => d.reason === 'ARRAY_COUNT' && d.expected === 5 && d.actual === 1));
    assert.ok(h.diagnostics.some((d) => d.reason === 'ARRAY_COUNT' && d.expected === 1 && d.actual === 5));
    assert.ok(h.diagnostics.some((d) => d.reason === 'TEXT_LENGTH' && d.actual === 1672 && d.max === 1500));
    assert.ok(!JSON.stringify(h.diagnostics).includes('private-provider-content'));
});

const wardrobe = 'Maya, 24 years old, with freckled cheeks, a long braid, black hair, wearing a red hoodie, dark blue jeans and white sneakers, and a silver pendant.';
const place = 'The house is wooden, with a red door and a broken left window beside a large oak tree.';
const vehicle = 'The car is a yellow hatchback with a dented left fender.';
function entity(id, kind, name, evidence, facts) {
    return { id, kind, name, isHuman: kind === 'character', evidence,
        attributes: Object.entries(facts).map(([key, value]) => ({ key, value, evidence })) };
}
const cast = [
    entity('maya', 'character', 'Maya', wardrobe, { age: '24 years old', face: 'freckled cheeks', hairStyle: 'long braid', hairColor: 'black hair',
        clothing: 'red hoodie, dark blue jeans and white sneakers', accessories: 'silver pendant' }),
    entity('house', 'location', 'house', place, { material: 'wooden', color: 'red door', landmarks: 'broken left window beside a large oak tree' }),
    entity('car', 'object', 'car', vehicle, { body: 'yellow hatchback', landmarks: 'dented left fender' }),
];
function mappedEntity(e, schema) {
    return { ...e, attributes: Object.fromEntries(Object.keys(schema.properties.entities.items.properties.attributes.properties).map((key) => {
        const fact = e.attributes.find((a) => a.key === key);
        return [key, fact ? { value: fact.value, evidence: fact.evidence } : null];
    })) };
}
const action = 'She walks past the existing setting and vehicle, framed in a wide shot with a calm expression and a clear composition.';
function compilerHarness(count, { duplicate = false, rateAtFrameBatch = 0 } = {}) {
    const events = Array.from({ length: count }, (_, i) => `Event ${i + 1}: Maya walks beside the house and car.`);
    const script = [wardrobe, place, vehicle, ...events].join(' ');
    let profiles = 0, frames = 0;
    const h = harness((name, data, body) => {
        if (name === 'storyboard_plan_v2') {
            const value = plan(count); value.scenes.forEach((s, i) => { s.description = events[i]; }); return response(value);
        }
        assert.notEqual(name, 'storyboard_prompts_v2', 'normal production analysis must not generate discarded drafts');
        if (name === 'storyboard_continuity_profiles_v1') {
            const schema = body.response_format.json_schema.schema;
            assert.equal(schema.properties.entities.items.properties.attributes.type, 'object');
            if (duplicate && ++profiles === 1) {
                const broken = structuredClone(cast);
                broken[0].attributes[4].value = 'red hoodie';
                broken[0].attributes.push({ key: 'clothing', value: 'dark blue jeans and white sneakers', evidence: wardrobe });
                return response({ artDirection: 'Restrained film grain', entities: broken });
            }
            const selected = data.repair ? [cast[0]] : cast;
            if (data.repair) assert.equal(data.repair.duplicateGroups[0].groups[0].candidates.length, 2);
            return response({ artDirection: 'Restrained film grain', entities: selected.map((e) => mappedEntity(e, schema)) });
        }
        assert.equal(name, 'storyboard_continuity_frames_v1');
        assert.ok(data.previousFrames.every((f) => !Object.hasOwn(f, 'direction') && !Object.hasOwn(f, 'promptHash')));
        if (++frames === rateAtFrameBatch) return Response.json({ error: { message: 'Rate limit reached on tokens per minute (TPM).' } }, { status: 429 });
        return response({ frames: data.scenes.map((s) => ({ sceneNumber: s.sceneNumber, evidence: events[s.sceneNumber - 1],
            entityIds: ['maya', 'house', 'car'], overrides: [], direction: action })) });
    });
    return { ...h, script };
}

for (const count of [20, 50]) test(`${count} legacy compiler scenes compile directly with bounded calls and full continuity in every Agnes request`, async () => {
    const h = compilerHarness(count);
    const progress = [];
    const result = await createLegacyAnalyzer({ groq: h.groq })({ ...config, script: h.script, sceneCount: count }, { onProgress: async (p) => progress.push(p) });
    assert.equal(h.requests.length, 2 + Math.ceil(count / 5));
    assert.ok(progress.every((p, i) => !i || p >= progress[i - 1]));
    const builder = createLegacyImagePromptBuilder({ groqFactory: () => { throw new Error('Unedited compiled prompts must not request Groq again'); } });
    let images = 0;
    const agnes = createAgnesService({ apiKey: 'mock-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        images++;
        const body = JSON.parse(options.body);
        for (const fact of cast.flatMap((e) => e.attributes)) assert.ok(body.prompt.includes(fact.value));
        assert.equal(body.ratio, '16:9'); assert.ok(body.prompt.length <= 25000);
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    for (const scene of result.scenes) {
        assert.equal(scene.promptDirty, false); assert.ok(scene.prompt.length <= 2000);
        const prepared = await builder(scene, config, result.consistency);
        await agnes.generate(prepared.providerPrompt, config.aspectRatio);
    }
    assert.equal(images, count);
    assert.equal(h.groq.usage().requests, h.requests.length);
    assert.equal(h.groq.usage().completionTokenBudget, (2200 + count * 300) + 10000 + Math.ceil(count / 5) * 6200);
});

test('reported duplicate clothing at attributeIndex 6 is repaired without losing outfit or other identities', async () => {
    const h = compilerHarness(5, { duplicate: true });
    const result = await createLegacyAnalyzer({ groq: h.groq })({ ...config, script: h.script, sceneCount: 5 });
    assert.ok(h.diagnostics.some((d) => d.stage === 'continuity_profiles' && d.property === 'key'
        && d.rule === 'duplicate' && d.entityIndex === 0 && d.attributeIndex === 6));
    const attrs = result.consistency.visual.entities[0].attributes;
    assert.equal(new Set(attrs.map((a) => a.key)).size, attrs.length);
    assert.equal(attrs.find((a) => a.key === 'clothing').value, 'red hoodie, dark blue jeans and white sneakers');
    assert.ok(result.scenes.every((s) => ['red hoodie', 'dark blue jeans', 'white sneakers', 'red door', 'yellow hatchback'].every((v) => s.prompt.includes(v))));
});

test('identical duplicate facts collapse without a request; unresolved conflicting keys cannot become null', async () => {
    let call = 0;
    const h = harness(() => {
        call++; const e = structuredClone(cast[0]); e.attributes.push(e.attributes[4]);
        return response({ artDirection: '', entities: [e] });
    });
    const result = await createContinuityService({ groq: h.groq }).extract(wardrobe, config);
    assert.equal(call, 1); assert.equal(result.entities[0].attributes.length, 6);
    const conflict = harness((_name, data, body) => {
        const e = structuredClone(cast[0]); e.attributes[4].value = 'red hoodie';
        e.attributes.push({ key: 'clothing', value: 'dark blue jeans and white sneakers', evidence: wardrobe });
        if (!data.repair) return response({ artDirection: '', entities: [e] });
        const mapped = mappedEntity(cast[0], body.response_format.json_schema.schema); mapped.attributes.clothing = null;
        return response({ artDirection: '', entities: [mapped] });
    });
    await assert.rejects(createContinuityService({ groq: conflict.groq }).extract(wardrobe, config), { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(conflict.requests.length, 2);
});

for (const [message, code] of [
    ['Requests per minute (RPM) exceeded', 'GROQ_RATE_RPM'], ['Tokens per minute (TPM) exceeded', 'GROQ_RATE_TPM'],
    ['Requests per day (RPD) exceeded', 'GROQ_RATE_DAILY'], ['Tokens per day (TPD) exceeded', 'GROQ_RATE_DAILY'],
    ['Rate limit reached', 'GROQ_RATE_LIMIT'],
]) test(`429 distinguishes ${code} without leaking provider text or guessing a retry window`, async () => {
    const h = harness(() => Response.json({ error: { message: `${message}. private-provider-text` } }, { status: 429 }), { requestAttempts: 3 });
    await assert.rejects(h.groq.structured({ name: 'test', schema: {}, system: 'JSON', data: {}, validate: (v) => v }), (e) => {
        assert.equal(e.code, code); assert.ok(!e.message.includes('private-provider-text')); return true;
    });
    assert.equal(h.requests.length, 1); assert.match(analysisFailure(code).error, /HTTP 429/);
});

test('Retry-After is respected once, long waits stop, and documented reset headers classify TPM versus RPD', async () => {
    const query = { name: 'test', schema: {}, system: 'JSON', data: {}, validate: (v) => v };
    const waits = [];
    const h = harness(() => Response.json({ error: { message: 'Tokens per minute (TPM)' } }, { status: 429, headers: { 'retry-after': '2.5' } }),
        { requestAttempts: 3, sleep: async (ms) => waits.push(ms) });
    await assert.rejects(h.groq.structured(query), { code: 'GROQ_RATE_TPM' });
    assert.equal(h.requests.length, 2); assert.deepEqual(waits, [2500]);
    for (const [headers, expected, wait] of [
        [{ 'retry-after': '120' }, 'GROQ_RATE_LIMIT', 120000],
        [{ 'x-ratelimit-remaining-requests': '0', 'x-ratelimit-reset-requests': '2m59.56s' }, 'GROQ_RATE_DAILY', 179560],
        [{ 'x-ratelimit-remaining-tokens': '0', 'x-ratelimit-reset-tokens': '2m' }, 'GROQ_RATE_TPM', 120000],
    ]) {
        const limited = harness(() => new Response('', { status: 429, headers }), { requestAttempts: 3 });
        await assert.rejects(limited.groq.structured(query), (e) => e.code === expected && e.retryAfterMs === wait);
        assert.equal(limited.requests.length, 1);
    }
});

test('a mid-analysis TPM limit stops a 50-scene worker without generating images or submitting partial completion', async () => {
    const h = compilerHarness(50, { rateAtFrameBatch: 2 });
    const updates = [];
    const worker = createAnalysisWorker({ analyze: createLegacyAnalyzer({ groq: h.groq }), client: {
        claim: async () => ({ job: { id: 'test', type: 'script-analysis', claimToken: 'test-claim' }, payload: { config: { ...config, script: h.script, sceneCount: 50 } } }),
        update: async (_job, action, body) => updates.push({ action, body }),
    } });
    assert.equal(await worker.runOnce(), 'failed');
    assert.equal(h.requests.length, 4);
    assert.equal(updates.some((u) => u.action === 'complete'), false);
    assert.deepEqual(updates.at(-1), { action: 'fail', body: { code: 'GROQ_RATE_TPM' } });
});

test('token usage instrumentation records numeric counts only', async () => {
    const h = harness(() => Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"ok":true}' } }],
        usage: { prompt_tokens: 123, completion_tokens: 45, private: 'not exposed' } }));
    await h.groq.structured({ name: 'test', system: 'JSON', data: {}, schema: {}, maxTokens: 100, validate: (v) => v });
    assert.deepEqual(h.groq.usage(), { requests: 1, promptTokens: 123, completionTokens: 45, inputCharacters: 6, completionTokenBudget: 100, outputRepairs: 0 });
});

test('Groq rate limiting during image-prompt repair stops before further scenes or image charges', async () => {
    const h = harness(() => Response.json({ error: { message: 'Rate limit reached on tokens per minute (TPM).' } }, { status: 429 }));
    const scenes = [1, 2].map((number) => ({ id: `scene-${number}`, number, revision: 0,
        description: 'Maya walks across the Observatory.', prompt: '', promptDirty: true, image: 'https://example.test/old.png', imageStale: true }));
    const updates = [];
    const worker = createImageWorker({
        client: { claim: async () => ({ job: { id: 'test', type: 'image-generation', claimToken: 'test' }, payload: { scenes, config, imageWork: [] } }),
            update: async (_job, action, body) => updates.push({ action, body }) },
        buildPrompt: createLegacyImagePromptBuilder({ groqFactory: () => h.groq }),
        agnes: { generate: async () => { throw new Error('No image requests allowed'); } },
        cloudinary: { upload: async () => { throw new Error('No upload allowed'); } },
    });
    assert.equal(await worker.runOnce(), 'failed');
    assert.equal(h.requests.length, 1);
    assert.ok(scenes.every((s) => s.image === 'https://example.test/old.png'));
    assert.deepEqual(updates.at(-1), { action: 'fail', body: { code: 'IMAGE_PROMPT_RATE_LIMIT' } });
});

test('actual request-schema HTTP 400 is terminal and does not trigger semantic retries', async () => {
    const h = harness(() => Response.json({ error: { code: 'invalid_request_error', message: 'Unsupported schema keyword. private-provider-content' } }, { status: 400 }), { requestAttempts: 3 });
    await assert.rejects(h.groq.structured({ name: 'storyboard_prompts_v2', schema: promptSchemaFor(plan().scenes),
        system: 'JSON', data: {}, validate: (v) => v }), { code: 'GROQ_REQUEST' });
    assert.equal(h.requests.length, 1); assert.equal(h.groq.usage().outputRepairs, 0);
});

test('explicit account quota differs from temporary windows even when Retry-After is short', async () => {
    const h = harness(() => Response.json({ error: { code: 'insufficient_quota', message: 'private-provider-content' } },
        { status: 429, headers: { 'retry-after': '2' } }), { requestAttempts: 3, sleep: async () => { throw new Error('Must not retry account quota'); } });
    await assert.rejects(h.groq.structured({ name: 'test', schema: {}, system: 'JSON', data: {}, validate: (v) => v }), { code: 'GROQ_USAGE_LIMIT' });
    assert.equal(h.requests.length, 1);
});
