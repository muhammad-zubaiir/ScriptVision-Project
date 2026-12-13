const { createLegacyAnalyzer, createLegacyImagePromptBuilder } = require('./fixtures/legacyContinuity');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService } = require('../src/services/groqService');
const { createContinuityService, validateEntities, validateFrame, validateVisual, hash } = require('../src/services/visualContinuity');
const { createAgnesService } = require('../src/services/agnesService');
const { safeDiagnostic } = require('../src/services/analysisErrors');
const { config, plan, prompts, response } = require('./fixtures/analysis');
const { png } = require('./fixtures/image');

const appearance = 'Maya wears a red hoodie and has black hair.';
const setting = 'The house has a red door beside a large oak tree.';
const vehicle = 'The car is a yellow hatchback.';
const events = Array.from({ length: 5 }, (_, i) => `Event ${i + 1}: she walks beside the house and the car.`);
const script = [appearance, 'She looks at the house.', setting, vehicle, ...events].join(' ');
const maya = { id: 'maya', kind: 'character', isHuman: true, name: 'Maya', evidence: appearance,
    attributes: [{ key: 'clothing', value: 'red hoodie', evidence: appearance }, { key: 'hairColor', value: 'black hair', evidence: appearance }] };
const house = { id: 'house', kind: 'location', isHuman: false, name: 'house', evidence: setting,
    attributes: [{ key: 'color', value: 'red door', evidence: setting }, { key: 'landmarks', value: 'large oak tree', evidence: setting }] };
const car = { id: 'car', kind: 'object', isHuman: false, name: 'car', evidence: vehicle,
    attributes: [{ key: 'body', value: 'yellow hatchback', evidence: vehicle }] };
const entities = [maya, house, car];
const profile = () => ({ artDirection: 'Stable ink rendering', entities: structuredClone(entities) });
const frame = (number) => ({ sceneNumber: number, evidence: events[number - 1], entityIds: ['maya', 'house', 'car'], overrides: [],
    direction: 'She walks beside the established setting and vehicle, viewed in a clear wide shot with a calm expression.' });
const scenes = events.map((description, i) => ({ number: i + 1, description, prompt: '' }));
function harness(handler) {
    const diagnostics = [], requests = [];
    const groq = createGroqService({ apiKey: 'mock-only', requestAttempts: 1, sleep: async () => {},
        onDiagnostic: (d) => diagnostics.push(d), fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
            requests.push({ body, data });
            return handler(body.response_format.json_schema.name, data, body, requests.length);
        } });
    return { groq, service: createContinuityService({ groq }), diagnostics, requests };
}

