const { createLegacyAnalyzer, createLegacyImagePromptBuilder } = require('./fixtures/legacyContinuity');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { createGroqService } = require('../src/services/groqService');
const { createImageWorker } = require('../src/workers/imageWorker');
const { createAgnesService } = require('../src/services/agnesService');
const { validateEntities, validateFrame, validateVisual, composeFrame, hash, upgradeContinuity, createContinuityService } = require('../src/services/visualContinuity');
const { checkpointImage, replaceImage, saveContinuityFrame } = require('../src/services/imageState');
const Project = require('../src/models/Project');
const Workspace = require('../src/models/Workspace');
const { applyScenePatch, scenePatch } = require('../src/services/generationState');
const { config, plan, prompts, response } = require('./fixtures/analysis');
const { png, asset } = require('./fixtures/image');

const direction = 'A slow wide camera follows the visible action, with a restrained composition and a clear view of the subjects. No additional action occurs.';
function entity(id, kind, name, facts) {
    const evidence = `${name}: ${Object.values(facts).join(', ')}.`;
    return { id, kind, isHuman: kind === 'character', name, evidence, attributes: Object.entries(facts).map(([key, value]) => ({ key, value, evidence })) };
}
const maya = entity('maya', 'character', 'Maya', { age: '24 years old', face: 'freckled cheeks', hairStyle: 'long braid', hairColor: 'black hair',
    facialHair: 'no facial hair', clothing: 'red hoodie', accessories: 'silver pendant' });
const omar = entity('omar', 'character', 'Omar', { face: 'square jaw', hairStyle: 'short curls', hairColor: 'brown hair', facialHair: 'trimmed beard', clothing: 'green jacket' });
const house = entity('house', 'location', 'House', { architecture: 'abandoned wooden house', color: 'red door', landmarks: 'broken left window and large oak tree',
    layout: 'table beside the north wall', timeOfDay: 'daylight', weather: 'clear weather' });
const car = entity('car', 'object', 'Car', { color: 'yellow paint', shape: 'compact hatchback', landmarks: 'dented left fender', accessories: 'black roof rack' });

async function analyze(count, entities, choose = () => entities.map((e) => e.id), changes = () => [], extraScript = '') {
    const script = `${entities.map((e) => e.evidence).join('\n')}\n${extraScript}\n${Array.from({ length: count }, (_, i) => `Event ${i + 1}: the existing subjects continue the journey.`).join('\n')}`;
    const requests = [];
    const groq = createGroqService({ apiKey: 'mock-only', onDiagnostic: () => {}, fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
        const name = body.response_format.json_schema.name;
        requests.push({ name, data });
        if (name === 'storyboard_plan_v2') {
            const value = plan(count);
            value.characters = entities.filter((e) => e.kind === 'character').map((e) => ({ name: e.name, appearance: e.attributes.map((a) => a.value).join(', ').slice(0, 300) }));
            value.locations = [];
            value.scenes.forEach((s) => { s.description = `Event ${s.sceneNumber}: the existing subjects continue the journey.`; });
            return response(value);
        }
        if (name === 'storyboard_prompts_v2') return response(prompts(data.scenes)); // deliberately generic old prompts
        if (name === 'storyboard_continuity_profiles_v1') { assert.equal(data.script, script); return response({ artDirection: 'Stable line treatment and restrained palette', entities }); }
        assert.equal(name, 'storyboard_continuity_frames_v1');
        return response({ frames: data.scenes.map((s) => ({ sceneNumber: s.sceneNumber, evidence: `Event ${s.sceneNumber}: the existing subjects continue the journey.`,
            entityIds: choose(s.sceneNumber), overrides: changes(s.sceneNumber), direction })) });
    } });
    const result = await createLegacyAnalyzer({ groq })({ ...config, script, sceneCount: count });
    return { result, requests, script };
}

