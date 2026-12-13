const { invalidOutput } = require('./analysisErrors');

const referenceSchema = {
    type: 'object', properties: { startWord: { type: 'integer' }, endWord: { type: 'integer' } },
    required: ['startWord', 'endWord'], additionalProperties: false,
    description: 'Inclusive first/last indexed source token. Select a contiguous span; never count characters. Both -1 only where explicitly allowed for an unspecified attribute or removed value.',
};

function createSourceReferences(source) {
    if (typeof source !== 'string') throw new TypeError('Source text is required');
    // Keep offsets into the original string. Punctuation is separate so names
    // and values can omit commas/periods without reconstructing source text.
    const tokens = [...source.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*|[^\s]/gu)]
        .map((match) => ({ text: match[0], start: match.index, end: match.index + match[0].length }));
    const lines = [];
    for (let i = 0; i < tokens.length; i += 40) {
        lines.push(tokens.slice(i, i + 40).map((token, offset) => `${i + offset}:${token.text}`).join(' '));
    }
    function resolve(ref, { optional = false, max = 800, property = 'evidence' } = {}) {
        const fail = () => { throw invalidOutput('CONTINUITY_INVALID', { field: 'consistency', property, rule: 'source_reference' }); };
        if (!ref || Array.isArray(ref) || typeof ref !== 'object' || Object.keys(ref).length !== 2
            || !Number.isInteger(ref.startWord) || !Number.isInteger(ref.endWord)) fail();
        if (optional && ref.startWord === -1 && ref.endWord === -1) return { text: '', start: -1, end: -1 };
        if (ref.startWord < 0 || ref.endWord < ref.startWord || ref.endWord >= tokens.length) fail();
        const start = tokens[ref.startWord].start, end = tokens[ref.endWord].end;
        if (end - start > max) fail();
        return { text: source.slice(start, end), start, end };
    }
    return { lines, resolve, count: tokens.length };
}

module.exports = { createSourceReferences, referenceSchema };