test('profile name/evidence mismatch reproduces both attempts with safe exact diagnostics', async () => {
    const invalid = { ...maya, evidence: 'She looks at the house.' };
    const h = harness(() => response({ artDirection: '', entities: [invalid] }));
    await assert.rejects(h.service.extract(script, config), { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(h.requests.length, 2);
    assert.deepEqual(h.diagnostics.map((d) => [d.stage, d.property, d.rule, d.entityIndex, d.attempt]), [
        ['continuity_profiles', 'name', 'value_quote', 0, 1], ['continuity_profiles', 'name', 'value_quote', 0, 2],
    ]);
    assert.match(h.requests[0].body.response_format.json_schema.schema.properties.entities.items.properties.nameRef.description, /verbatim/);
    assert.match(h.requests[0].body.messages[0].content, /nameRef.*MUST be contained/);
    assert.equal(JSON.stringify(h.diagnostics).includes('Maya'), false);
    assert.equal(JSON.stringify(h.diagnostics).includes('red hoodie'), false);
    assert.match(h.requests[1].body.messages.at(-1).content, /value_quote/);
});

test('five-scene frame evidence mismatch repairs only the invalid slot, fails after attempt two', async () => {
    const h = harness((_name, data) => response({ frames: data.scenes.map((s) => s.sceneNumber === 3
        ? { ...frame(3), evidence: 'She admires the scenery.' } : frame(s.sceneNumber)) }));
    await assert.rejects(h.service.frames(scenes, entities, script, config), { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(h.requests.length, 2);
    assert.deepEqual(h.requests[1].data.scenes.map((s) => s.sceneNumber), [3]);
    assert.deepEqual(h.requests[1].data.repair.acceptedFrames.map((f) => f.sceneNumber), [1, 2, 4, 5]);
    assert.deepEqual(h.diagnostics.map((d) => [d.stage, d.property, d.rule, d.sceneNumber, d.attempt]), [
        ['continuity_frames', 'evidence', 'source_quote', 3, 1], ['continuity_frames', 'evidence', 'source_quote', 3, 2],
    ]);
});

test('complete five-scene analysis repairs profiles and bindings and sends preserved attributes to Agnes', async () => {
    let profileCalls = 0, frameCalls = 0;
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') {
            const value = plan(5); value.scenes.forEach((s, i) => { s.description = events[i]; }); return response(value);
        }
        if (name === 'storyboard_prompts_v2') return response(prompts(data.scenes));
        if (name === 'storyboard_continuity_profiles_v1') {
            if (++profileCalls === 1) { const value = profile(); value.entities[0].evidence = 'She looks at the house.'; return response(value); }
            assert.deepEqual(data.repair.requestedSlots, [{ index: 0, requiredId: 'maya' }]);
            assert.deepEqual(data.repair.acceptedEntities, [house, car]);
            return response({ artDirection: 'Different rendering must not replace accepted style', entities: [maya] });
        }
        assert.equal(name, 'storyboard_continuity_frames_v1');
        if (++frameCalls === 1) return response({ frames: scenes.map((s) => s.number === 3 ? { ...frame(3), entityIds: ['Maya'] } : frame(s.number)) });
        assert.deepEqual(data.scenes.map((s) => s.sceneNumber), [3]);
        return response({ frames: [frame(3)] });
    });
    const result = await createLegacyAnalyzer({ groq: h.groq })({ ...config, script, sceneCount: 5 });
    assert.equal(h.requests.length, 5, 'normal analysis no longer generates discarded draft prompts');
    assert.deepEqual(result.consistency.visual.entities, entities);
    assert.equal(result.consistency.visual.artDirection, 'Stable ink rendering');
    assert.deepEqual(result.consistency.visual.frames.map((f) => f.sceneNumber), [1, 2, 3, 4, 5]);
    const builder = createLegacyImagePromptBuilder({ groqFactory: () => { throw new Error('No extra Groq request'); } });
    let imageCalls = 0;
    const agnes = createAgnesService({ apiKey: 'mock-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body); imageCalls++;
        for (const text of ['red hoodie', 'black hair', 'red door', 'large oak tree', 'yellow hatchback']) assert.ok(body.prompt.includes(text));
        assert.equal(body.ratio, '16:9');
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    for (const scene of result.scenes) {
        const prepared = await builder(scene, config, result.consistency);
        await agnes.generate(prepared.providerPrompt, config.aspectRatio);
    }
    assert.equal(imageCalls, 5);
});

test('repair preserves valid clothing inside a profile with an invalid hair attribute', async () => {
    const bad = structuredClone(maya); bad.attributes[1].value = 'raven-colored hair';
    const h = harness((_name, data, _body, call) => {
        if (call === 1) return response({ artDirection: '', entities: [bad, house] });
        assert.equal(data.repair.partialEntities[0].entity.attributes[0].value, 'red hoodie');
        return response({ artDirection: '', entities: [{ ...maya, attributes: [maya.attributes[1]] }] });
    });
    const result = await h.service.extract(script, config);
    assert.deepEqual(result.entities[0].attributes.map((a) => a.value).sort(), ['black hair', 'red hoodie']);
    assert.deepEqual(result.entities[1], house);
    assert.equal(h.diagnostics[0].attributeIndex, 1);
    assert.equal(h.diagnostics[0].property, 'value');
});

test('an empty repair never erases required invalid profiles or scene slots', async () => {
    const h = harness((_name, _data, _body, call) => response({ artDirection: '', entities: call === 1
        ? [{ ...maya, name: 'invented name' }, house] : [] }));
    await assert.rejects(h.service.extract(script, config), { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(h.requests.length, 2);
    const f = harness((_name, _data, _body, call) => response({ frames: call === 1 ? [frame(1)] : [] }));
    await assert.rejects(f.service.frames(scenes, entities, script, config), { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(f.requests.length, 2);
});

test('repeated event evidence requires context; bounded repair preserves intentional clothing transition', async () => {
    const authority = `${appearance} She waits. Maya changes into a blue jacket. She waits.`;
    const override = { entityId: 'maya', key: 'clothing', value: 'blue jacket', evidence: 'Maya changes into a blue jacket.' };
    const h = harness((_name, _data, _body, call) => response({ frames: [{ ...frame(1), entityIds: ['maya'], overrides: [override],
        evidence: call === 1 ? 'She waits.' : 'Maya changes into a blue jacket. She waits.' }] }));
    const result = await h.service.frames([scenes[0]], [maya], authority, config);
    assert.equal(h.diagnostics[0].rule, 'ambiguous_event');
    assert.deepEqual(result[0].overrides, [override]);
    assert.throws(() => validateFrame({ ...result[0], evidence: appearance }, 1, [maya], authority),
        (e) => e.diagnostic.rule === 'future_change');
});

test('art-direction-only repair retains all validated profiles', async () => {
    const h = harness((_name, data, _body, call) => {
        if (call === 1) return response({ artDirection: 'x'.repeat(201), entities });
        assert.deepEqual(data.repair.requestedSlots, []);
        return response({ artDirection: 'Stable ink', entities: [] });
    });
    assert.deepEqual((await h.service.extract(script, config)).entities, entities);
    assert.equal(h.diagnostics[0].property, 'artDirection');
});

test('strict diagnostics distinguish missing isHuman, unknown IDs, duplicate keys and oversized direction', () => {
    const missing = structuredClone(maya); delete missing.isHuman;
    const duplicate = structuredClone(maya); duplicate.attributes.push(duplicate.attributes[0]);
    for (const [run, property, rule] of [
        [() => validateEntities([missing], script), 'isHuman', 'shape'],
        [() => validateEntities([duplicate], script), 'key', 'duplicate'],
        [() => validateFrame({ ...frame(1), entityIds: ['unknown'] }, 1, entities, script), 'entityIds', 'unknown_reference'],
        [() => validateFrame({ ...frame(1), direction: 'x'.repeat(1001) }, 1, entities, script), 'direction', 'length'],
    ]) assert.throws(run, (e) => e.code === 'GROQ_INVALID_OUTPUT' && e.diagnostic.property === property && e.diagnostic.rule === rule);
    assert.deepEqual(safeDiagnostic({ reason: 'CONTINUITY_INVALID', property: script, rule: appearance, frameIndex: script, entityId: 'maya' }), { reason: 'CONTINUITY_INVALID' });
});

test('Unicode-equivalent evidence is accepted without allowing paraphrases or unsupported facts', () => {
    const entity = { ...maya, name: 'José', evidence: 'Jose\u0301 wears a red hoodie.', attributes: [{ ...maya.attributes[0], evidence: 'Jose\u0301 wears a red hoodie.' }] };
    assert.equal(validateEntities([entity], 'José wears a red hoodie.')[0].name, 'José');
    assert.throws(() => validateEntities([{ ...entity, evidence: 'José wears a crimson hoodie.' }], 'José wears a red hoodie.'), { code: 'GROQ_INVALID_OUTPUT' });
});

test('existing persisted visual metadata remains compatible', () => {
    const old = { version: 1, scriptHash: hash(script), artDirection: '', entities,
        frames: [{ ...frame(1), descriptionHash: hash(events[0]), promptHash: hash('old saved prompt') }] };
    assert.deepEqual(validateVisual(JSON.parse(JSON.stringify(old))), old);
});

test('cancellation between failed validation and scoped repair prevents a second request', async () => {
    const abort = new AbortController();
    let calls = 0;
    const groq = createGroqService({ apiKey: 'mock-only', onDiagnostic: () => abort.abort(),
        fetchImpl: async () => { calls++; return response({ artDirection: '', entities: [{ ...maya, name: 'wrong' }] }); } });
    await assert.rejects(createContinuityService({ groq }).extract(script, config, { signal: abort.signal }), { name: 'AbortError' });
    assert.equal(calls, 1);
});
