const { createLegacyAnalyzer, createLegacyImagePromptBuilder } = require('./fixtures/legacyContinuity');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSourceReferences } = require('../src/services/sourceReferences');
const { createGroqService } = require('../src/services/groqService');
const { createContinuityService, validateVisual, hash } = require('../src/services/visualContinuity');
const { createAgnesService } = require('../src/services/agnesService');
const { requestFailureDiagnostic } = require('../src/middleware/errors');
const { createAnalysisWorker } = require('../src/workers/analysisWorker');
const { invalidOutput, analysisFailure } = require('../src/services/analysisErrors');
const { config, plan, response } = require('./fixtures/analysis');
const { png } = require('./fixtures/image');

function ref(source, quote, occurrence = 0) {
    let start = -1;
    for (let i = 0; i <= occurrence; i++) start = source.indexOf(quote, start + 1);
    assert.ok(start >= 0, 'test source must contain the selected quote');
    const tokens = [...source.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*|[^\s]/gu)];
    const result = { startWord: tokens.findIndex((t) => t.index === start),
        endWord: tokens.findIndex((t) => t.index + t[0].length === start + quote.length) };
    assert.ok(result.startWord >= 0 && result.endWord >= result.startWord);
    return result;
}
const absent = () => ({ startWord: -1, endWord: -1 });
const appearance = 'Maya has black braided hair and wears a red hoodie.';
const location = 'The wooden house has a red door and a broken left window.';
const vehicle = 'The yellow car has a dented fender.';
const entities = [
    { id: 'maya', kind: 'character', isHuman: true, name: 'Maya', evidence: appearance,
        attributes: [{ key: 'hairStyle', value: 'black braided hair', evidence: appearance }, { key: 'clothing', value: 'red hoodie', evidence: appearance }] },
    { id: 'house', kind: 'location', isHuman: false, name: 'house', evidence: location,
        attributes: [{ key: 'architecture', value: 'wooden house', evidence: location }, { key: 'landmarks', value: 'red door and a broken left window', evidence: location }] },
    { id: 'car', kind: 'object', isHuman: false, name: 'car', evidence: vehicle,
        attributes: [{ key: 'body', value: 'yellow car', evidence: vehicle }, { key: 'landmarks', value: 'dented fender', evidence: vehicle }] },
];
const direction = 'A wide shot follows the visible subject alongside the established setting and vehicle, conveying quiet curiosity.';
function profiles(source, schema, selected = entities) {
    return { artDirection: 'Stable film grain', entities: selected.map((entity) => ({
        id: entity.id, kind: entity.kind, isHuman: entity.isHuman,
        nameRef: ref(source, entity.name), evidenceRef: ref(source, entity.evidence),
        attributes: Object.fromEntries(Object.keys(schema.properties.entities.items.properties.attributes.properties).map((key) => {
            const a = entity.attributes.find((fact) => fact.key === key);
            return [key, { valueRef: a ? ref(source, a.value) : absent(), evidenceRef: a ? ref(source, a.evidence) : absent() }];
        })),
    })) };
}
function harness(handler) {
    const requests = [], diagnostics = [];
    const groq = createGroqService({ apiKey: 'offline-only', requestAttempts: 1, onDiagnostic: (d) => diagnostics.push(d),
        fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
            requests.push({ body, data });
            return handler(body.response_format.json_schema, data, requests.length);
        } });
    return { groq, requests, diagnostics };
}

test('source references preserve original Unicode, punctuation and whitespace and reject invalid ranges', () => {
    const source = 'José,\n  wearing a red coat, waits. 她走进房间。';
    const catalog = createSourceReferences(source);
    const quoted = 'José,\n  wearing a red coat';
    assert.equal(catalog.resolve(ref(source, quoted)).text, quoted);
    assert.equal(catalog.resolve(ref(source, '她走进房间')).text, '她走进房间');
    for (const bad of [{ startWord: -1, endWord: 0 }, { startWord: 2, endWord: 1 }, { startWord: 0, endWord: 99999 },
        { startWord: '0', endWord: 1 }, { startWord: 0, endWord: 1, extra: 'private' }]) {
        assert.throws(() => catalog.resolve(bad), (e) => e.diagnostic.rule === 'source_reference' && !JSON.stringify(e).includes('private'));
    }
    assert.throws(() => catalog.resolve(ref(source, quoted), { max: 3 }), { code: 'GROQ_INVALID_OUTPUT' });
    assert.equal(catalog.resolve(absent(), { optional: true }).text, '');
    assert.throws(() => catalog.resolve(absent()), { code: 'GROQ_INVALID_OUTPUT' });
});

