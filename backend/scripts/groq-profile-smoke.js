// Opt-in diagnostic probe: one continuity-profile request, no database or images.
const path = require('node:path');
const { createGroqService } = require('../src/services/groqService');
const { createContinuityService } = require('../src/services/visualContinuity');
const { AnalysisError, MESSAGES, safeDiagnostic } = require('../src/services/analysisErrors');

const script = 'Maya has black braided hair and wears a red hoodie, blue jeans and white sneakers. '
    + 'The wooden house has a red door, a broken left window and a large oak tree. '
    + 'A yellow hatchback with a dented left fender is parked outside. '
    + 'Maya approaches the house. She pauses beside the car. She examines the broken window. '
    + 'She walks to the red door. She looks back at the oak tree. She returns to the car. She waves at the house.';

async function runProfileSmoke({ apiKey, fetchImpl = globalThis.fetch } = {}) {
    let requests = 0;
    const statusCodes = [], diagnostics = [];
    try {
        const groq = createGroqService({ ...(apiKey === undefined ? {} : { apiKey }), requestAttempts: 1, repairAttempts: 1,
            onDiagnostic: (d) => diagnostics.push(safeDiagnostic(d)), fetchImpl: async (...args) => {
                if (requests >= 1) throw new AnalysisError('GROQ_REQUEST');
                requests++;
                const result = await fetchImpl(...args);
                statusCodes.push(result.status);
                return result;
            } });
        const profiles = await createContinuityService({ groq }).extract(script,
            { style: 'cinematic', aspectRatio: '16:9', sceneCount: 7 }, { signal: AbortSignal.timeout(90000) });
        return { success: true, profilesValid: true, entities: profiles.entities.length, requests, statusCodes, diagnostics, databaseUsed: false };
    } catch (error) {
        return { success: false, code: Object.hasOwn(MESSAGES, error.code) ? error.code : 'PROFILE_SMOKE_FAILED',
            requests, statusCodes, diagnostics, databaseUsed: false };
    }
}

async function main() {
    if (!process.argv.includes('--live')) {
        console.log('No provider request made. After live approval: node scripts/groq-profile-smoke.js --live');
        return;
    }
    require('dotenv').config({ path: path.resolve(__dirname, '../.env.local'), quiet: true });
    require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
    const result = await runProfileSmoke();
    console.log(JSON.stringify(result));
    if (!result.success) process.exitCode = 1;
}
if (require.main === module) main().catch(() => { console.error('PROFILE_SMOKE_FAILED'); process.exitCode = 1; });
module.exports = { runProfileSmoke };
