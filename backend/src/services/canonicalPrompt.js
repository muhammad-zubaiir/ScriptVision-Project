const { ImageError } = require('./imageErrors');

// Free-text guidance from existing basic profiles; no extraction request,
// strict continuity schema, or new persisted scene fields.
const TRAITS = [
    ['hair', /\bhair(?:style)?\b|\bbraid(?:ed|s)?\b|\bbald\b/i],
    ['eyes', /\beyes?\b/i],
    ['facialHair', /\bbeard|\bmoustache|\bmustache|\bshaven\b/i],
    ['skin', /\bskin\b|\bcomplexion\b/i],
    ['age', /\byears?[- ]old\b|\bage[d]?\b|\byoung adult\b|\belderly\b|\bteenager\b/i],
    ['top', /\b(?:hoodie|raincoat|coat|jacket|shirt|t-shirt|sweater|dress|robe|suit|tunic)\b/i],
    ['bottom', /\b(?:jeans|trousers|pants|skirt|shorts)\b/i],
    ['shoes', /\b(?:boots|shoes|sneakers|sandals)\b/i],
    ['headwear', /\b(?:hat|cap|turban|headscarf|hijab|helmet)\b/i],
    ['door', /\bdoor\b/i], ['window', /\bwindow[s]?\b/i],
    ['vehicle', /\b(?:hatchback|sedan|car|truck|van|motorcycle)\b/i],
    ['time', /\b(?:dawn|dusk|morning|afternoon|evening|night|midday|sunset|sunrise)\b/i],
    ['weather', /\b(?:rain|raining|snow|snowing|sunny|fog|foggy|storm|stormy)\b/i],
];
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (value) => value.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
const tags = (value) => TRAITS.filter(([, pattern]) => pattern.test(value)).map(([key]) => key);
const DESCRIPTORS = new Set(('black brown blue green grey gray white red yellow orange purple pink silver gold blond blonde auburn chestnut olive tan fair pale dark light warm deep navy teal beige maroon burgundy turquoise scarlet crimson violet indigo bronze ginger hazel ' +
    'short long medium straight curly wavy braided bald down loose tied ponytail bun shaved clean trimmed full thick thin young adult elderly teenage old wool cotton leather denim wooden metal').split(' '));
