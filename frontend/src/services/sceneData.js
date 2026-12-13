// Accept cached/legacy API records without exposing retired scene metadata.
export function normalizeScene(scene) {
  const next = { ...scene }
  for (const key of ['characters', 'location', 'mood', 'sceneNumber', 'imagePrompt']) delete next[key]
  return { ...next, id: scene.id || scene._id, number: scene.number ?? scene.sceneNumber ?? (Number.isInteger(scene.order) ? scene.order + 1 : 1),
    description: scene.description || scene.content || '', prompt: scene.prompt ?? scene.imagePrompt ?? '' }
}
