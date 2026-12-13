const { test } = require('node:test');
const assert = require('node:assert/strict');
const { updateCharacterIdentity, characterId, sceneIdentity } = require('../src/services/characterIdentity');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { createGroqService } = require('../src/services/groqService');
const { applyAnalysisCheckpoint, analysisResume } = require('../src/services/analysisCheckpoint');
const { createImagePromptBuilder } = require('../src/services/imagePrompt');
const { createAgnesService } = require('../src/services/agnesService');
const { applyScenePatch } = require('../src/services/generationState');
const { config, response } = require('./fixtures/analysis');
const { png } = require('./fixtures/image');
const profiles = [
    { name: 'Maya', appearance: '28-year-old Pakistani woman, round face, warm brown skin, long black braided hair, brown eyes, cheek scar, red hoodie, black jeans' },
    { name: 'Omar', appearance: '32-year-old man, square face, olive skin, short curly brown hair, green eyes, trimmed beard, blue jacket' },
    { name: 'Leena', appearance: '25-year-old woman, oval face, fair skin, straight auburn hair, hazel eyes, freckles, green raincoat' },
];
const metadata = () => ({ masterStyle: 'Natural film lighting', characters: structuredClone(profiles),
    locations: [{ name: 'House', visualIdentity: 'Wooden house, red door, broken left window' }, { name: 'Car', visualIdentity: 'Yellow hatchback, silver roof rack' }] });
const makeScene = (n, description, prompt = 'They examine the map in natural light, with a wide composition and a single visible action.') =>
    ({ number: n, description, prompt, promptDirty: false });
const builder = createImagePromptBuilder({ groqFactory: () => { throw new Error('Identity reuse must not issue Groq requests'); } });
async function render(scene, consistency) {
    const original = JSON.stringify(scene), saved = JSON.stringify(consistency);
    const result = await builder(scene, config, consistency);
    let body;
    await createAgnesService({ apiKey: 'offline', intervalMs: 0, fetchImpl: async (_url, options) => {
        body = JSON.parse(options.body);
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } }).generate(result.providerPrompt, config.aspectRatio);
    assert.equal(JSON.stringify(scene), original); assert.equal(JSON.stringify(consistency), saved);
    assert.equal(result.prompt, scene.prompt); assert.ok(body.prompt.length <= 25000);
    assert.equal(body.ratio, config.aspectRatio);
    return body.prompt;
}

test('one character across 15 scenes is extracted in the existing plan once, checkpointed once and reused in real Agnes payloads', async () => {
    const source = { ...metadata(), characters: [profiles[0]], scenes: Array.from({ length: 15 }, (_, i) => ({ sceneNumber: i + 1,
        description: i ? 'She studies a different section of the map inside the House.' : 'Maya enters the House with the map.' })) };
    const g = { config: { ...config, sceneCount: 15, script: `Maya is a ${profiles[0].appearance}. She explores the House and studies the map in fifteen distinct visual steps.` }, scenes: [] };
    const calls = [];
    const groq = createGroqService({ apiKey: 'offline', fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
        calls.push(body.response_format.json_schema.name);
        return response(calls.at(-1) === 'storyboard_plan_v2' ? source : { prompts: Object.fromEntries(data.scenes.map((s) => [
            `scene_${s.sceneNumber}`, { imagePrompt: 'She studies the map at the House in a wide shot with natural lighting, soft shadows and a clear single action.' },
        ])) });
    }, onDiagnostic() {} });
    const analyze = createStoryboardAnalyzer({ groq });
    await analyze(g.config, { onCheckpoint: (checkpoint) => applyAnalysisCheckpoint(g, checkpoint) });
    assert.equal(calls.filter((name) => name === 'storyboard_plan_v2').length, 1);
    assert.equal(calls.length, 4, 'plan plus three prompt batches; no new continuity stages');
    assert.equal(g.consistency.characters.length, 1);
    const canonical = g.consistency.characters[0];
    assert.equal(canonical.id, characterId('Maya'));
    assert.equal(canonical.appearance, profiles[0].appearance);
    assert.equal(canonical.traits.age, '28'); assert.equal(canonical.traits.hairColor, 'black');
    assert.match(canonical.traits.faceShape, /round face/);
    assert.match(canonical.traits.distinctiveFeatures, /cheek scar/);
    assert.match(canonical.traits.defaultClothing, /red hoodie/);
    const restored = JSON.parse(JSON.stringify(g));
    assert.equal(restored.consistency.sceneCharacters.length, 15);
    for (const scene of restored.scenes) {
        const binding = restored.consistency.sceneCharacters.find((b) => b.sceneNumber === scene.number);
        assert.deepEqual(binding.characterIds, [canonical.id]);
        const sent = await render(scene, restored.consistency);
        for (const trait of ['28-year-old Pakistani woman', 'round face', 'warm brown skin', 'long black braided hair', 'brown eyes', 'cheek scar', 'red hoodie', 'black jeans']) assert.ok(sent.includes(trait));
    }
    assert.equal(analysisResume(restored).consistency.characters[0].id, canonical.id);
    const before = JSON.stringify(restored.consistency.characters);
    await analyze(g.config, { resume: analysisResume(restored), onCheckpoint: (checkpoint) => applyAnalysisCheckpoint(restored, checkpoint) });
    assert.equal(calls.length, 4, 'reopening/replaying saved scenes never re-extracts identities');
    assert.equal(JSON.stringify(restored.consistency.characters), before);
});

