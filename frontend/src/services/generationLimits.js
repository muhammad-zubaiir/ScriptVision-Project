export const MAX_SCENES = 50
export function validSceneCount(value) {
  return value === 'auto' || (['number', 'string'].includes(typeof value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= MAX_SCENES)
}
