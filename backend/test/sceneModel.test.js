const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const Scene = require('../src/models/Scene');
const Workspace = require('../src/models/Workspace');
const Project = require('../src/models/Project');
const Job = require('../src/models/Job');
const { sceneData } = require('../src/services/sceneData');
const { normalizeScenes, scenePatch, applyScenePatch, publicSession } = require('../src/services/generationState');
const { validatePlan, validatePrompts, planSchema } = require('../src/services/storyboardAnalysis');
const { createImagePromptBuilder } = require('../src/services/imagePrompt');
const { config, plan, prompts } = require('./fixtures/analysis');
const retired = ['characters', 'location', 'mood'];
const clean = (scene) => retired.forEach((key) => assert.equal(Object.hasOwn(scene, key), false, key));
const ids = () => ({ owner: new mongoose.Types.ObjectId(), project: new mongoose.Types.ObjectId() });

test('new scene validation, Mongoose documents and generation snapshots agree without retired fields', async () => {
    const scenes = normalizeScenes([{ description: 'Maya enters a stone observatory with her silver lantern.', prompt: 'Wide shot of Maya in her red coat at the observatory.' }], 1);
    clean(scenes[0]);
    const scene = new Scene({ ...scenes[0], ...ids(), characters: ['ignored'], location: 'ignored', mood: 'ignored' });
    await scene.validate();
    clean(scene.toObject());
    for (const key of retired) assert.equal(Scene.schema.path(key), undefined);
    const generation = { id: 'session', config: { ...config, scriptEncrypted: '' }, scenes };
    const workspace = new Workspace({ owner: scene.owner, generation });
    const project = new Project({ owner: scene.owner, title: 'Test', generation });
    await workspace.validate(); await project.validate();
    clean(workspace.toObject().generation.scenes[0]);
    clean(project.toObject().generation.scenes[0]);
    const job = new Job({ owner: scene.owner, project: scene.project, type: 'image-regeneration', payload: { sceneId: scene.id, revision: 0 } });
    await job.validate();
    assert.deepEqual(Object.keys(job.payload).sort(), ['revision', 'sceneId']);
});

test('legacy scene and session reads omit retired fields without altering stored data or images', async () => {
    const legacy = { _id: new mongoose.Types.ObjectId(), ...ids(), title: 'Old scene', content: 'An old description.', number: 2,
        characters: ['Maya'], location: 'Observatory', mood: 'Curious', prompt: 'Original reviewed prompt',
        image: 'https://example.test/original.png', imageHistory: [{ image: 'https://example.test/older.png' }], revision: 4 };
    const before = structuredClone(legacy);
    const view = sceneData(legacy);
    clean(view); assert.equal(view.description, legacy.content); assert.equal(view.prompt, legacy.prompt);
    assert.equal(view.image, legacy.image); assert.deepEqual(view.imageHistory, legacy.imageHistory);
    assert.deepEqual(structuredClone(legacy), before);
    const generation = { config: { scriptEncrypted: '' }, scenes: [legacy] };
    const session = await publicSession(generation, legacy.owner);
    clean(session.scenes[0]); assert.equal(generation.scenes[0].location, 'Observatory');
    const hydrated = Scene.hydrate(legacy);
    applyScenePatch(hydrated, scenePatch({ prompt: 'Latest edited prompt' }));
    const changes = hydrated.$getChanges();
    for (const key of retired) {
        assert.equal(Object.hasOwn(changes.$set || {}, key), false);
        assert.equal(Object.hasOwn(changes.$unset || {}, key), false);
    }
    assert.equal(hydrated.image, legacy.image);
    assert.equal(hydrated.imageHistory.length, 1);
});