async function render(result, { single = false, builder, uploadFails = false } = {}) {
    // Mongoose serialize/hydrate round trip without connecting to a database.
    const owner = new mongoose.Types.ObjectId();
    const project = Project.hydrate(new Project({ owner, title: 'Continuity', generation: structuredClone(result) }).toObject());
    const workspace = Workspace.hydrate(new Workspace({ owner, generation: structuredClone(result) }).toObject());
    assert.deepEqual(project.generation.consistency, workspace.generation.consistency);
    const consistency = project.generation.consistency;
    const scenes = structuredClone(result.scenes);
    const job = { id: 'job', type: single ? 'image-regeneration' : 'image-generation', claimToken: 'claim', imageWork: [], markModified() {} };
    const requests = [], updates = [], files = new Map();
    const agnes = createAgnesService({ apiKey: 'mock-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    const client = { claim: async () => ({ job, payload: { scenes, scene: scenes[0], consistency,
        config: { style: 'anime', aspectRatio: '9:16' }, project: { style: 'anime', aspectRatio: '9:16' }, imageWork: job.imageWork } }),
        update: async (_job, action, body) => {
            updates.push({ action, body });
            if (body?.work) checkpointImage(job, scenes, body.work, consistency);
            const results = body?.images || (action === 'complete' && single ? [body] : []);
            for (const entry of results) {
                const scene = scenes.find((s) => s.id === entry.sceneId);
                scene.prompt = entry.prompt;
                saveContinuityFrame(consistency, scene, entry.continuityFrame);
                replaceImage(scene, entry.image, entry.asset);
            }
        } };
    const worker = createImageWorker({ client, agnes,
        buildPrompt: builder || createLegacyImagePromptBuilder({ groqFactory: () => { throw new Error('Cached compiled frame must not call Groq'); } }),
        cloudinary: { upload: async (bytes, publicId) => {
            assert.deepEqual(bytes, png);
            if (uploadFails) throw Object.assign(new Error('Upload failed'), { code: 'IMAGE_UPLOAD' });
            return asset(publicId.split('/')[1]);
        } },
        spool: { read: async (id) => files.get(id), save: async (id, bytes) => files.set(id, bytes), remove: async (id) => files.delete(id) } });
    const status = await worker.runOnce();
    return { status, requests, consistency, scenes, updates, job };
}

for (const count of [5, 10]) test(`one character retains every explicit identity attribute in ${count} actual Agnes request bodies`, async () => {
    const { result } = await analyze(count, [maya]);
    const h = await render(result);
    assert.equal(h.status, 'completed'); assert.equal(h.requests.length, count);
    for (const req of h.requests) {
        for (const a of maya.attributes) assert.ok(req.prompt.includes(a.value), a.key);
        assert.equal(req.ratio, '9:16'); assert.match(req.prompt, /Anime storyboard/);
        assert.doesNotMatch(req.prompt, /white shirt|grey T-shirt|red wool coat/);
        assert.ok(req.prompt.length <= 25000);
    }
});

test('two recurring characters retain distinct outfits and faces even when descriptions use no names', async () => {
    const { result } = await analyze(5, [maya, omar], (n) => n === 3 ? ['omar'] : ['maya', 'omar']);
    const h = await render(result);
    assert.equal(h.status, 'completed');
    h.requests.forEach((req, i) => {
        assert.match(req.prompt, /Omar \(character\):.*square jaw.*green jacket/);
        if (i !== 2) assert.match(req.prompt, /Maya \(character\):.*freckled cheeks.*red hoodie/);
        else assert.doesNotMatch(req.prompt, /Maya|red hoodie/);
    });
});

test('character-free house maintains architecture, door, window position, furniture and oak tree', async () => {
    const { result } = await analyze(8, [house]);
    const h = await render(result);
    assert.equal(h.status, 'completed');
    for (const req of h.requests) {
        for (const a of house.attributes) assert.ok(req.prompt.includes(a.value));
        assert.match(req.prompt, /No people, human figures, human faces or crowds/);
        assert.doesNotMatch(req.prompt, /Maya|red wool coat/); // unrelated old prompt text never reaches Agnes
    }
});

test('recurring car keeps shape, color, dent and roof rack across different scenes', async () => {
    const { result } = await analyze(5, [car, house], (n) => n % 2 ? ['car', 'house'] : ['car']);
    const h = await render(result);
    assert.equal(h.status, 'completed');
    h.requests.forEach((req, i) => {
        for (const a of car.attributes) assert.ok(req.prompt.includes(a.value));
        if (i % 2) assert.doesNotMatch(req.prompt, /red door|oak tree/);
        assert.match(req.prompt, /No people/);
    });
});

