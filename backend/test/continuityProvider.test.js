const { createLegacyAnalyzer, createLegacyImagePromptBuilder } = require('./fixtures/legacyContinuity');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService } = require('../src/services/groqService');
const { createContinuityService } = require('../src/services/visualContinuity');
const { createAgnesService } = require('../src/services/agnesService');
const { safeDiagnostic } = require('../src/services/analysisErrors');
const { runProfileSmoke } = require('../scripts/groq-profile-smoke');
const { config, plan, response } = require('./fixtures/analysis');
const { png } = require('./fixtures/image');

const identity = 'Maya has black braided hair and wears a red hoodie, blue jeans and white sneakers.';
const location = 'The wooden house has a red door, a broken left window and a large oak tree.';
const vehicle = 'The yellow hatchback has a dented left fender.';
const events = Array.from({ length: 7 }, (_, i) => `Event ${i + 1}: she walks beside the house and the hatchback.`);
const script = [identity, location, vehicle, ...events].join(' ');
const entities = [
    { id: 'maya', kind: 'character', isHuman: true, name: 'Maya', evidence: identity,
        attributes: [{ key: 'hairStyle', value: 'black braided hair', evidence: identity },
            { key: 'clothing', value: 'red hoodie, blue jeans and white sneakers', evidence: identity }] },
    { id: 'house', kind: 'location', isHuman: false, name: 'house', evidence: location,
        attributes: [{ key: 'architecture', value: 'wooden house', evidence: location },
            { key: 'landmarks', value: 'red door, a broken left window and a large oak tree', evidence: location }] },
    { id: 'car', kind: 'object', isHuman: false, name: 'hatchback', evidence: vehicle,
        attributes: [{ key: 'body', value: 'yellow hatchback', evidence: vehicle },
            { key: 'landmarks', value: 'dented left fender', evidence: vehicle }] },
];
function profile(schema, selected = entities) {
    const keys = schema.properties.entities.items.properties.attributes.required;
    return { artDirection: 'Restrained cinematic palette', entities: selected.map((entity) => ({ ...entity,
        attributes: Object.fromEntries(keys.map((key) => {
            const fact = entity.attributes.find((a) => a.key === key);
            return [key, fact ? { value: fact.value, evidence: fact.evidence } : { value: '', evidence: '' }];
        })) })) };
}
const rejected = (value, message = 'Generated JSON did not match expected schema: missing property: isHuman.', code = 'json_validate_failed') =>
    Response.json({ error: { code, message, ...(value === undefined ? {} : { failed_generation: JSON.stringify(value) }) } }, { status: 400 });
function harness(handler) {
    const requests = [], diagnostics = [];
    const groq = createGroqService({ apiKey: 'offline-only', onDiagnostic: (d) => diagnostics.push(d),
        fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body);
            const data = JSON.parse(body.messages[1].content);
            requests.push(body);
            return handler(body.response_format.json_schema, data, body, requests.length);
        } });
    return { groq, requests, diagnostics, extract: () => createContinuityService({ groq }).extract(script, config) };
}

// Audit the actual outgoing schema, including every anyOf branch; not just a fixture.
function auditSchema(schema) {
    if (schema.type === 'object') {
        assert.equal(schema.additionalProperties, false);
        assert.deepEqual(schema.required, Object.keys(schema.properties));
        Object.values(schema.properties).forEach(auditSchema);
    } else if (schema.type === 'array') auditSchema(schema.items);
    else if (schema.anyOf) schema.anyOf.forEach(auditSchema);
    else assert.ok(['string', 'integer', 'boolean', 'null'].includes(schema.type));
    for (const key of Object.keys(schema)) assert.ok(['type', 'properties', 'required', 'additionalProperties', 'items', 'anyOf', 'enum', 'description'].includes(key));
}