test('scene patches ignore legacy metadata while description and prompt revisions remain safe', () => {
    const patch = scenePatch({ description: 'A new setting and action.', characters: ['ignored'], location: 'ignored', mood: 'ignored' });
    clean(patch);
    const scene = { description: 'Old setting.', prompt: 'Old prompt', promptDirty: false, image: 'https://example.test/old.png', revision: 2 };
    applyScenePatch(scene, patch);
    assert.equal(scene.prompt, ''); assert.equal(scene.promptDirty, true); assert.equal(scene.revision, 3);
    applyScenePatch(scene, scenePatch({ prompt: 'User edits only this prompt.' }));
    assert.equal(scene.description, patch.description); assert.equal(scene.promptDirty, false); assert.equal(scene.revision, 4);
    applyScenePatch(scene, scenePatch({ prompt: scene.prompt }));
    assert.equal(scene.revision, 4, 'saving an unchanged prompt must not invalidate reusable image work');
    assert.equal(scene.image, 'https://example.test/old.png');
    assert.throws(() => normalizeScenes([{ description: 'Valid', number: 2 }], 1), /numbering/);
    assert.throws(() => normalizeScenes([{ description: 'Valid', order: 1 }], 1), /numbering/);
    assert.throws(() => scenePatch({ description: ' ' }), /description/);
    assert.throws(() => scenePatch({ prompt: 'x'.repeat(2001) }), /prompt/);
    assert.deepEqual(scenePatch({ sceneNumber: 2, imagePrompt: 'A valid edited prompt.' }), { number: 2, prompt: 'A valid edited prompt.' });
    assert.throws(() => scenePatch({ prompt: 'One', imagePrompt: 'Another' }), /Conflicting/);
});

test('Groq scene schema contains only sceneNumber and description, with internal profiles retained', () => {
    assert.deepEqual(planSchema.properties.scenes.items.required, ['sceneNumber', 'description']);
    const parsed = validatePlan(plan(), config);
    assert.ok(parsed.consistency.characters.length); assert.ok(parsed.consistency.locations.length);
    assert.deepEqual(Object.keys(parsed.scenes[0]).sort(), ['description', 'sceneNumber']);
    const value = prompts(parsed.scenes);
    value.prompts.forEach((p) => { p.imagePrompt = p.imagePrompt.replaceAll('Maya', 'the traveler').replaceAll('Observatory', 'the stone building'); });
    assert.equal(validatePrompts(value, parsed.scenes, parsed.consistency, config).size, 2, 'natural descriptions do not require exact name substrings');
});

test('description-only prompt rebuilding receives shared profiles and preserves manual prompt priority', async () => {
    let calls = 0;
    const bible = plan(); delete bible.scenes;
    const builder = createImagePromptBuilder({ groqFactory: () => ({ structured: async (query) => {
        calls++;
        assert.deepEqual(query.data.scene, { sceneNumber: 1, description: 'Maya explores the Observatory in her red coat.' });
        assert.deepEqual(query.data.consistency, bible);
        return query.validate(prompts([query.data.scene]));
    } }) });
    const scene = { number: 1, description: 'Maya explores the Observatory in her red coat.', promptDirty: true };
    const result = await builder(scene, config, bible);
    assert.match(result.providerPrompt, /red wool coat/); assert.match(result.providerPrompt, /brass telescope/);
    const edited = await builder({ ...scene, promptDirty: false, prompt: 'Maya has intentionally changed to a blue coat inside the Observatory.' }, config, bible);
    assert.equal(calls, 1); assert.match(edited.prompt, /blue coat/);
    assert.ok(edited.providerPrompt.includes(edited.prompt));
    assert.doesNotMatch(edited.providerPrompt, /red wool coat/);
});

test('internal continuity selection does not confuse short character names with ordinary words', async () => {
    const builder = createImagePromptBuilder();
    const result = await builder({ prompt: 'A banner hangs above the quiet observatory.', promptDirty: false }, config,
        { masterStyle: 'Cinematic', characters: [{ name: 'Ann', appearance: 'Distinct green hat' }], locations: [] });
    assert.ok(!result.providerPrompt.includes('Distinct green hat'));
});