test('explicit clothing and time changes replace old attributes and persist in later scenes', async () => {
    const change = 'Maya changes into a blue jacket. At the House it is now night.';
    const { result } = await analyze(5, [maya, house], () => ['maya', 'house'], (n) => n < 3 ? [] : [
        { entityId: 'maya', key: 'clothing', value: 'blue jacket', evidence: 'Maya changes into a blue jacket.' },
        { entityId: 'house', key: 'timeOfDay', value: 'night', evidence: 'At the House it is now night.' },
    ], change);
    const h = await render(result);
    assert.equal(h.status, 'completed');
    h.requests.forEach((req, i) => {
        assert.match(req.prompt, /black hair|freckled cheeks/);
        if (i < 2) { assert.match(req.prompt, /red hoodie/); assert.match(req.prompt, /daylight/); }
        else { assert.match(req.prompt, /blue jacket/); assert.match(req.prompt, /timeOfDay: night/); assert.doesNotMatch(req.prompt, /red hoodie|daylight/); }
    });
});

test('latest edited prompt wins on regeneration, and saved bindings reopen without another resolution call', async () => {
    const { result } = await analyze(1, [maya, house]);
    const scene = result.scenes[0]; scene.image = 'https://example.test/previous.png'; scene.imageVersion = 1;
    const latest = 'Maya now wears a blue jacket, outdoors at night. She looks toward the horizon. No house is visible.';
    applyScenePatch(scene, scenePatch({ prompt: latest }));
    let calls = 0;
    const builder = createLegacyImagePromptBuilder({ groqFactory: () => createGroqService({ apiKey: 'mock-only', fetchImpl: async (_url, options) => {
        calls++; const data = JSON.parse(JSON.parse(options.body).messages[1].content);
        assert.equal(data.authority, latest); assert.equal(data.scenes[0].description, latest);
        assert.equal(data.scenes[0].prompt, '');
        return response({ frames: [{ sceneNumber: 1, evidence: latest, entityIds: ['maya'],
            overrides: [{ entityId: 'maya', key: 'clothing', value: 'blue jacket', evidence: latest }],
            direction: 'She looks toward the distant horizon outdoors at night, framed in a quiet medium shot.' }] });
    } }) });
    const h = await render(result, { single: true, builder });
    assert.equal(h.status, 'completed'); assert.equal(calls, 1);
    assert.equal(h.scenes[0].prompt, latest);
    assert.match(h.requests[0].prompt, /blue jacket/); assert.match(h.requests[0].prompt, /black hair/);
    assert.doesNotMatch(h.requests[0].prompt, /red hoodie|red door|daylight/);
    assert.equal(h.scenes[0].imageHistory[0].image, 'https://example.test/previous.png');
    const reopened = await render({ scenes: h.scenes, consistency: h.consistency }, { single: true });
    assert.equal(reopened.status, 'completed');
    assert.equal(reopened.requests[0].prompt, h.requests[0].prompt);
});

test('failed regeneration preserves previous image and stored frame, while reservation keeps the new context', async () => {
    const { result } = await analyze(1, [house]);
    result.scenes[0].image = 'https://example.test/previous.png';
    const before = structuredClone(result.consistency);
    const h = await render(result, { single: true, uploadFails: true });
    assert.equal(h.status, 'failed'); assert.equal(h.scenes[0].image, 'https://example.test/previous.png');
    assert.deepEqual(h.consistency, before);
    assert.ok(h.job.imageWork[0].continuityFrame);
    assert.equal(h.updates.some((u) => u.action === 'complete'), false);
});

