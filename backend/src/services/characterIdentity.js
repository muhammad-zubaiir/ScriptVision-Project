const { createHash } = require('node:crypto');
const { basicConsistency } = require('./basicConsistency');
const { facts, tags, references, appearanceOverrides, appearanceWithOverrides } = require('./canonicalPrompt');
const { MAX_SCENES } = require('../config/generationLimits');
const digest = (value) => createHash('sha256').update(String(value || '')).digest('hex');
const characterId = (name) => `character-${digest(name.normalize('NFKC').trim().toLowerCase()).slice(0, 16)}`;

function traits(appearance) {
    const parts = facts(appearance);
    const select = (pattern) => parts.filter((p) => pattern.test(p)).join('; ');
    // Values are copied from the saved appearance, never filled with guessed
    // ages, nationalities or features. Unknown fields remain empty.
    return { age: appearance.match(/\b(\d{1,3})[- ]years?[- ]old\b/i)?.[1] || '',
        faceShape: select(/\b(?:round|oval|square|angular|heart[- ]shaped|diamond[- ]shaped)\s+face\b|\bface shape\b/i),
        skinTone: select(/\bskin|\bcomplexion\b/i),
        hairstyle: select(/\bhair|\bbraid|\bbald\b/i),
        hairColor: select(/\bhair/i).match(/\b(?:black|brown|blond|blonde|auburn|red|silver|grey|gray|white)\b/i)?.[0] || '',
        eyes: select(/\beyes?\b/i), facialHair: select(/\bbeard|\bmoustache|\bmustache|\bshaven\b/i),
        distinctiveFeatures: select(/\bscar|\bfreckle|\bbirthmark|\btattoo|\bdimple\b/i),
        defaultClothing: parts.filter((p) => tags(p).some((key) => ['top', 'bottom', 'shoes', 'headwear'].includes(key))).join('; ') };
}

function presentNames(text, profiles, previous = []) {
    if (/\b(?:no|without)\s+(?:people|humans?|characters?|persons?)\b|\bcharacter[- ]free\b/i.test(text)) return [];
    const names = [...new Set(references(text, profiles.map((p) => ({ ...p, character: true }))).map((m) => m.entry.name))];
    if (names.length) return names;
    if (/\b(?:they|them|together)\b/i.test(text)) return previous;
    if (/\b(?:she|he|herself|himself)\b/i.test(text)) return previous.length === 1 ? previous : profiles.length === 1 ? [profiles[0].name] : [];
    return [];
}

function updateCharacterIdentity(consistency, plannedScenes = [], readyScenes = []) {
    if (!consistency || typeof consistency !== 'object') return consistency;
    try {
        const base = basicConsistency(consistency);
        const characters = base.characters.map((p) => {
            const id = characterId(p.name);
            const saved = consistency.characterIdentityVersion === 1 && consistency.characters?.find((c) => c.id === id && c.appearance === p.appearance);
            return saved || { ...p, id, traits: traits(p.appearance) };
        });
        const byNumber = new Map();
        for (const scene of [...plannedScenes, ...readyScenes]) {
            const number = scene.number ?? scene.sceneNumber;
            if (Number.isInteger(number) && number >= 1 && number <= MAX_SCENES) byNumber.set(number, scene);
        }
        const oldBindings = Array.isArray(consistency.sceneCharacters) ? consistency.sceneCharacters : [];
        const sceneCharacters = [];
        const readyNumbers = new Set(readyScenes.map((s) => s.number));
        const variations = new Map();
        let previous = [];
        for (const [sceneNumber, scene] of [...byNumber].sort((a, b) => a[0] - b[0])) {
            const descriptionHash = digest(scene.description), promptHash = digest(scene.prompt);
            const saved = oldBindings.find((b) => b?.sceneNumber === sceneNumber
                && ((b.descriptionHash === descriptionHash && b.promptHash === promptHash) || (readyNumbers.has(sceneNumber) && b.promptHash !== digest('')))
                && Array.isArray(b.characterIds) && new Set(b.characterIds).size === b.characterIds.length && b.characterIds.every((id) => characters.some((c) => c.id === id)));
            const names = saved ? characters.filter((c) => saved.characterIds.includes(c.id)).map((c) => c.name)
                : presentNames(scene.description || scene.prompt || '', characters, previous);
            const characterIds = characters.filter((c) => names.includes(c.name)).map((c) => c.id);
            const overrides = {};
            const mentions = references(scene.description || '', characters.map((c) => ({ ...c, character: true })));
            for (const character of characters.filter((c) => characterIds.includes(c.id))) {
                const matches = mentions.filter((m) => m.entry.id === character.id);
                const scope = matches.length ? matches.map((m) => (scene.description || '').slice(m.end, mentions.find((n) => n.start > m.start)?.start)).join('; ')
                    : names.length === 1 ? scene.description || '' : '';
                const prior = variations.get(character.id) || {};
                const changes = saved?.overrides?.[character.id] || { ...prior, ...appearanceOverrides(appearanceWithOverrides(character.appearance, prior), scope) };
                variations.set(character.id, changes);
                if (Object.keys(changes).length) overrides[character.id] = changes;
            }
            sceneCharacters.push(saved || { sceneNumber, characterIds, descriptionHash, promptHash, ...(Object.keys(overrides).length ? { overrides } : {}) });
            previous = names;
        }
        return { ...consistency, characters, characterIdentityVersion: 1, sceneCharacters };
    } catch { return consistency; } // Optional metadata cannot make analysis fail.
}

function sceneIdentity(scene, consistency) {
    try {
        if (consistency?.characterIdentityVersion !== 1 || !Array.isArray(consistency.sceneCharacters)) return undefined;
        const binding = consistency.sceneCharacters.find((b) => b.sceneNumber === (scene.number || 1));
        if (!binding || binding.descriptionHash !== digest(scene.description) || binding.promptHash !== digest(scene.prompt)
            || !Array.isArray(binding.characterIds) || new Set(binding.characterIds).size !== binding.characterIds.length) return undefined;
        const profiles = basicConsistency(consistency).characters;
        const selected = profiles.filter((c) => binding.characterIds.includes(characterId(c.name)));
        if (selected.length !== binding.characterIds.length) return undefined;
        if (!selected.length && !/\b(?:no|without)\s+(?:people|humans?|characters?|persons?)\b|\bcharacter[- ]free\b/i.test(scene.description || '')) return undefined;
        return { characterNames: selected.map((c) => c.name), identityText: scene.description || scene.prompt,
            characters: selected.map((c) => ({ ...c, appearance: appearanceWithOverrides(c.appearance, binding.overrides?.[characterId(c.name)]) })) };
    } catch { return undefined; }
}

function preserveCharacterIdentity(existing, incoming) {
    return existing?.characterIdentityVersion === 1
        ? { ...incoming, ...existing, ...(incoming.visual ? { visual: incoming.visual } : {}) }
        : { ...existing, ...incoming };
}

module.exports = { updateCharacterIdentity, sceneIdentity, characterId, preserveCharacterIdentity };
