const { test } = require('node:test');
const assert = require('node:assert/strict');
const { config, plan, prompts, response } = require('./fixtures/analysis');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { createGroqService } = require('../src/services/groqService');
const { validateConfig, normalizeScenes, scenePatch } = require('../src/services/generationState');
const { MAX_SCENES } = require('../src/config/generationLimits');
const Project = require('../src/models/Project');
const Scene = require('../src/models/Scene');

function analyzer(count, inspect = () => {}) {
    return createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq: createGroqService({ apiKey: 'mock-only', onDiagnostic: () => {},
        fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body); const data = JSON.parse(body.messages[1].content);
            if (body.response_format.json_schema.name === 'storyboard_plan_v2') { inspect(body, data); return response(plan(count)); }
            assert.ok(data.scenes.length <= 5);
            return response(prompts(data.scenes));
        } }) });
}

for (const count of [1, 2, 8, 20, 30, 50]) test(`manual ${count} scenes reaches review shape in exact order`, async () => {
    const result = await analyzer(count)(({ ...config, sceneCount: count }));
    assert.equal(result.scenes.length, count);
    assert.deepEqual(result.scenes.map((s) => s.number), Array.from({ length: count }, (_, i) => i + 1));
    assert.ok(result.scenes.every((s) => s.prompt && !s.promptDirty));
});

const short = 'Maya opens a folded map beside the observatory window and quietly studies its unfamiliar markings.';
const medium = `${short}\n\nEXT. HILLSIDE - DAWN\nMaya follows a winding path toward a distant tower. A storm breaks and she shelters under an old bridge.\n\nINT. TOWER - NIGHT\nShe climbs the stairs, finds a locked chest, opens it using the map and discovers a luminous compass.`;
const long = Array.from({ length: 30 }, (_, i) => `SCENE ${i + 1}\nMaya travels to outpost ${i + 1}. She examines a distinct chart and follows its clues toward the next destination.`).join('\n\n');
for (const [label, script, chosen] of [['short', short, 1], ['medium', medium, 5], ['long', long, 30]]) test(`Auto ${label} script preserves model-selected variable count ${chosen}`, async () => {
    const result = await analyzer(chosen, (body, data) => {
        assert.equal(data.selection, 'auto');
        assert.equal(data.script, script);
        assert.equal(data.scriptSignals.characters, script.length);
        assert.ok(data.scriptSignals.words > 0);
        assert.match(body.messages[0].content, /pacing and narrative complexity/);
        assert.match(body.messages[0].content, /never split every sentence/);
        assert.ok(!body.messages[0].content.includes('exactly 8'));
    })({ ...config, script, sceneCount: 'auto' });
    assert.equal(result.scenes.length, chosen);
});

test('omitted scene count selects Auto and rejects values outside 1–50 everywhere', async () => {
    const { sceneCount, ...input } = config;
    assert.equal(sceneCount, 2);
    assert.equal((await analyzer(3, (_body, data) => assert.equal(data.selection, 'auto'))(input)).scenes.length, 3);
    assert.equal(MAX_SCENES, 50);
    for (const value of [0, 51, 1.5, true, 'junk']) assert.throws(() => validateConfig({ ...config, sceneCount: value }));
    assert.throws(() => normalizeScenes(plan(51).scenes, 'auto'));
    assert.throws(() => scenePatch({ number: 51 }));
    assert.throws(() => scenePatch({ order: 50 }));
    assert.equal(Project.schema.path('sceneCount').options.max, 50);
    assert.equal(Scene.schema.path('number').options.max, 50);
});

test('unsuitable short script requested as 50 fails actionably rather than reducing the count', async () => {
    let calls = 0;
    const groq = createGroqService({ apiKey: 'mock-only', onDiagnostic: () => {}, fetchImpl: async () => {
        calls++;
        return response(calls === 1 ? plan(1) : { possible: false, scenes: [] });
    } });
    await assert.rejects(createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq })({ ...config, script: short, sceneCount: 50 }), { code: 'GROQ_SCENE_COUNT' });
    assert.equal(calls, 2);
});