test('unsupported profile attributes and overrides are rejected; future changes cannot apply to earlier events', () => {
    assert.throws(() => validateEntities([maya], 'A deserted house stands beside a tree.'), { code: 'GROQ_INVALID_OUTPUT' });
    const changed = structuredClone(maya); changed.attributes[0].value = '99 years old';
    assert.throws(() => validateEntities([changed], maya.evidence), { code: 'GROQ_INVALID_OUTPUT' });
    const frame = { sceneNumber: 1, evidence: 'Maya walks outside.', entityIds: ['maya'],
        overrides: [{ entityId: 'maya', key: 'clothing', value: 'blue jacket', evidence: 'Later Maya wears a blue jacket.' }], direction };
    assert.throws(() => validateFrame(frame, 1, [maya], 'Maya walks outside. Later Maya wears a blue jacket.'), { code: 'GROQ_INVALID_OUTPUT' });
    assert.throws(() => validateFrame({ ...frame, overrides: [], entityIds: ['invented'] }, 1, [maya]), { code: 'GROQ_INVALID_OUTPUT' });
});

test('oversized continuity fails without truncating fixed attributes', () => {
    const entities = Array.from({ length: 15 }, (_, i) => entity(`person-${i}`, 'character', `Person ${i}`, { clothing: `outfit ${i} ${'detailed '.repeat(25)}` }));
    const frame = { sceneNumber: 1, entityIds: entities.map((e) => e.id), overrides: [], direction };
    assert.throws(() => composeFrame(entities, frame, 'Cinematic', '16:9'), { code: 'GROQ_CONTINUITY_LENGTH' });
});

test('stored profiles validate after JSON restoration and stale frames cannot overwrite a newer prompt', async () => {
    const { result } = await analyze(1, [car]);
    const restored = JSON.parse(JSON.stringify(result.consistency));
    assert.deepEqual(validateVisual(restored.visual), restored.visual);
    const frame = restored.visual.frames[0];
    assert.equal(frame.promptHash, hash(result.scenes[0].prompt));
    assert.throws(() => saveContinuityFrame(restored, { ...result.scenes[0], prompt: 'new prompt' }, frame), { status: 409 });
});

test('abstract character-free story renders without inventing a cast or requiring entity profiles', async () => {
    const { result } = await analyze(2, [], () => [], () => [], 'Waves of light ripple through empty space and dissolve into darkness.');
    const h = await render(result);
    assert.equal(h.status, 'completed');
    h.requests.forEach((req) => { assert.match(req.prompt, /No people/); assert.doesNotMatch(req.prompt, /Maya|Omar|hoodie/); });
});

test('intentional location transition uses only the new location attributes', async () => {
    const cave = entity('cave', 'location', 'Cave', { architecture: 'limestone cavern', lighting: 'cold reflected light' });
    const { result } = await analyze(3, [house, cave], (n) => n === 1 ? ['house'] : ['cave']);
    const h = await render(result);
    assert.equal(h.status, 'completed');
    assert.match(h.requests[0].prompt, /red door/);
    h.requests.slice(1).forEach((req) => { assert.match(req.prompt, /limestone cavern/); assert.doesNotMatch(req.prompt, /red door|oak tree|daylight/); });
});

test('legacy profile upgrade uses original script, retains old profiles and does not re-extract restored visual profiles', async () => {
    const legacy = { masterStyle: 'Stable film grain', characters: [{ name: 'Maya', appearance: 'red hoodie' }], locations: [] };
    let calls = 0;
    const options = { groqFactory: () => ({ structured: async (query) => {
        calls++; assert.equal(query.data.script, maya.evidence);
        return query.validate({ artDirection: 'Stable film grain', entities: [maya] });
    } }) };
    const next = await upgradeContinuity(legacy, maya.evidence, config, options);
    assert.deepEqual(next.characters, legacy.characters); assert.equal(legacy.visual, undefined);
    assert.equal(next.visual.entities[0].attributes.find((a) => a.key === 'clothing').value, 'red hoodie');
    assert.equal(await upgradeContinuity(next, maya.evidence, config, options), next);
    assert.equal(calls, 1);
});

test('cancellation after profile extraction prevents frame compilation and image work', async () => {
    const controller = new AbortController(); let calls = 0;
    const service = createContinuityService({ groq: { structured: async (query) => {
        calls++; controller.abort(); return query.validate({ artDirection: '', entities: [maya] });
    } } });
    await assert.rejects(service.enrich({ scenes: [{ number: 1 }], consistency: {} }, { ...config, script: maya.evidence }, { signal: controller.signal }), { name: 'AbortError' });
    assert.equal(calls, 1);
});

