const { MAX_SCENES } = require('../config/generationLimits');

// Optional guidance, not a second analysis stage. Ignore unusable entries and
// conflicting duplicates rather than making otherwise valid scenes fail.
const text = (value, max) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
function profiles(value, detail, nameMax) {
    const entries = new Map(), conflicts = new Set();
    for (const item of (Array.isArray(value) ? value : []).slice(0, MAX_SCENES)) {
        const name = text(item?.name, nameMax), description = text(item?.[detail], 300);
        if (!name || !description) continue;
        const key = name.toLowerCase();
        if (conflicts.has(key)) continue;
        if (entries.has(key) && entries.get(key)[detail] !== description) {
            entries.delete(key); conflicts.add(key); continue;
        }
        entries.set(key, { name, [detail]: description });
    }
    return [...entries.values()];
}
function basicConsistency(value) {
    return { masterStyle: text(value?.masterStyle, 200),
        characters: profiles(value?.characters, 'appearance', 100),
        // Reuse the established named visual-identity list for locations,
        // recurring vehicles and objects; no new output schema/storage field.
        locations: profiles(value?.locations, 'visualIdentity', 200) };
}
const BASIC_GUIDANCE = 'Use the shared character and named visual-identity profiles as optional defaults for depicted subjects only. Repeat relevant fixed clothing, clothing colors, hairstyle, appearance, architecture and recurring-object details explicitly inside each imagePrompt; do not rely on a name alone. Use neighboring scene descriptions to understand pronouns and the current setting, but never add absent characters, objects or locations. Explicit changes in the current scene take precedence over shared defaults and earlier scenes. Do not restore an old outfit or location after a deliberate change. If profiles or context are absent, continue from the scene description without inventing identities. Character-free scenes must remain character-free.';
module.exports = { basicConsistency, BASIC_GUIDANCE };
