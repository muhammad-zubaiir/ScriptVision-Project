/* ============================================================
   ScriptVision — Download Service
   ------------------------------------------------------------
   Real browser downloads: single images (blob download with a
   new-tab fallback) and ZIP archives of whole storyboards
   (JSZip — installed for exactly this feature).
   ============================================================ */

import JSZip from 'jszip'

const LATENCY_MS = 600

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Trigger the browser download for a blob/object URL. */
function saveBlob(source, filename) {
  const anchor = document.createElement('a')
  anchor.href = source
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
}

/** Core: trigger the browser download (no fake latency). */
export async function triggerImageDownload(url, filename) {
  try {
    const response = await fetch(url, { mode: 'cors' })
    if (!response.ok) throw new Error('Fetch failed')
    const blob = await response.blob()
    const objectUrl = URL.createObjectURL(blob)

    saveBlob(objectUrl, filename)
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2000)
    return 'downloaded'
  } catch {
    // CORS or network issue — let the user save it manually
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    return 'opened'
  }
}

/** Single-image download with the mock "Downloading…" latency. */
export async function downloadImage(url, filename) {
  await delay(LATENCY_MS)
  return triggerImageDownload(url, filename)
}

/**
 * ZIP download (spec addition): bundles an array of
 * { url, filename } images into one archive and saves it.
 * Images that fail to fetch are skipped; returns how many
 * made it in, so the caller can report honestly.
 */
export async function downloadImagesAsZip(images, zipName) {
  const zip = new JSZip()
  let added = 0

  await Promise.all(
    images.map(async (image) => {
      try {
        const response = await fetch(image.url, { mode: 'cors' })
        if (!response.ok) throw new Error('Fetch failed')
        const blob = await response.blob()
        zip.file(image.filename, blob)
        added += 1
      } catch {
        /* skip this image — the count is reported to the user */
      }
    }),
  )

  if (added === 0) {
    throw new Error('No images could be downloaded')
  }

  const archive = await zip.generateAsync({ type: 'blob' })
  const objectUrl = URL.createObjectURL(archive)

  saveBlob(objectUrl, zipName)
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2000)
  return added
}