test('fifty-scene continuity resolution remains batched and every provider prompt keeps canonical clothing', async () => {
    const { result, requests } = await analyze(50, [maya]);
    const batches = requests.filter((r) => r.name === 'storyboard_continuity_frames_v1');
    assert.equal(batches.length, 10); assert.ok(batches.every((r) => r.data.scenes.length === 5));
    assert.equal(requests.filter((r) => r.name === 'storyboard_continuity_profiles_v1').length, 1);
    const h = await render(result);
    assert.equal(h.status, 'completed'); assert.equal(h.requests.length, 50);
    assert.ok(h.requests.every((r) => r.prompt.includes('red hoodie')));
});

test('camera-only edits retain established scene overrides; later explicit edits replace them', async () => {
    const change = 'Maya changes into a blue jacket. At the House it is now night.';
    const { result } = await analyze(1, [maya, house], () => ['maya', 'house'], () => [
        { entityId: 'maya', key: 'clothing', value: 'blue jacket', evidence: 'Maya changes into a blue jacket.' },
        { entityId: 'house', key: 'timeOfDay', value: 'night', evidence: 'At the House it is now night.' },
    ], change);
    const scene = result.scenes[0];
    const latest = 'A close camera shot of Maya standing at the House, looking toward the doorway.';
    applyScenePatch(scene, scenePatch({ description: latest }));
    const builder = (overrides) => createLegacyImagePromptBuilder({ groqFactory: () => ({ structured: async (query) => {
        assert.match(query.data.editPolicy, /Previously saved overrides/);
        return query.validate({ frames: [{ sceneNumber: 1, evidence: query.data.authority,
            entityIds: ['maya', 'house'], overrides, direction }] });
    } }) });
    const first = await render(result, { single: true, builder: builder([]) });
    assert.equal(first.status, 'completed');
    assert.match(first.requests[0].prompt, /blue jacket/);
    assert.match(first.requests[0].prompt, /timeOfDay: night/);
    assert.doesNotMatch(first.requests[0].prompt, /red hoodie|daylight/);
    const next = 'Maya wears a green coat at the House. Use a close camera shot of her beside the doorway.';
    applyScenePatch(first.scenes[0], scenePatch({ prompt: next }));
    const second = await render({ scenes: first.scenes, consistency: first.consistency }, { single: true,
        builder: builder([{ entityId: 'maya', key: 'clothing', value: 'green coat', evidence: next }]) });
    assert.equal(second.status, 'completed');
    assert.match(second.requests[0].prompt, /green coat/);
    assert.match(second.requests[0].prompt, /timeOfDay: night/);
    assert.doesNotMatch(second.requests[0].prompt, /red hoodie|blue jacket|daylight/);
});

test('animal characters retain their appearance without permitting invented humans', async () => {
    const fox = { ...entity('fox', 'character', 'Fox', { body: 'small red fox', landmarks: 'white-tipped tail' }), isHuman: false };
    const { result } = await analyze(2, [fox]);
    const h = await render(result);
    assert.equal(h.status, 'completed');
    for (const req of h.requests) {
        assert.match(req.prompt, /small red fox/); assert.match(req.prompt, /white-tipped tail/);
        assert.match(req.prompt, /No people/);
    }
});

test('legacy projects without original script can upgrade from retained appearance profiles', async () => {
    const legacy = { masterStyle: 'Film grain', characters: [{ name: 'Maya', appearance: 'red hoodie' }], locations: [] };
    const next = await upgradeContinuity(legacy, '', config, { groqFactory: () => ({ structured: async (query) => {
        assert.equal(query.data.script, 'Maya: red hoodie');
        return query.validate({ artDirection: 'Film grain', entities: [{ ...maya, evidence: 'Maya: red hoodie',
            attributes: [{ key: 'clothing', value: 'red hoodie', evidence: 'Maya: red hoodie' }] }] });
    } }) });
    assert.equal(next.visual.entities[0].attributes[0].value, 'red hoodie');
    assert.equal(next.visual.scriptHash, hash('Maya: red hoodie'));
});