for (const count of [2, 7, 50]) test(`${count} paraphrased scene summaries use source references and reach Agnes with full continuity`, async () => {
    const events = Array.from({ length: count }, (_, i) => `At marker ${i + 1}, she looks towards the house beside the car.`);
    const source = [appearance, location, vehicle, ...events].join('\n');
    const h = harness((format, data) => {
        if (format.name === 'storyboard_plan_v2') {
            const value = plan(count);
            value.scenes.forEach((s, i) => { s.description = `A cinematic view of Maya inspecting the property near the vehicle at checkpoint ${i + 1}.`; });
            return response(value);
        }
        assert.ok(data.sourceWords.length > 0);
        if (format.name === 'storyboard_continuity_profiles_v1') {
            assert.ok(!Object.hasOwn(format.schema.properties.entities.items.properties, 'name'));
            return response(profiles(source, format.schema));
        }
        assert.ok(Object.hasOwn(format.schema.properties.frames.items.properties, 'evidenceRef'));
        return response({ frames: data.scenes.map((s) => ({ sceneNumber: s.sceneNumber, evidenceRef: ref(source, events[s.sceneNumber - 1]),
            entityIds: ['maya', 'house', 'car'], overrides: [], direction })) });
    });
    const result = await createLegacyAnalyzer({ groq: h.groq })({ ...config, script: source, sceneCount: count });
    assert.equal(h.requests.length, 2 + Math.ceil(count / 5));
    assert.deepEqual(result.consistency.visual.entities, entities);
    const stored = validateVisual(JSON.parse(JSON.stringify(result.consistency.visual)));
    assert.ok(!JSON.stringify(stored).includes('evidenceRef'));
    assert.deepEqual(stored.frames.map((f) => f.evidence), events);
    let images = 0;
    const agnes = createAgnesService({ apiKey: 'offline-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body); images++;
        for (const a of entities.flatMap((e) => e.attributes)) assert.ok(body.prompt.includes(a.value));
        assert.equal(body.ratio, '16:9');
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    const builder = createLegacyImagePromptBuilder({ groqFactory: () => { throw new Error('Restoration must not call Groq'); } });
    for (const scene of result.scenes) await agnes.generate((await builder(scene, config, { ...result.consistency, visual: stored })).providerPrompt, config.aspectRatio);
    assert.equal(images, count); assert.deepEqual(h.diagnostics, []);
});

test('third entity name is derived from a contained source span; invalid references repair only that entity', async () => {
    const source = [appearance, location, vehicle].join(' ');
    const h = harness((format, data, call) => {
        const value = profiles(source, format.schema, call === 1 ? entities : [entities[2]]);
        if (call === 1) value.entities[2].nameRef = ref(source, 'Maya');
        else assert.deepEqual(data.repair.requestedSlots, [{ index: 2, requiredId: 'car' }]);
        return response(value);
    });
    assert.deepEqual((await createContinuityService({ groq: h.groq }).extract(source, config)).entities, entities);
    assert.equal(h.diagnostics[0].property, 'name'); assert.equal(h.diagnostics[0].entityIndex, 2);
    assert.equal(h.requests.length, 2);
});

test('first scene reference failures remain bounded and only the unresolved frame is retried', async () => {
    const source = `${appearance} She waits. She leaves.`;
    const scenes = [{ number: 1, description: 'Maya pauses.' }, { number: 2, description: 'Maya departs.' }];
    const h = harness((_format, data) => response({ frames: data.scenes.map((s) => ({ sceneNumber: s.sceneNumber,
        evidenceRef: s.sceneNumber === 1 ? { startWord: 9999, endWord: 10000 } : ref(source, 'She leaves.'),
        entityIds: ['maya'], overrides: [], direction })) }));
    await assert.rejects(createContinuityService({ groq: h.groq }).frames(scenes, [entities[0]], source, config), { code: 'GROQ_INVALID_OUTPUT' });
    assert.deepEqual(h.requests[1].data.scenes.map((s) => s.sceneNumber), [1]);
    assert.deepEqual(h.diagnostics.map((d) => [d.sceneNumber, d.property, d.rule, d.attempt]), [
        [1, 'evidence', 'source_reference', 1], [1, 'evidence', 'source_reference', 2],
    ]);
});

test('repeated event references preserve clothing transition chronology and reject future changes', async () => {
    const source = `${appearance} She waits. Maya changes into a blue jacket. She waits.`;
    const change = { entityId: 'maya', key: 'clothing', valueRef: ref(source, 'blue jacket'), evidenceRef: ref(source, 'Maya changes into a blue jacket.') };
    for (const occurrence of [0, 1]) {
        const h = harness(() => response({ frames: [{ sceneNumber: 1, evidenceRef: ref(source, 'She waits.', occurrence),
            entityIds: ['maya'], overrides: [change], direction: 'A close shot shows her waiting quietly beside the entrance.' }] }));
        const call = createContinuityService({ groq: h.groq }).frames([{ number: 1, description: 'She pauses.' }], [entities[0]], source, config);
        if (occurrence === 0) await assert.rejects(call, (e) => e.diagnostic.rule === 'future_change');
        else assert.equal((await call)[0].overrides[0].value, 'blue jacket');
    }
});

test('latest edited prompt supplies its own token references for single-scene regeneration', async () => {
    const latest = 'Maya wears a blue jacket and looks towards the door.';
    const visual = { version: 1, scriptHash: hash(appearance), artDirection: '', entities: [entities[0]], frames: [] };
    const h = harness((_format, data) => {
        assert.equal(data.authority, latest);
        return response({ frames: [{ sceneNumber: 1, evidenceRef: ref(latest, latest), entityIds: ['maya'], direction: 'A close shot captures her looking towards the door.',
            overrides: [{ entityId: 'maya', key: 'clothing', valueRef: ref(latest, 'blue jacket'), evidenceRef: ref(latest, latest) }] }] });
    });
    const result = await createLegacyImagePromptBuilder({ groqFactory: () => h.groq })({ number: 1, description: 'Old scene.', prompt: latest, promptDirty: false }, config, { visual });
    assert.ok(result.providerPrompt.includes('blue jacket')); assert.ok(!result.providerPrompt.includes('red hoodie'));
    assert.equal(result.prompt, latest);
});

test('request failure diagnostics distinguish server categories without printing sensitive errors or URLs', () => {
    const req = { method: 'GET', route: { path: '/projects/:id' }, originalUrl: '/projects/private-user?token=secret' };
    for (const [error, category] of [
        [new Error('Transaction numbers are only allowed on a replica set member or mongos; private data'), 'database_transactions_unavailable'],
        [Object.assign(new Error('private connection string'), { name: 'MongoNetworkError' }), 'database_connectivity'],
        [new Error('Operation private buffering timed out'), 'database_not_ready'],
        [new Error('unrecognized private details'), 'unexpected_server_error'],
    ]) assert.deepEqual(requestFailureDiagnostic(error, req), { category, method: 'GET', route: '/projects/:id' });
});

test('character-free references preserve architecture and vehicle identity without inserting people', async () => {
    const event = 'The car rolls past the house.';
    const source = `${location} ${vehicle} ${event}`;
    const h = harness((format) => format.name === 'storyboard_continuity_profiles_v1'
        ? response(profiles(source, format.schema, entities.slice(1)))
        : response({ frames: [{ sceneNumber: 1, evidenceRef: ref(source, event), entityIds: ['house', 'car'], overrides: [], direction: 'A low tracking camera follows the vehicle past the building.' }] }));
    const service = createContinuityService({ groq: h.groq });
    const compiled = await service.enrich({ scenes: [{ number: 1, description: 'A vehicle passes an old building.', prompt: '' }], consistency: { masterStyle: '' }, analysis: {} },
        { ...config, script: source, renderStyle: 'Cinematic' });
    const prepared = await createLegacyImagePromptBuilder({ groqFactory: () => { throw new Error('No extra request'); } })(compiled.scenes[0], config, compiled.consistency);
    assert.ok(prepared.providerPrompt.includes('No people'));
    for (const a of entities.slice(1).flatMap((e) => e.attributes)) assert.ok(prepared.providerPrompt.includes(a.value));
    assert.equal(compiled.consistency.visual.entities.some((e) => e.isHuman), false);
});

test('rejected frame JSON preserves valid neighbors and repairs only the invalid source reference', async () => {
    const source = `${appearance} She waits. She leaves.`;
    const scenes = [{ number: 1, description: 'Maya pauses.' }, { number: 2, description: 'Maya departs.' }];
    const h = harness((_format, data, call) => {
        const value = { frames: data.scenes.map((s) => ({ sceneNumber: s.sceneNumber, entityIds: ['maya'], overrides: [], direction,
            evidenceRef: call === 1 && s.sceneNumber === 1 ? { startWord: 999, endWord: 1000 }
                : ref(source, s.sceneNumber === 1 ? 'She waits.' : 'She leaves.') })) };
        if (call === 1) return Response.json({ error: { code: 'json_validate_failed', message: 'Generated JSON did not match expected schema.',
            failed_generation: JSON.stringify(value) } }, { status: 400 });
        assert.deepEqual(data.scenes.map((s) => s.sceneNumber), [1]);
        assert.deepEqual(data.repair.acceptedFrames.map((f) => f.sceneNumber), [2]);
        return response(value);
    });
    const frames = await createContinuityService({ groq: h.groq }).frames(scenes, [entities[0]], source, config);
    assert.deepEqual(frames.map((f) => f.evidence), ['She waits.', 'She leaves.']);
    assert.equal(h.requests.length, 2);
});

test('worker distinguishes unresolved source grounding from quota and malformed scene data', async () => {
    const updates = [];
    const job = { id: 'mock-job', type: 'script-analysis', claimToken: 'mock-claim' };
    const worker = createAnalysisWorker({ client: { claim: async () => ({ job, payload: { config } }),
        update: async (_job, action, body) => updates.push({ action, body }) },
    analyze: async () => { throw invalidOutput('CONTINUITY_INVALID', { stage: 'continuity_frames', rule: 'source_reference' }); } });
    assert.equal(await worker.runOnce(), 'failed');
    assert.deepEqual(updates.at(-1), { action: 'fail', body: { code: 'GROQ_CONTINUITY_SOURCE' } });
    assert.match(analysisFailure('GROQ_CONTINUITY_SOURCE').error, /match the visual continuity details to the script/);
    assert.equal(updates.some((u) => u.action === 'complete'), false);
});