test('seven-scene request uses documented strict model/schema requirements without removing attributes', async () => {
    const h = harness((format, _data, body) => {
        assert.equal(body.model, 'openai/gpt-oss-20b');
        assert.equal(body.response_format.type, 'json_schema');
        assert.equal(format.strict, true); assert.equal(body.stream, false);
        auditSchema(format.schema);
        assert.ok(!JSON.stringify(format.schema).includes('anyOf'));
        const keys = format.schema.properties.entities.items.properties.attributes.required;
        for (const key of ['face', 'hairStyle', 'clothing', 'architecture', 'landmarks', 'body']) assert.ok(keys.includes(key));
        return response(profile(format.schema));
    });
    assert.deepEqual((await h.extract()).entities, entities);
    assert.equal(h.requests.length, 1);
});

test('both observed profile HTTP 400 attempts retain safe code/property/keyword, never provider text', async () => {
    const h = harness(() => rejected(undefined, 'Generated JSON did not match expected schema: missing property: clothing. PRIVATE_SCRIPT', 'json_schema_validation_failed'));
    await assert.rejects(h.extract(), { code: 'GROQ_INVALID_OUTPUT' });
    assert.deepEqual(h.diagnostics.map((d) => [d.reason, d.stage, d.attempt, d.httpStatus, d.providerCode, d.property, d.keyword]), [
        ['PROVIDER_SCHEMA', 'continuity_profiles', 1, 400, 'json_schema_validation_failed', 'clothing', 'required'],
        ['PROVIDER_SCHEMA', 'continuity_profiles', 2, 400, 'json_schema_validation_failed', 'clothing', 'required'],
    ]);
    assert.ok(!JSON.stringify(h.diagnostics).includes('PRIVATE_SCRIPT'));
    assert.ok(!JSON.stringify(h.requests).includes('PRIVATE_SCRIPT'));
});