test('three recurring characters in different combinations have unique valid IDs and only the bound identities reach Agnes', async () => {
    const groups = [['Maya'], ['Omar', 'Leena'], ['Maya', 'Leena'], ['Maya', 'Omar', 'Leena'], ['Omar']];
    const scenes = groups.map((names, i) => makeScene(i + 1, `${names.join(' and ')} examine the map beside the Car at the House.`));
    const consistency = updateCharacterIdentity(metadata(), [], scenes);
    const ids = consistency.characters.map((c) => c.id);
    assert.equal(new Set(ids).size, 3);
    for (const [i, scene] of scenes.entries()) {
        const refs = consistency.sceneCharacters[i].characterIds;
        assert.equal(new Set(refs).size, refs.length);
        assert.deepEqual(refs, consistency.characters.filter((c) => groups[i].includes(c.name)).map((c) => c.id));
        assert.ok(refs.every((id) => ids.includes(id)));
        const sent = await render(scene, consistency);
        for (const character of consistency.characters) assert.equal(sent.includes(`${character.name}:`), groups[i].includes(character.name));
    }
});

test('script outfit/hairstyle/age changes persist across later pronoun scenes without mutating the default identity', async () => {
    const scenes = [makeScene(1, 'Maya studies the map.'), makeScene(2, 'Maya changes into a blue jacket.'),
        makeScene(3, 'She examines the map again.'), makeScene(4, 'Maya is now 38-year-old and has short silver hair.'), makeScene(5, 'She walks towards the horizon.')];
    const consistency = updateCharacterIdentity({ ...metadata(), characters: [profiles[0]] }, [], scenes);
    assert.equal(consistency.characters[0].appearance, profiles[0].appearance);
    for (const scene of scenes.slice(1)) {
        const sent = await render(scene, consistency);
        assert.match(sent, /blue jacket/); assert.doesNotMatch(sent.split('Scene prompt:')[0], /red hoodie/);
        assert.match(sent, /round face/); assert.match(sent, /warm brown skin/);
    }
    const last = await render(scenes[4], consistency);
    assert.match(last, /38 year old Pakistani woman/); assert.match(last, /short silver hair/);
    assert.doesNotMatch(last, /28-year-old|long black braided hair/);
});

