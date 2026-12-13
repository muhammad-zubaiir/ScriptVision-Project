// Exercise the retained legacy compiler explicitly. Production defaults must
// never depend on these extra provider stages; basicPipeline.test.js tests that.
const { createStoryboardAnalyzer } = require('../../src/services/storyboardAnalysis');
const { createContinuityService } = require('../../src/services/visualContinuity');
const { createImagePromptBuilder } = require('../../src/services/imagePrompt');

function createLegacyAnalyzer(options) {
    return createStoryboardAnalyzer({ draftPrompts: false,
        enrichContinuity: createContinuityService({ groq: options.groq }).enrich, ...options });
}
function createLegacyImagePromptBuilder(options = {}) {
    return createImagePromptBuilder({ ...options, advancedContinuity: true });
}
module.exports = { createLegacyAnalyzer, createLegacyImagePromptBuilder };