test('generic HTTP 400 details remain unknown instead of inventing an incompatible keyword', async () => {
    const h = harness(() => rejected(undefined, 'Generated JSON did not match expected schema.'));
    await assert.rejects(h.extract(), { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(h.requests.length, 2);
    for (const d of h.diagnostics) {
        assert.equal(d.providerCode, 'json_validate_failed');
        assert.equal(d.property, undefined); assert.equal(d.keyword, undefined);
    }
});

for (const code of ['invalid_json_schema', 'json_validate_failed']) test(`deterministic request schema rejection stops after one call (${code})`, async () => {
    const h = harness(() => rejected(undefined, 'Invalid schema for response_format: additionalProperties must be false. PRIVATE_SCRIPT', code));
    await assert.rejects(h.extract(), { code: 'GROQ_REQUEST' });
    assert.equal(h.requests.length, 1);
    assert.equal(h.groq.usage().outputRepairs, 0);
    assert.equal(h.diagnostics[0].reason, 'PROVIDER_REQUEST_SCHEMA');
    assert.equal(h.diagnostics[0].keyword, 'additionalProperties');
    assert.ok(!JSON.stringify(h.diagnostics).includes('PRIVATE_SCRIPT'));
});

test('seven-scene analysis recovers only rejected identity and sends all canonical facts to Agnes', async () => {
    let profileCalls = 0;
    const h = harness((format, data) => {
        if (format.name === 'storyboard_plan_v2') {
            const value = plan(7); value.scenes.forEach((s, i) => { s.description = events[i]; });
            return response(value);
        }
        if (format.name === 'storyboard_continuity_profiles_v1') {
            if (++profileCalls === 1) {
                const value = profile(format.schema); delete value.entities[0].isHuman;
                return rejected(value);
            }
            assert.deepEqual(data.repair.requestedSlots, [{ index: 0, requiredId: 'maya' }]);
            assert.deepEqual(data.repair.acceptedEntities, entities.slice(1));
            return response(profile(format.schema, [entities[0]]));
        }
        assert.equal(format.name, 'storyboard_continuity_frames_v1');
        return response({ frames: data.scenes.map((s) => ({ sceneNumber: s.sceneNumber,
            evidence: events[s.sceneNumber - 1], entityIds: ['maya', 'house', 'car'], overrides: [],
            direction: 'She walks beside the established house and vehicle, viewed in a wide shot with a calm expression.' })) });
    });
    const result = await createLegacyAnalyzer({ groq: h.groq })({ ...config, script, sceneCount: 7 });
    assert.equal(h.requests.length, 5); assert.equal(profileCalls, 2);
    assert.deepEqual(result.consistency.visual.entities, entities);
    assert.deepEqual(result.scenes.map((s) => s.number), [1, 2, 3, 4, 5, 6, 7]);
    const builder = createLegacyImagePromptBuilder({ groqFactory: () => { throw new Error('No additional Groq call'); } });
    let images = 0;
    const agnes = createAgnesService({ apiKey: 'offline-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body); images++;
        for (const fact of entities.flatMap((e) => e.attributes)) assert.ok(body.prompt.includes(fact.value));
        assert.equal(body.ratio, '16:9');
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    for (const scene of result.scenes) await agnes.generate((await builder(scene, config, result.consistency)).providerPrompt, config.aspectRatio);
    assert.equal(images, 7);
});

test('missing required key repairs the slot without erasing validated clothing or accepting an empty profile set', async () => {
    for (const emptyRepair of [false, true]) {
        const h = harness((format, data, _body, call) => {
            if (call === 1) {
                const value = profile(format.schema); delete value.entities[0].attributes.age;
                return rejected(value, 'Generated JSON did not match expected schema.');
            }
            assert.deepEqual(data.repair.requestedSlots, [{ index: 0, requiredId: 'maya' }]);
            assert.deepEqual(data.repair.partialEntities[0].entity.attributes, entities[0].attributes);
            const value = profile(format.schema, emptyRepair ? [] : [entities[0]]);
            if (!emptyRepair) value.entities[0].attributes.clothing = null;
            return response(value);
        });
        if (emptyRepair) await assert.rejects(h.extract(), { code: 'GROQ_INVALID_OUTPUT' });
        else assert.deepEqual((await h.extract()).entities, entities);
        assert.equal(h.diagnostics[0].property, 'age');
        assert.equal(h.requests.length, 2);
    }
});

test('unknown provider codes and arbitrary property names are excluded from diagnostics', async () => {
    const h = harness(() => rejected(undefined, "Generated JSON did not match expected schema: 'PRIVATE_SCRIPT' is a required property.", 'PRIVATE_KEY'));
    await assert.rejects(h.extract(), { code: 'GROQ_INVALID_OUTPUT' });
    assert.ok(!JSON.stringify(h.diagnostics).includes('PRIVATE'));
    assert.deepEqual(safeDiagnostic({ reason: 'PROVIDER_SCHEMA', providerCode: 'PRIVATE', keyword: 'PRIVATE' }), { reason: 'PROVIDER_SCHEMA' });
});

test('diagnostic smoke is limited to one profile call with no retries or database use', async () => {
    let calls = 0;
    const result = await runProfileSmoke({ apiKey: 'offline-only', fetchImpl: async (_url, options) => {
        calls++; const body = JSON.parse(options.body);
        assert.equal(body.response_format.json_schema.name, 'storyboard_continuity_profiles_v1');
        return rejected(undefined, 'Generated JSON did not match expected schema: missing property: clothing. PRIVATE_SCRIPT');
    } });
    assert.equal(calls, 1); assert.equal(result.requests, 1); assert.equal(result.databaseUsed, false);
    assert.equal(result.diagnostics[0].property, 'clothing');
    assert.ok(!JSON.stringify(result).includes('PRIVATE_SCRIPT'));
});

test('reported fifth populated attribute non-string value fails both attempts without losing valid facts', async () => {
    const evidence = 'Maya is 24, with freckles, a long braid, black hair and a red hoodie.';
    const initial = { ...entities[0], evidence, attributes: [
        { key: 'age', value: '24', evidence }, { key: 'face', value: 'freckles', evidence },
        { key: 'hairStyle', value: 'long braid', evidence }, { key: 'hairColor', value: 'black hair', evidence },
        { key: 'clothing', value: null, evidence },
    ] };
    const h = harness((_format, data, _body, call) => {
        if (call === 2) {
            assert.equal(data.repair.partialEntities[0].entity.attributes.length, 4);
            assert.deepEqual(data.repair.requestedSlots, [{ index: 0, requiredId: 'maya' }]);
        }
        return rejected({ artDirection: '', entities: [initial] }, 'Generated JSON did not match expected schema: anyOf failed.');
    });
    await assert.rejects(createContinuityService({ groq: h.groq }).extract(evidence, config), { code: 'GROQ_INVALID_OUTPUT' });
    assert.deepEqual(h.diagnostics.map((d) => [d.property, d.rule, d.entityIndex, d.attributeIndex, d.attempt, d.keyword]), [
        ['value', 'type', 0, 4, 1, 'anyOf'], ['value', 'type', 0, 4, 2, 'anyOf'],
    ]);
});

test('source-reference attribute schema repairs legacy anyOf rejection and keeps wardrobe and architecture', async () => {
    const h = harness((format, data, _body, call) => {
        const attrs = format.schema.properties.entities.items.properties.attributes;
        for (const field of Object.values(attrs.properties)) {
            assert.equal(field.type, 'object'); assert.deepEqual(field.required, ['valueRef', 'evidenceRef']);
            assert.equal(field.properties.valueRef.type, 'object'); assert.equal(field.properties.evidenceRef.type, 'object');
        }
        if (call === 1) {
            const value = profile(format.schema); value.entities[0].attributes.hairStyle.value = null;
            return rejected(value, 'Generated JSON did not match expected schema: anyOf failed.');
        }
        assert.equal(data.repair.partialEntities[0].entity.attributes[0].value, 'red hoodie, blue jeans and white sneakers');
        return response(profile(format.schema, [entities[0]]));
    });
    assert.deepEqual((await h.extract()).entities, entities);
    assert.equal(h.requests.length, 2);
});

test('only two empty strings mean unspecified; non-string and half-empty facts remain invalid', async () => {
    for (const fact of [{ value: null, evidence: identity }, { value: 24, evidence: identity },
        { value: ['red hoodie'], evidence: identity }, { value: {}, evidence: identity },
        { value: '', evidence: identity }, { value: 'red hoodie', evidence: '' }]) {
        const h = harness((format) => {
            const value = profile(format.schema); value.entities[0].attributes.clothing = fact;
            return response(value);
        });
        await assert.rejects(h.extract(), { code: 'GROQ_INVALID_OUTPUT' });
        assert.equal(h.requests.length, 2);
    }
});

test('reported profile evidence source_quote rejection repairs exact evidence while preserving other entities', async () => {
    const h = harness((format, data, _body, call) => {
        if (call === 1) {
            const value = profile(format.schema); value.entities[0].evidence = 'Maya sports a crimson sweatshirt.';
            return rejected(value, 'Generated JSON did not match expected schema: anyOf failed.');
        }
        assert.deepEqual(data.repair.acceptedEntities, entities.slice(1));
        return response(profile(format.schema, [entities[0]]));
    });
    assert.deepEqual((await h.extract()).entities, entities);
    assert.equal(h.diagnostics[0].property, 'evidence');
    assert.equal(h.diagnostics[0].rule, 'source_quote');
    assert.ok(!JSON.stringify(h.diagnostics).includes('crimson'));
});

test('source-backed invalid clothing cannot disappear through an unspecified empty-pair repair', async () => {
    const h = harness((format, data, _body, call) => {
        const value = profile(format.schema, call === 1 ? entities : [entities[0]]);
        value.entities[0].attributes.clothing = call === 1
            ? { value: null, evidence: identity } : { value: '', evidence: '' };
        if (call === 2) assert.ok(data.repair.requiredAttributeKeys[0].keys.includes('clothing'));
        return response(value);
    });
    await assert.rejects(h.extract(), { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(h.requests.length, 2);
    assert.equal(h.diagnostics[1].property, 'key');
    assert.equal(h.diagnostics[1].rule, 'count');
});
