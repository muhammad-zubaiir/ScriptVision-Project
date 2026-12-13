const { MAX_SCENES } = require('../config/generationLimits');
const { normalizeScenes, problem } = require('./generationState');
const { basicConsistency } = require('./basicConsistency');
const { updateCharacterIdentity } = require('./characterIdentity');

function missingSceneNumbers(g) {
    const count = g.analysisRecovery?.count;
    if (!Number.isInteger(count) || count < 1 || count > MAX_SCENES) return [];
    const ready = new Set((g.scenes || []).map((s) => s.number));
    return Array.from({ length: count }, (_, i) => i + 1).filter((n) => !ready.has(n));
}

// Called inside the existing owner transaction, after session/claim checks.
// Add validated slots only; replayed or resumed output never replaces a saved
// scene, its edits, revision, image or history.
function applyAnalysisCheckpoint(g, input) {
    const count = input?.count;
    const requested = g.config.sceneCount ?? 'auto';
    if (!Number.isInteger(count) || count < 1 || count > MAX_SCENES
        || (requested !== 'auto' && count !== Number(requested))
        || (g.analysisRecovery?.count && count !== g.analysisRecovery.count)) throw problem(400, 'Invalid analysis checkpoint scene count.');
    const planned = new Map((g.analysisRecovery?.plannedScenes || []).map((s) => [s.sceneNumber, s]));
    const ready = new Map((g.scenes || []).map((s) => [s.number, s]));
    if (ready.size !== (g.scenes || []).length || [...ready.keys()].some((n) => !Number.isInteger(n) || n < 1 || n > count)) throw problem(409, 'Saved scene numbers do not match this analysis. Reopen the project before retrying.');
    for (const [field, key] of [['plannedScenes', 'sceneNumber'], ['scenes', 'number']]) {
        const list = input[field] || [];
        if (!Array.isArray(list) || list.length > count) throw problem(400, 'Invalid analysis checkpoint scenes.');
        const seen = new Set();
        for (const entry of list) {
            const n = entry?.[key];
            if (!Number.isInteger(n) || n < 1 || n > count || seen.has(n)) throw problem(400, 'Invalid or duplicate checkpoint scene number.');
            seen.add(n);
            if (typeof entry.description !== 'string' || !entry.description.trim() || entry.description.length > 2000) throw problem(400, 'Invalid checkpoint description.');
            if (field === 'plannedScenes') {
                if (!planned.has(n)) planned.set(n, { sceneNumber: n, description: entry.description });
            } else if (!ready.has(n)) {
                if (typeof entry.prompt !== 'string' || !entry.prompt.trim() || entry.prompt.length > 2000) throw problem(400, 'Checkpoint scenes require a usable prompt.');
                const [scene] = normalizeScenes([{ id: `scene-${n}`, description: entry.description, prompt: entry.prompt }], 'auto');
                ready.set(n, { ...scene, title: `Scene ${n}`, number: n, order: n - 1 });
            }
        }
    }
    g.scenes = [...ready.values()].sort((a, b) => a.number - b.number);
    if (!g.consistency) g.consistency = basicConsistency(input.consistency);
    g.consistency = updateCharacterIdentity(g.consistency, [...planned.values()], g.scenes);
    g.analysisRecovery = { ...g.analysisRecovery, count,
        plannedScenes: [...planned.values()].sort((a, b) => a.sceneNumber - b.sceneNumber) };
    g.analysisRecovery.missingSceneNumbers = missingSceneNumbers(g);
    return g;
}

function analysisResume(g) {
    return g.analysisRecovery ? { ...g.analysisRecovery, scenes: g.scenes || [], consistency: g.consistency } : undefined;
}

function retryWait(g, now = Date.now()) {
    return Math.max(0, new Date(g.analysisRecovery?.retryAt || 0).getTime() - now) || 0;
}

module.exports = { applyAnalysisCheckpoint, missingSceneNumbers, analysisResume, retryWait };
