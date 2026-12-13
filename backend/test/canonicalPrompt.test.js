const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createImagePromptBuilder } = require('../src/services/imagePrompt');
const { createAgnesService } = require('../src/services/agnesService');
const { applyScenePatch } = require('../src/services/generationState');
const { basicConsistency } = require('../src/services/basicConsistency');
const { config } = require('./fixtures/analysis');
const { png } = require('./fixtures/image');

const maya = { name: 'Maya', appearance: '28-year-old Pakistani woman, warm brown skin, long black braided hair, brown eyes, red hoodie with a white crescent logo, black jeans' };
const omar = { name: 'Omar', appearance: '32-year-old man, olive skin, short curly brown hair, green eyes, trimmed beard, blue jacket, tan trousers' };
const bible = { masterStyle: 'Natural film lighting', characters: [maya, omar], locations: [
    { name: 'House', visualIdentity: 'Wooden house, red door, broken left window, large oak tree' },
    { name: 'Car', visualIdentity: 'Yellow hatchback, dented left fender, silver roof rack' },
] };
const builder = createImagePromptBuilder({ groqFactory: () => { throw new Error('Canonical reinforcement must never call Groq'); } });
async function render(scene, metadata = bible, build = builder) {
    const original = JSON.stringify(scene), savedMetadata = JSON.stringify(metadata);
    const prepared = await build(scene, config, metadata);
    let body;
    const agnes = createAgnesService({ apiKey: 'offline-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        body = JSON.parse(options.body);
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    await agnes.generate(prepared.providerPrompt, config.aspectRatio);
    assert.equal(JSON.stringify(scene), original);
    assert.equal(JSON.stringify(metadata), savedMetadata);
    assert.ok(body.prompt.length <= 25000);
    assert.ok(prepared.prompt.length <= 2000);
    assert.equal(body.ratio, config.aspectRatio);
    return { body, prepared };
}

test('full first scene and later name-only scenes send the same canonical age, nationality, skin, hair, eyes and complete outfit to Agnes', async () => {
    const metadata = { ...bible, characters: [maya] };
    for (let n = 1; n <= 8; n++) {
        const prompt = n === 1 ? `Maya: ${maya.appearance}. She walks into the House carrying a map.`
            : n % 2 ? 'Maya studies the map at the House.' : 'Maya in her red hoodie watches the distant hills.';
        const { body, prepared } = await render({ number: n, prompt, promptDirty: false }, metadata);
        for (const trait of ['28-year-old Pakistani woman', 'warm brown skin', 'long black braided hair', 'brown eyes', 'red hoodie with a white crescent logo', 'black jeans']) {
            assert.ok(body.prompt.includes(trait), `scene ${n} must deliver ${trait} to Agnes`);
        }
        assert.equal(prepared.prompt, prompt, 'reinforcement must not rewrite saved prompt text');
        assert.ok(body.prompt.length < 1500, 'typical reinforced prompts remain compact');
    }
});

test('multiple recurring characters retain their own complete identities across five Agnes requests', async () => {
    for (let n = 1; n <= 5; n++) {
        const { body } = await render({ number: n, prompt: `Maya and Omar study the map beside the Car in scene ${n}.`, promptDirty: false });
        for (const fact of ['Maya: 28-year-old Pakistani woman', 'long black braided hair', 'red hoodie', 'Omar: 32-year-old man', 'short curly brown hair', 'green eyes', 'trimmed beard', 'blue jacket', 'tan trousers']) assert.ok(body.prompt.includes(fact));
    }
    const { body } = await render({ number: 6, prompt: 'Omar opens the Car while studying the map.', promptDirty: false });
    assert.match(body.prompt, /Omar: 32-year-old man/);
    assert.doesNotMatch(body.prompt, /Maya:|red hoodie|black braided hair/);
});

test('edited outfit and hairstyle win while untouched face/age traits survive single-scene regeneration', async () => {
    const scene = { number: 2, description: 'Maya in her original hoodie visits the House.', prompt: 'Maya studies a map.', promptDirty: false,
        image: 'https://example.test/old.png', imageHistory: [{ image: 'https://example.test/older.png' }], revision: 0 };
    applyScenePatch(scene, { prompt: 'Maya now wears a yellow raincoat, short silver hair, blue eyes. She walks by a lake at dawn.' });
    const { body, prepared } = await render(scene);
    assert.ok(body.prompt.includes(scene.prompt));
    assert.equal(prepared.prompt, scene.prompt);
    for (const fact of ['28-year-old Pakistani woman', 'warm brown skin', 'black jeans']) assert.ok(body.prompt.includes(fact));
    assert.doesNotMatch(body.prompt, /red hoodie|white crescent|black braided hair|brown eyes|Wooden house/);
    assert.equal(scene.image, 'https://example.test/old.png');
    assert.equal(scene.imageHistory.length, 1);
});

test('one person outfit override does not replace another person identity or outfit', async () => {
    const { body } = await render({ prompt: 'Maya wears a yellow jacket. Omar waits beside the House.', promptDirty: false });
    assert.doesNotMatch(body.prompt, /red hoodie/);
    assert.match(body.prompt, /Omar: 32-year-old man/);
    assert.match(body.prompt, /blue jacket/);
    assert.match(body.prompt, /long black braided hair/);
});

test('character-free recurring objects and location cues are reinforced without inventing people', async () => {
    const { body } = await render({ prompt: 'No people. The Car stops beside the House under moonlight.', promptDirty: false });
    for (const fact of ['Yellow hatchback', 'dented left fender', 'silver roof rack', 'Wooden house', 'red door', 'broken left window', 'large oak tree']) assert.ok(body.prompt.includes(fact));
    assert.doesNotMatch(body.prompt, /Maya:|Omar:|hoodie|beard/);
    const changed = await render({ prompt: 'The House now has a blue door. No people are visible.', promptDirty: false });
    assert.doesNotMatch(changed.body.prompt, /red door/);
    assert.match(changed.body.prompt, /broken left window/);
});

test('a single-character pronoun can reuse its profile but a removed/absent character or possessive object cannot', async () => {
    const metadata = { ...bible, characters: [maya] };
    assert.match((await render({ prompt: 'She looks across the valley.', promptDirty: false }, metadata)).body.prompt, /28-year-old Pakistani woman/);
    for (const prompt of ["Maya's lantern stands alone on a table.", 'A quiet landscape with no people.', 'Maya is absent; a lantern stands on the table.']) {
        assert.doesNotMatch((await render({ prompt, promptDirty: false }, metadata)).body.prompt, /Canonical visual details|red hoodie/);
    }
});

test('missing metadata is non-blocking and saved profiles work identically after JSON restoration', async () => {
    const scene = { prompt: 'Maya studies a map at the House.', promptDirty: false };
    const a = await render(scene, bible), b = await render(scene, JSON.parse(JSON.stringify(bible)));
    assert.equal(a.body.prompt, b.body.prompt);
    for (const metadata of [null, {}, { characters: null, locations: [] }]) {
        const result = await render(scene, metadata);
        assert.ok(result.body.prompt.includes(scene.prompt));
        assert.doesNotMatch(result.body.prompt, /Canonical visual details/);
    }
    assert.doesNotMatch((await builder(scene, config, undefined)).providerPrompt, /Canonical visual details/);
    assert.deepEqual(basicConsistency(bible).characters, bible.characters);
});

test('saved 2000-character user text remains intact and final Agnes payload stays below its existing limit', async () => {
    const prompt = 'Maya studies the map.'.padEnd(2000, ' ');
    const { body, prepared } = await render({ prompt, promptDirty: false });
    assert.equal(prepared.prompt, prompt);
    assert.ok(body.prompt.includes(prompt));
    assert.ok(body.prompt.length <= 25000);
});

test('dirty description uses the existing single prompt request, then locally reinforces omitted identity facts', async () => {
    let calls = 0;
    const build = createImagePromptBuilder({ groqFactory: () => ({ structured: async (query) => {
        calls++;
        assert.equal(query.name, 'storyboard_prompts_v2');
        assert.deepEqual(query.data.consistency, basicConsistency(bible));
        return query.validate({ prompts: { scene_2: { imagePrompt: 'Maya studies the map beside the House. A wide shot follows the movement in warm light, without captions or text.' } } });
    } }) });
    const { body } = await render({ number: 2, description: 'Maya studies the map beside the House.', promptDirty: true }, bible, build);
    assert.equal(calls, 1);
    assert.match(body.prompt, /red hoodie with a white crescent logo/);
    assert.match(body.prompt, /long black braided hair/);
});

test('explicit skin and facial-hair edits replace only those defaults', async () => {
    const { body } = await render({ prompt: 'Omar has pale skin, clean-shaven face. He studies a map beside the Car.', promptDirty: false });
    assert.match(body.prompt, /pale skin/);
    assert.match(body.prompt, /clean-shaven/);
    assert.match(body.prompt, /short curly brown hair/);
    assert.match(body.prompt, /green eyes/);
    assert.match(body.prompt, /blue jacket/);
    assert.doesNotMatch(body.prompt, /olive skin|trimmed beard/);
});

test('too many applicable canonical facts cannot exceed the existing provider limit or silently truncate edited text', async () => {
    const metadata = { characters: [], locations: [] };
    const names = [];
    for (let n = 0; n < 50; n++) {
        const name = `Person${n}`, place = `Place${n}`;
        names.push(name, place);
        metadata.characters.push({ name, appearance: 'Recognizable features '.repeat(13).trim() });
        metadata.locations.push({ name: place, visualIdentity: 'Established landmarks '.repeat(13).trim() });
    }
    const scene = { prompt: `${names.join(', ')}. A wide group shot.`, promptDirty: false };
    const before = JSON.stringify(scene);
    assert.ok(scene.prompt.length <= 2000);
    await assert.rejects(builder(scene, config, metadata), { code: 'IMAGE_CONTINUITY_LENGTH' });
    assert.equal(JSON.stringify(scene), before);
});

test('negated outfit and facial hair never reappear in the canonical block during regeneration', async () => {
    const prompt = 'Omar has no trimmed beard, his skin is pale. Maya is without her red hoodie. They wait by the House.';
    const { body } = await render({ prompt, promptDirty: false });
    const canonical = body.prompt.split('Scene prompt:')[0];
    assert.doesNotMatch(canonical, /trimmed beard|olive skin|red hoodie/);
    assert.match(canonical, /short curly brown hair/);
    assert.match(canonical, /long black braided hair/);
    assert.ok(body.prompt.includes(prompt));
});
