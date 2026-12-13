const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService } = require('../src/services/groqService');
const { createStoryboardAnalyzer, validatePrompts } = require('../src/services/storyboardAnalysis');
const { createImagePromptBuilder } = require('../src/services/imagePrompt');
const { createAgnesService } = require('../src/services/agnesService');
const { config, plan, prompts, response } = require('./fixtures/analysis');
const { png } = require('./fixtures/image');

const essential = 'Maya with dark braided hair wears a red wool coat and carries a silver lantern. Inside the stone Observatory, she turns the brass telescope beside curved windows.';
const compact = `${essential} A wide shot uses blue dusk and warm amber lighting.`;
const oversized = `${essential} ${'Soft cinematic lighting with carefully composed framing. '.repeat(40)}`.slice(0, 1672);
const keyed = (scenes) => ({ prompts: Object.fromEntries(prompts(scenes).prompts.map((p) => [`scene_${p.sceneNumber}`, { imagePrompt: p.imagePrompt }])) });
function harness(handler) {
    const calls = [];
    const groq = createGroqService({ apiKey: 'offline-only', requestAttempts: 1, onDiagnostic: () => {},
        fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body), data = JSON.parse(body.messages[1].content);
            calls.push({ body, data });
            return response(handler(body.response_format.json_schema.name, data));
        } });
    return { groq, calls };
}
function assertCompaction(data) {
    assert.equal(data.originalImagePrompt, oversized);
    assert.equal(data.maxCharacters, 1500);
    assert.match(data.instruction, /clothing and colors/);
    assert.match(data.instruction, /location landmarks/);
    assert.match(data.instruction, /scene action/);
    assert.match(data.instruction, /Never blindly truncate/);
}

test('1672-character generated prompt is compacted alone; valid prompts and scene order are retained through Agnes', async () => {
    const source = plan(5), initial = keyed(source.scenes);
    initial.prompts.scene_3.imagePrompt = oversized;
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return source;
        if (!data.recovery) return initial;
        assert.deepEqual(data.scenes.map((s) => s.sceneNumber), [3]);
        assertCompaction(data.recovery.compaction);
        return { prompts: { scene_3: { imagePrompt: compact } } };
    });
    const result = await createStoryboardAnalyzer({ groq: h.groq })({ ...config, sceneCount: 5 });
    assert.equal(h.calls.length, 3);
    assert.deepEqual(result.scenes.map((s) => s.number), [1, 2, 3, 4, 5]);
    for (const n of [1, 2, 4, 5]) {
        const expected = validatePrompts({ prompts: { [`scene_${n}`]: initial.prompts[`scene_${n}`] } }, [source.scenes[n - 1]], source, config);
        assert.equal(result.scenes[n - 1].prompt, expected.get(n));
    }
    let requests = 0;
    const agnes = createAgnesService({ apiKey: 'offline-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body); requests++;
        assert.ok(body.prompt.includes(essential));
        assert.ok(body.prompt.length <= 25000);
        assert.equal(body.ratio, config.aspectRatio);
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    const prepared = await createImagePromptBuilder({ groqFactory: () => { throw new Error('No extra Groq call'); } })(result.scenes[2], config, result.consistency);
    assert.ok(prepared.prompt.length <= 2000);
    await agnes.generate(prepared.providerPrompt, config.aspectRatio);
    assert.equal(requests, 1);
});

test('already-valid generated batches do not request compaction', async () => {
    const h = harness((name, data) => name === 'storyboard_plan_v2' ? plan() : keyed(data.scenes));
    await createStoryboardAnalyzer({ groq: h.groq })(config);
    assert.equal(h.calls.length, 2);
    assert.ok(h.calls.every(({ data }) => !data.recovery && !data.compaction));
});

test('existing generated and edited length boundaries remain compatible through provider framing', async () => {
    const input = plan(1).scenes;
    const details = compact.padEnd(1500, ' ');
    const validated = validatePrompts({ prompts: { scene_1: { imagePrompt: details } } }, input, plan(), config);
    assert.ok(validated.get(1).length <= 2000);
    assert.throws(() => validatePrompts({ prompts: { scene_1: { imagePrompt: details + 'x' } } }, input, plan(), config),
        (error) => error.diagnostic.reason === 'TEXT_LENGTH' && error.diagnostic.max === 1500);
    const edited = essential.padEnd(2000, '.');
    const prepared = await createImagePromptBuilder({ groqFactory: () => { throw new Error('No user prompt rewriting'); } })(
        { number: 1, prompt: edited, promptDirty: false }, config, plan());
    assert.equal(prepared.prompt, edited);
    assert.ok(prepared.providerPrompt.includes(edited));
    assert.ok(prepared.providerPrompt.length <= 25000);
});

test('dirty description prompt rebuilding compacts oversized generated text in one bounded repair', async () => {
    const h = harness((_name, data) => {
        if (!data.compaction) return { prompts: { scene_1: { imagePrompt: oversized } } };
        assertCompaction(data.compaction);
        assert.equal(data.scene.description, essential);
        return { prompts: { scene_1: { imagePrompt: compact } } };
    });
    const prepared = await createImagePromptBuilder({ groqFactory: () => h.groq })(
        { number: 1, description: essential, prompt: 'outdated', promptDirty: true }, config, plan());
    assert.equal(h.calls.length, 2);
    assert.ok(prepared.providerPrompt.includes(essential));
    assert.ok(prepared.prompt.length <= 2000);
});

test('1672-character user-edited prompt reaches Agnes unchanged without a Groq call', async () => {
    const builder = createImagePromptBuilder({ groqFactory: () => { throw new Error('User edits must not be rewritten'); } });
    const scene = { number: 1, description: 'Older description', prompt: oversized, promptDirty: false };
    const prepared = await builder(scene, config, plan());
    assert.equal(prepared.prompt, oversized);
    let sent;
    const agnes = createAgnesService({ apiKey: 'offline-only', intervalMs: 0, fetchImpl: async (_url, options) => {
        sent = JSON.parse(options.body).prompt;
        return Response.json({ data: [{ b64_json: png.toString('base64') }] });
    } });
    await agnes.generate(prepared.providerPrompt, config.aspectRatio);
    assert.ok(sent.includes(oversized));
    assert.equal(scene.prompt, oversized);
    await assert.rejects(builder({ ...scene, prompt: 'x'.repeat(2001) }, config, plan()), { code: 'IMAGE_PROMPT' });
});

test('failed generated compaction stays strict and stops after two scoped recovery attempts', async () => {
    const h = harness((name, data) => {
        if (name === 'storyboard_plan_v2') return plan(1);
        if (data.recovery) assertCompaction(data.recovery.compaction);
        return { prompts: { scene_1: { imagePrompt: oversized } } };
    });
    await assert.rejects(createStoryboardAnalyzer({ groq: h.groq })({ ...config, sceneCount: 1 }),
        (error) => error.code === 'GROQ_INVALID_OUTPUT' && error.diagnostic.reason === 'TEXT_LENGTH' && error.diagnostic.max === 1500);
    assert.equal(h.calls.length, 4); // plan + initial prompt + two scoped repairs
});

test('dirty generated prompt compaction also stops rather than accepting oversized output', async () => {
    const h = harness(() => ({ prompts: { scene_1: { imagePrompt: oversized } } }));
    await assert.rejects(createImagePromptBuilder({ groqFactory: () => h.groq })(
        { number: 1, description: essential, prompt: '', promptDirty: true }, config, plan()), { code: 'IMAGE_PROMPT' });
    assert.equal(h.calls.length, 2);
});
