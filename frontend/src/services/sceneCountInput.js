import { MAX_SCENES } from './generationLimits.js'

// Keep the raw browser value while editing. Keyboard/delete/paste events all
// take this path; only blur and explicit step-button actions normalize it.
export function createSceneCountInput({ value, onChange, min = 1, max = MAX_SCENES, disabled = false }) {
  const clamp = (number) => Math.min(max, Math.max(min, number))
  return {
    handleInput(event) {
      if (!disabled) onChange(event.target.value)
    },
    handleBlur() {
      const number = Number(value)
      if (!disabled && value !== '' && Number.isInteger(number) && number >= min && number <= max) onChange(number)
    },
    step(delta) {
      if (disabled) return
      const number = Number(value)
      onChange(value === '' || !Number.isFinite(number) ? min : clamp(Math.trunc(number) + delta))
    },
  }
}
