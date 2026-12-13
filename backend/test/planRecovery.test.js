const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createGroqService } = require('../src/services/groqService');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { config, plan, prompts, response } = require('./fixtures/analysis');

function setup(count, initial, repair) {
    const requests = [];
    const source = plan(count);
    source.scenes.forEach((s) => { s.description = `Maya examines chart ${s.sceneNumber} in chronological order.`; });
    const groq = createGroqService({ apiKey: 'test-only', onDiagnostic: () => {}, requestAttempts: 1,
        fetchImpl: async (_url, options) => {
            const body = JSON.parse(options.body); const data = JSON.parse(body.messages[1].content);
            const name = body.response_format.json_schema.name;
            requests.push({ name, data, body });
            if (name === 'storyboard_plan_v2') return response(initial(structuredClone(source)));
            if (name === 'storyboard_plan_recovery_v2') return response(repair(data, source));
            return response(prompts(data.scenes));
        } });
    return { analyze: createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq }), requests, source };
}

test('manual 20/18 mismatch repairs only slots 19 and 20, retaining scenes and profiles', async () => {
    const h = setup(20, (p) => ({ ...p, scenes: p.scenes.slice(0, 18) }), (data, source) => {
        assert.deepEqual(data.requestedSceneNumbers, [19, 20]);
        assert.deepEqual(data.acceptedScenes, source.scenes.slice(0, 18));
        assert.deepEqual(data.consistency.characters, source.characters);
        assert.equal(data.script, config.script);
        return { possible: true, scenes: source.scenes.slice(18) };
    });
    const result = await h.analyze({ ...config, sceneCount: 20 });
    assert.equal(result.scenes.length, 20);
    assert.deepEqual(result.scenes.map((s) => s.description), h.source.scenes.map((s) => s.description));
    assert.equal(h.requests.filter((r) => r.name === 'storyboard_plan_v2').length, 1);
    assert.equal(h.requests.filter((r) => r.name === 'storyboard_plan_recovery_v2').length, 1);
});

test('invalid fields and duplicate numbers recover without overwriting valid neighbors', async () => {
    const h = setup(5, (p) => { p.scenes[1].description = ''; p.scenes[3].sceneNumber = 3; return p; }, (data, source) => {
        assert.deepEqual(data.requestedSceneNumbers, [2, 3, 4]);
        assert.deepEqual(data.acceptedScenes.map((s) => s.sceneNumber), [1, 5]);
        return { possible: true, scenes: source.scenes.filter((s) => data.requestedSceneNumbers.includes(s.sceneNumber)).reverse() };
    });
    assert.deepEqual((await h.analyze({ ...config, sceneCount: 5 })).scenes.map((s) => s.number), [1, 2, 3, 4, 5]);
});

test('partial repair retains its valid scenes for the second bounded round', async () => {
    let rounds = 0;
    const h = setup(5, (p) => ({ ...p, scenes: p.scenes.slice(0, 3) }), (data, source) => {
        rounds++;
        assert.deepEqual(data.requestedSceneNumbers, rounds === 1 ? [4, 5] : [5]);
        return { possible: true, scenes: [source.scenes[rounds === 1 ? 3 : 4]] };
    });
    assert.equal((await h.analyze({ ...config, sceneCount: 5 })).scenes.length, 5);
    assert.equal(rounds, 2);
});

for (const possible of [true, false]) test(`unfillable plan fails actionably (${possible ? 'exhaustion' : 'provider decline'})`, async () => {
    const h = setup(20, (p) => ({ ...p, scenes: p.scenes.slice(0, 18) }), () => ({ possible, scenes: [] }));
    await assert.rejects(h.analyze({ ...config, sceneCount: 20 }), (error) =>
        error.code === 'GROQ_SCENE_COUNT' && /Auto Scenes/.test(error.message) && /visual events/.test(error.message));
    assert.equal(h.requests.length, possible ? 4 : 2); // final round repairs each remaining slot independently
});

test('cancellation during planning recovery prevents prompt generation', async () => {
    const controller = new AbortController();
    const h = setup(5, (p) => ({ ...p, scenes: p.scenes.slice(0, 4) }), (_data, source) => {
        controller.abort();
        return { possible: true, scenes: [source.scenes[4]] };
    });
    await assert.rejects(h.analyze({ ...config, sceneCount: 5 }, { signal: controller.signal }), { name: 'AbortError' });
    assert.equal(h.requests.length, 2);
});
