// Explicit, controlled provider test. No MongoDB connection and no private script.
// This legacy two-request smoke covers planning/prompts, not the additional continuity compiler.
// At most two provider requests: one plan and one two-scene prompt batch.
const path = require('node:path');
const { createGroqService } = require('../src/services/groqService');
const { createStoryboardAnalyzer } = require('../src/services/storyboardAnalysis');
const { AnalysisError, MESSAGES, safeDiagnostic } = require('../src/services/analysisErrors');

async function runSmoke({ fetchImpl = globalThis.fetch, apiKey, onDiagnostic } = {}) {
    let requests = 0;
    let sceneAnalysisValid = false;
    let imagePromptsValid = false;
    const statusCodes = [];
    try {
        const groq = createGroqService({ ...(apiKey === undefined ? {} : { apiKey }), onDiagnostic,
            requestAttempts: 1, repairAttempts: 1,
            fetchImpl: async (...args) => {
                // Enforce the approval budget even if batching/repair changes later.
                if (requests >= 2) throw new AnalysisError('GROQ_REQUEST');
                requests++;
                const result = await fetchImpl(...args);
                statusCodes.push(result.status);
                return result;
            },
        });
        const analyze = createStoryboardAnalyzer({ draftPrompts: true, enrichContinuity: async (result) => result, groq, promptRecoveryAttempts: 0, planRecoveryAttempts: 0 });
        const result = await analyze({ name: 'Controlled two-scene smoke test', sceneCount: 2, style: 'cinematic', aspectRatio: '16:9',
            script: 'Maya, wearing a red coat and carrying a silver lantern, reaches an old observatory at dusk. Inside the observatory, Maya raises the same lantern beside a brass telescope and discovers a folded star map.',
        }, { signal: AbortSignal.timeout(180000), onProgress: async (progress) => {
            if (progress >= 40) sceneAnalysisValid = true;
            if (progress >= 90) imagePromptsValid = true;
        } });
        return { success: true, model: result.analysis.model, scenes: result.scenes.length,
            promptsValid: result.scenes.every((s) => s.prompt.length >= 80), requests, statusCodes, databaseUsed: false };
    } catch (error) {
        const code = Object.hasOwn(MESSAGES, error.code) ? error.code : 'LIVE_SMOKE_FAILED';
        return { success: false, code, ...(error.diagnostic ? { diagnostic: safeDiagnostic(error.diagnostic) } : {}),
            sceneAnalysisValid, imagePromptsValid, requests, statusCodes, databaseUsed: false };
    }
}

async function main() {
    if (!process.argv.includes('--live')) {
        console.log('No Groq request made. After approving a live test, run: npm run smoke:groq -- --live');
        return;
    }
    require('dotenv').config({ path: path.resolve(__dirname, '../.env.local'), quiet: true });
    require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
    const result = await runSmoke();
    console.log(JSON.stringify(result));
    if (!result.success) process.exitCode = 1;
}
if (require.main === module) main().catch(() => { console.error('LIVE_SMOKE_FAILED'); process.exitCode = 1; });
module.exports = { runSmoke };