test('manual prompt edits invalidate a saved binding, stay authoritative after retry checkpoints and retain old images', async () => {
    const g = { config: { ...config, sceneCount: 1 }, scenes: [] };
    applyAnalysisCheckpoint(g, { count: 1, consistency: metadata(), scenes: [makeScene(1, 'Maya reads the map.', 'Maya reads the map beside the House under natural light.')] });
    const scene = g.scenes[0], binding = JSON.stringify(g.consistency.sceneCharacters);
    scene.image = 'https://example.test/old.png'; scene.imageHistory = [{ image: 'https://example.test/older.png' }];
    applyScenePatch(scene, { prompt: 'Omar now wears a yellow raincoat, clean-shaven face. He waits at the Car.' });
    assert.equal(sceneIdentity(scene, g.consistency), undefined);
    applyAnalysisCheckpoint(g, { count: 1, consistency: { ...metadata(), characters: [{ name: 'Maya', appearance: 'Conflicting new outfit' }] }, scenes: [makeScene(1, 'Stale description')] });
    assert.equal(JSON.stringify(g.consistency.sceneCharacters), binding, 'manual retry may not bless an edit as original generated text');
    assert.equal(sceneIdentity(scene, g.consistency), undefined);
    const sent = await render(scene, g.consistency);
    assert.match(sent, /yellow raincoat/); assert.doesNotMatch(sent, /blue jacket|trimmed beard|Maya:/);
    assert.match(sent, /short curly brown hair/);
    assert.equal(scene.image, 'https://example.test/old.png'); assert.equal(scene.imageHistory.length, 1);
});

test('locked generated identity outranks incidental outfit drift, but a later intentional prompt edit wins', async () => {
    const scene = makeScene(1, 'Maya studies the map.', 'Maya wears a white shirt while studying the map at the House in natural light.');
    const consistency = updateCharacterIdentity(metadata(), [], [scene]);
    const generated = await render(scene, consistency);
    assert.match(generated.split('Scene prompt:')[0], /red hoodie/);
    assert.match(generated, /saved identities take precedence/);
    applyScenePatch(scene, { prompt: 'Maya intentionally changes into a white shirt and short silver hair. She studies the map.' });
    const edited = await render(scene, consistency);
    assert.doesNotMatch(edited, /red hoodie|long black braided hair|saved identities take precedence/);
    assert.match(edited, /round face/); assert.match(edited, /white shirt/);
});

test('recurring locations/objects and character-free scenes keep existing reinforcement', async () => {
    const scenes = [makeScene(1, 'No people. The Car stands beside the House.', 'No people. The Car stands beside the House in natural light.')];
    const consistency = updateCharacterIdentity(metadata(), [], scenes);
    assert.deepEqual(consistency.sceneCharacters[0].characterIds, []);
    const sent = await render(scenes[0], consistency);
    assert.match(sent, /Yellow hatchback/); assert.match(sent, /silver roof rack/);
    assert.match(sent, /red door/); assert.match(sent, /broken left window/);
    assert.doesNotMatch(sent, /Maya:|Omar:|Leena:/);
});

test('legacy/missing/corrupt identity metadata falls back safely and no unknown traits or IDs are invented', async () => {
    const scene = makeScene(1, 'An open landscape.', 'Maya watches the distant hills in natural light.');
    for (const value of [undefined, metadata(), { ...metadata(), characterIdentityVersion: 1, sceneCharacters: [null] },
        { ...metadata(), characterIdentityVersion: 1, sceneCharacters: [{ sceneNumber: 1, characterIds: ['unknown'] }] }]) {
        assert.ok((await render(scene, value)).includes(scene.prompt));
    }
    const plain = updateCharacterIdentity({ characters: [{ name: 'Traveler', appearance: 'red coat' }], locations: [] });
    assert.equal(plain.characters[0].traits.age, ''); assert.equal(plain.characters[0].traits.skinTone, '');
    const duplicate = updateCharacterIdentity({ ...metadata(), characters: [profiles[0], { ...profiles[0] }, profiles[1]] });
    assert.equal(duplicate.characters.length, 2); assert.equal(new Set(duplicate.characters.map((c) => c.id)).size, 2);
});
