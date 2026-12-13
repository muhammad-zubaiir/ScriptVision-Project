// Compatibility at read boundaries only. Do not mutate historical MongoDB
// documents or generation snapshots just to change their public shape.
function sceneData(input) {
    const value = typeof input?.toObject === 'function' ? input.toObject() : { ...input };
    for (const key of ['characters', 'location', 'mood']) delete value[key];
    value.description = value.description || value.content || '';
    value.prompt = value.prompt ?? value.imagePrompt ?? '';
    value.number = value.number ?? value.sceneNumber ?? (Number.isInteger(value.order) ? value.order + 1 : 1);
    if (!value.id && value._id) value.id = String(value._id);
    delete value.imagePrompt;
    delete value.sceneNumber;
    return value;
}
module.exports = { sceneData };
