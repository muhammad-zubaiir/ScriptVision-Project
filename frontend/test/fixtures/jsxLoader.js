// Render actual components offline using the existing Vite transformer. This is
// a test-only Node loader; it never starts a dev server or changes production.
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { transformWithOxc } from 'vite'

export async function resolve(specifier, context, next) {
  if (specifier.startsWith('.') && context.parentURL?.startsWith('file:') && !/\.[a-z]+$/i.test(specifier)) {
    for (const extension of ['.js', '.jsx']) {
      const url = new URL(specifier + extension, context.parentURL)
      if (existsSync(fileURLToPath(url))) return next(url.href, context)
    }
  }
  return next(specifier, context)
}
export async function load(url, context, next) {
  if (url.endsWith('.png')) return { format: 'module', source: `export default ${JSON.stringify(url)}`, shortCircuit: true }
  if (url.endsWith('.jsx')) {
    const source = await readFile(new URL(url), 'utf8')
    const result = await transformWithOxc(source, fileURLToPath(url), { jsx: { runtime: 'automatic' } })
    return { format: 'module', source: result.code, shortCircuit: true }
  }
  return next(url, context)
}
