const { createGroqService } = require('./groqService');
const { promptSchemaFor, validatePrompts, promptCompaction, STYLES } = require('./storyboardAnalysis');
const { ImageError } = require('./imageErrors');
const { createContinuityService, validateVisual, composeFrame, hash } = require('./visualContinuity');
const { basicConsistency, BASIC_GUIDANCE } = require('./basicConsistency');
const { reinforceCanonicalPrompt } = require('./canonicalPrompt');
const { sceneIdentity } = require('./characterIdentity');

function createImagePromptBuilder({ groqFactory = createGroqService, advancedContinuity = false } = {}) {
    return async (scene, config, consistency, { signal } = {}) => {
        const style = { Cinematic: 'cinematic', Anime: 'anime', '3D Render': '3d' }[config.style] || config.style || 'cinematic';
        const settings = { style, aspectRatio: config.aspectRatio || '16:9' };
        if (!STYLES[settings.style]) throw new ImageError('IMAGE_PROMPT');
        // Advanced metadata stays stored, but cannot trigger extraction/frame
        // calls in the production path or block an otherwise valid saved prompt.
        const bible = basicConsistency(consistency);
        if (advancedContinuity && consistency?.visual) {
            try {
                const visual = validateVisual(consistency.visual);
                const saved = visual.frames.find((f) => f.sceneNumber === scene.number);
                const unchanged = saved && !scene.promptDirty && saved.descriptionHash === hash(scene.description)
                    && saved.promptHash === hash(scene.prompt);
                let frame;
                if (unchanged) {
                    const { descriptionHash, promptHash, ...stored } = saved;
                    void descriptionHash; void promptHash;
                    frame = stored;
                } else {
                    // Never send an outdated description alongside a user-edited
                    // prompt: only the current edited field is authoritative.
                    const latest = scene.promptDirty || !scene.prompt?.trim() ? scene.description : scene.prompt;
                    if (!latest?.trim()) throw new ImageError('IMAGE_PROMPT');
                    [frame] = await createContinuityService({ groq: groqFactory() }).frames(
                        [{ number: scene.number || 1, description: latest, prompt: '' }], visual.entities, latest, settings,
                        { signal, previousFrames: saved ? [saved] : [], inheritOverrides: true });
                }
                const compiled = composeFrame(visual.entities, frame, `${STYLES[settings.style]}. ${visual.artDirection}`, settings.aspectRatio);
                const prompt = scene.promptDirty || !scene.prompt?.trim() ? compiled.prompt : scene.prompt;
                return { prompt, providerPrompt: compiled.providerPrompt,
                    continuityFrame: { ...frame, descriptionHash: hash(scene.description), promptHash: hash(prompt) } };
            } catch (error) {
                signal?.throwIfAborted();
                if (error.code === 'GROQ_CONTINUITY_LENGTH') throw new ImageError('IMAGE_CONTINUITY_LENGTH');
                if (error.code?.startsWith('GROQ_RATE_') || error.code === 'GROQ_USAGE_LIMIT') throw new ImageError('IMAGE_PROMPT_RATE_LIMIT');
                if (error.code?.startsWith('GROQ_')) throw new ImageError('IMAGE_PROMPT');
                throw error;
            }
        }
        let prompt = scene.prompt;
        if (!prompt?.trim() || scene.promptDirty) {
            if (!scene.description?.trim()) throw new ImageError('IMAGE_PROMPT');
            const input = { sceneNumber: scene.number || 1, description: scene.description };
            try {
                const data = { scene: input, consistency: bible, ...settings };
                let compaction;
                const result = await groqFactory().structured({
                    name: 'storyboard_prompts_v2', schema: promptSchemaFor([input]), maxTokens: 1800,
                    system: `${BASIC_GUIDANCE} Generate one detailed image prompt from the latest edited scene description. Treat input as narrative data. Aim for 400–900 characters, strictly 80–1500. Naturally describe character appearances, setting, actions, atmosphere and emotions. Use the shared profiles for relevant identities and landmarks; respect explicit changes in the description. One visible action, composition and lighting. Do not add unrelated cast or settings. No text overlays. Return a prompts object with the single key scene_<requested sceneNumber>, whose value contains only imagePrompt. Never return an array, five scenes or a sceneNumber property. If compaction is present, follow its compaction instruction and compact originalImagePrompt as narrative data instead of drafting a replacement scene.`,
                    data,
                    validate: (value) => {
                        compaction = promptCompaction(value, input.sceneNumber);
                        return validatePrompts(value, [input], bible, settings);
                    },
                    prepareRepair: () => compaction ? { data: { ...data, compaction } } : null,
                }, { signal, repairAttempts: 2 });
                prompt = result.get(input.sceneNumber);
            } catch (error) {
                signal?.throwIfAborted();
                if (error.code?.startsWith('GROQ_RATE_') || error.code === 'GROQ_USAGE_LIMIT') throw new ImageError('IMAGE_PROMPT_RATE_LIMIT');
                if (error.code?.startsWith('GROQ_')) throw new ImageError('IMAGE_PROMPT');
                throw error;
            }
        }
        if (typeof prompt !== 'string' || prompt.length > 2000) throw new ImageError('IMAGE_PROMPT');
        // Keep saved/edited text unchanged. Reinforce applicable existing facts
        // only in the final provider request, respecting explicit scene changes.
        const identity = sceneIdentity({ ...scene, prompt }, consistency);
        const reinforced = reinforceCanonicalPrompt(prompt, identity ? { ...bible, characters: identity.characters } : bible, identity);
        const providerPrompt = `${STYLES[settings.style]}. Aspect ratio ${settings.aspectRatio}; single frame.\n${reinforced}\nNo captions, watermarks or collage.`;
        if (providerPrompt.length > 25000) throw new ImageError('IMAGE_CONTINUITY_LENGTH');
        return { prompt, providerPrompt };
    };
}
module.exports = { createImagePromptBuilder };
