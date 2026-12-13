const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Project = require('../src/models/Project');
const { basicConsistency } = require('../src/services/basicConsistency');
const { createGroqService } = require('../src/services/groqService');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { createImagePromptBuilder } = require('../src/services/imagePrompt');
const { createAgnesService } = require('../src/services/agnesService');
const { applyScenePatch } = require('../src/services/generationState');
const { config, plan, response } = require('./fixtures/analysis');
const { png } = require('./fixtures/image');

function harness(source, generate) {
    const calls = [];
    const groq = createGroqService({ apiKey: 'offline-only', requestAttempts: 1, onDiagnostic: () => {}, fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
        const name = body.response_format.json_schema.name;
        calls.push({ name, data, system: body.messages[0].content });
        if (name === 'storyboard_plan_v2') return response(source);
        assert.equal(name, 'storyboard_prompts_v2', 'no advanced schemas or extra continuity calls');
        assert.match(body.messages[0].content, /Repeat relevant fixed clothing/);
        assert.match(body.messages[0].content, /Explicit changes in the current scene take precedence/);
        return response({ prompts: Object.fromEntries(data.scenes.map((scene) => [`scene_${scene.sceneNumber}`, { imagePrompt: generate(data, scene) }])) });
    } });
    return { calls, analyze: createStoryboardAnalyzer({ groq }) };
}
async function render(scene, consistency, settings = config) {
    let body;
    const prepared = await createImagePromptBuilder({ groqFactory: () => { throw new Error('Saved prompts require no Groq request'); } })(scene, settings, consistency);
    const agnes = createAgnesService({ apiKey: 'offline-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        body = JSON.parse(options.body);
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    await agnes.generate(prepared.providerPrompt, settings.aspectRatio);
    return body;
}

test('two recurring characters keep separate clothing/hair details in actual Agnes requests and restored metadata', async () => {
    const source = plan();
    source.characters.push({ name: 'Omar', appearance: 'Short curly brown hair, green jacket and black boots' });
    source.scenes[0].description = 'Maya and Omar enter the Observatory beside the brass telescope.';
    source.scenes[1].description = 'They unfold a star map beside the same telescope.';
    const h = harness(source, (data, scene) => {
        assert.deepEqual(data.consistency.characters, source.characters);
        assert.equal(data.contextScenes.length, 0); // both scenes already in batch
        return `${data.consistency.characters.map((c) => `${c.name}: ${c.appearance}`).join('. ')}. ${source.locations[0].visualIdentity}. ${scene.description} A wide camera frames the action in warm light.`;
    });
    const result = await h.analyze(config);
    const project = new Project({ owner: new mongoose.Types.ObjectId(), title: 'Offline', generation: result });
    const restored = Project.hydrate(project.toObject()).generation;
    assert.deepEqual(restored.consistency, result.consistency);
    for (const scene of restored.scenes) {
        const body = await render(scene, restored.consistency);
        for (const detail of ['dark braided hair', 'red wool coat', 'Short curly brown hair', 'green jacket', 'black boots', 'brass telescope']) assert.ok(body.prompt.includes(detail));
    }
    assert.equal(h.calls.length, 2);
});

test('character-free house and recurring car details reach all six images across a batch boundary', async () => {
    const source = plan(6);
    source.characters = [];
    source.locations = [
        { name: 'House', visualIdentity: 'Abandoned wooden house, red door, broken left window beside a large oak tree' },
        { name: 'Car', visualIdentity: 'Yellow hatchback with a dented left fender' },
    ];
    source.scenes.forEach((s) => { s.description = `The Car passes the House in shot ${s.sceneNumber}; no people are present.`; });
    const settings = { ...config, sceneCount: 6, style: '3d', aspectRatio: '9:16' };
    const h = harness(source, (data, scene) => {
        assert.deepEqual(data.consistency.characters, []);
        assert.deepEqual(data.consistency.locations, source.locations);
        if (scene.sceneNumber === 6) assert.equal(data.contextScenes[0].sceneNumber, 5);
        return `${scene.description} ${data.consistency.locations.map((l) => l.visualIdentity).join('. ')}. A low camera frames the vehicle and building in soft morning light.`;
    });
    const result = await h.analyze(settings);
    assert.equal(h.calls.length, 3);
    for (const scene of result.scenes) {
        const body = await render(scene, result.consistency, settings);
        for (const detail of ['red door', 'broken left window', 'large oak tree', 'Yellow hatchback', 'dented left fender']) assert.ok(body.prompt.includes(detail));
        assert.doesNotMatch(body.prompt, /Maya|Omar|red wool coat/);
        assert.match(body.prompt, /3D rendered/);
        assert.equal(body.ratio, '9:16');
    }
});

test('explicit scene changes and latest edited prompt win over old clothing, hair and location defaults', async () => {
    const source = plan();
    source.scenes[1].description = 'Maya changes into a blue jacket, lets her hair down and leaves for a garden at night.';
    const h = harness(source, (data, scene) => {
        assert.match(data.consistency.characters[0].appearance, /red wool coat/);
        return scene.sceneNumber === 2 ? `${scene.description} A close camera frames her turning towards a stone fountain under moonlight.`
            : 'Maya in a red wool coat with dark braided hair enters the stone Observatory. Her silver lantern illuminates the brass telescope in a wide shot.';
    });
    const result = await h.analyze(config);
    const changed = await render(result.scenes[1], result.consistency);
    assert.match(changed.prompt, /blue jacket/); assert.match(changed.prompt, /hair down/); assert.match(changed.prompt, /garden at night/);
    assert.doesNotMatch(changed.prompt, /red wool coat|braided hair|Observatory/);
    const latest = 'Maya in a yellow raincoat with short hair walks beside a lake at dawn. A wide shot follows her carrying a silver lantern.';
    applyScenePatch(result.scenes[0], { prompt: latest });
    const regenerated = await render(result.scenes[0], result.consistency);
    assert.ok(regenerated.prompt.includes(latest));
    assert.doesNotMatch(regenerated.prompt, /red wool coat|braided hair|Observatory/);
    assert.equal(result.scenes[0].prompt, latest);
    assert.equal(h.calls.length, 2);
});

for (const metadata of [undefined, { masterStyle: null, characters: null, locations: 'missing' },
    { masterStyle: '', characters: [null, { name: 'Maya' }], locations: [] }]) {
    test(`missing/unusable optional metadata does not add calls or block analysis: ${JSON.stringify(metadata)}`, async () => {
        const source = { scenes: plan(1).scenes, ...metadata };
        const h = harness(source, (_data, scene) => `${scene.description} A wide shot follows her action in natural light without adding any unsupported appearance details.`);
        const result = await h.analyze({ ...config, sceneCount: 1 });
        assert.equal(h.calls.length, 2);
        assert.deepEqual(result.consistency, { masterStyle: '', characters: [], locations: [] });
        const body = await render(result.scenes[0], result.consistency);
        assert.ok(body.prompt.includes(source.scenes[0].description));
    });
}

test('conflicting optional duplicates are skipped without mutating historical metadata or losing unrelated profiles', () => {
    const metadata = { masterStyle: 'Stable film grain', characters: [
        { name: 'Maya', appearance: 'red coat' }, { name: 'Maya', appearance: 'blue coat' },
        { name: 'Omar', appearance: 'green jacket' }, { name: 'Omar', appearance: 'green jacket' },
    ], locations: [{ name: 'Car', visualIdentity: 'yellow hatchback' }], visual: { obsolete: 'retained' } };
    const original = JSON.stringify(metadata);
    const normalized = basicConsistency(metadata);
    assert.deepEqual(normalized.characters, [{ name: 'Omar', appearance: 'green jacket' }]);
    assert.equal(normalized.locations[0].visualIdentity, 'yellow hatchback');
    assert.equal(JSON.stringify(metadata), original);
});