function claimTokens(value, category) {
    const pattern = TRAITS.find(([key]) => key === category)[1];
    const result = [];
    for (const match of value.matchAll(new RegExp(pattern.source, 'gi'))) {
        const before = value.slice(0, match.index);
        // A preceding different trait is a boundary: skin color must not be
        // interpreted as hair color when prose omitted a comma.
        let boundary = 0;
        for (const [key, other] of TRAITS) if (key !== category) {
            for (const previous of before.matchAll(new RegExp(other.source, 'gi'))) boundary = Math.max(boundary, previous.index + previous[0].length);
        }
        const prefix = words(before.slice(boundary)).slice(-4);
        result.push(...prefix.filter((word) => DESCRIPTORS.has(word) || /^\d+$/.test(word)), ...words(match[0]));
        const after = value.slice(match.index + match[0].length);
        const predicate = after.match(/^\s+(?:(?:is|are|now|remains?|looks?|becomes?|painted|colored)\s+)+([\p{L} ]+)/iu);
        if (predicate) result.push(...words(predicate[1]).slice(0, 3).filter((word) => DESCRIPTORS.has(word)));
        if (category === 'hair') result.push(...words(value.slice(match.index + match[0].length, match.index + match[0].length + 12)).filter((word) => ['down', 'loose', 'tied'].includes(word)));
    }
    return result;
}
function facts(value) {
    // Split common prose lists, retaining each complete fact rather than
    // truncating profile text or inventing missing age/nationality/features.
    return value.split(/[,;]|\.(?:\s|$)|\s+(?:and|with)\s+(?=(?:[\p{L}\p{N}-]+\s+){0,4}(?:hair|eyes|skin|beard|hoodie|coat|jacket|shirt|jeans|boots|shoes|hat)\b)/iu)
        .map((part) => part.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function appearanceOverrides(appearance, description) {
    const changes = {};
    for (const [key, pattern] of TRAITS.slice(0, 9)) {
        const existing = new Set(claimTokens(appearance, key));
        const current = claimTokens(description, key);
        const removed = new RegExp(`\\b(?:no|without|remove[ds]?|removing)\\s+(?:[\\p{L}-]+\\s+){0,4}(?:${pattern.source})`, 'iu').test(description);
        if (current.length && (removed || current.some((word) => !existing.has(word)))) {
            const value = `${removed ? 'no ' : ''}${[...new Set(current)].join(' ')}`;
            if (value.length <= 100) changes[key] = value;
        }
    }
    return changes;
}

function appearanceWithOverrides(appearance, overrides = {}) {
    const { age, ...other } = overrides;
    const source = age ? appearance.replace(/\b\d{1,3}[- ]years?[- ]old\b/i, age) : appearance;
    return [...facts(source).filter((fact) => !tags(fact).some((key) => Object.hasOwn(other, key))), ...Object.values(other),
        ...(age && source === appearance ? [age] : [])].join('; ');
}

function references(prompt, entries) {
    const found = [];
    for (const entry of entries) {
        const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escape(entry.name)}(?![\\p{L}\\p{N}])`, 'giu');
        for (const match of prompt.matchAll(pattern)) {
            const after = prompt.slice(match.index + match[0].length);
            const before = prompt.slice(Math.max(0, match.index - 15), match.index);
            // Ownership of an object does not put its owner in the frame.
            if (entry.character && (/^['’]s\s+(?!(?:face|hair|eyes|skin|beard|outfit)\b)/i.test(after)
                || /\bwithout\s*$/i.test(before) || /^\s+(?:is\s+)?(?:absent|offscreen|not visible)\b/i.test(after))) continue;
            found.push({ entry, start: match.index, end: match.index + match[0].length });
        }
    }
    return found.sort((a, b) => a.start - b.start);
}

function reinforceCanonicalPrompt(prompt, bible, { characterNames, identityText = prompt } = {}) {
    const noPeople = /\b(?:no|without)\s+(?:people|humans?|characters?|persons?)\b|\bcharacter[- ]free\b/i.test(prompt);
    const entries = [
        ...(!noPeople ? bible.characters.filter((c) => !characterNames || characterNames.includes(c.name)).map((c) => ({ name: c.name, detail: c.appearance, character: true })) : []),
        ...bible.locations.map((l) => ({ name: l.name, detail: l.visualIdentity, character: false })),
    ];
    const mentions = references(prompt, entries);
    for (const entry of entries) if (entry.character && characterNames?.includes(entry.name) && !mentions.some((m) => m.entry === entry)) {
        mentions.push({ entry, start: 0, end: 0 });
    }
    mentions.sort((a, b) => a.start - b.start);
    // Pronouns are safe only for a single available character. Never infer a
    // cast from an old description when an edited prompt removed the subject.
    if (!noPeople && bible.characters.length === 1 && !mentions.some((m) => m.entry.character)
        && /\b(?:she|he|herself|himself)\b/i.test(prompt)) {
        const c = bible.characters[0];
        mentions.push({ entry: { name: c.name, detail: c.appearance, character: true }, start: 0, end: 0 });
        mentions.sort((a, b) => a.start - b.start);
    }
    const blocks = [];
    for (const entry of entries) {
        const slots = mentions.filter((m) => m.entry.name === entry.name && m.entry.character === entry.character);
        if (!slots.length) continue;
        const identityMentions = identityText === prompt ? mentions : references(identityText, entries);
        const identitySlots = identityMentions.filter((m) => m.entry.name === entry.name && m.entry.character === entry.character);
        const scope = identitySlots.length ? identitySlots.map((m) => identityText.slice(m.end, identityMentions.find((next) => next.start > m.start)?.start ?? identityText.length)).join('; ')
            : characterNames?.includes(entry.name) ? identityText : '';
        const currentFacts = facts(scope);
        const retained = facts(entry.detail).filter((fact) => {
            const categories = tags(fact);
            // An explicit current trait replaces its old default, while absent
            // traits (e.g. eyes/age on an outfit edit) are still reinforced.
            const specified = currentFacts.filter((part) => tags(part).some((key) => categories.includes(key)));
            return !specified.length || specified.every((part) => {
                // Restrict comparison to the trait phrase, not scene actions.
                // Negation removes a default even when it quotes that default.
                if (categories.some((key) => new RegExp(`\\b(?:no|without|remove[ds]?|removing)\\s+(?:[\\p{L}-]+\\s+){0,4}(?:${TRAITS.find(([name]) => name === key)[1].source})`, 'iu').test(part))) return false;
                if (part.toLowerCase().includes(fact.toLowerCase())) return true;
                return categories.every((key) => {
                    const canonicalWords = new Set(claimTokens(fact, key));
                    return claimTokens(part, key).every((word) => canonicalWords.has(word));
                });
            });
        });
        if (retained.length) blocks.push(`${entry.name}: ${retained.join('; ')}`);
    }
    // A single pronoun candidate may not share the same object as entries.
    // Entries are matched by name/kind above, so restored JSON behaves identically.
    const priority = characterNames ? 'saved identities take precedence over incidental prompt appearance wording; script variations are included here'
        : 'explicit changes in the scene prompt take precedence';
    const result = blocks.length ? `Canonical visual details (${priority}):\n${blocks.join('\n')}\nScene prompt:\n${prompt}` : prompt;
    if (result.length > 25000) throw new ImageError('IMAGE_CONTINUITY_LENGTH');
    return result;
}

module.exports = { reinforceCanonicalPrompt, facts, tags, claimTokens, references, appearanceOverrides, appearanceWithOverrides };
