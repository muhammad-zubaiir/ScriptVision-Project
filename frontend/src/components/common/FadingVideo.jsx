import { useEffect, useRef } from 'react'

const FADE_MS = 500
const FADE_OUT_LEAD = 0.55 // seconds before the clip ends → begin fading out

/**
 * Background <video> with a rAF-driven crossfade loop — no CSS
 * transitions and no `loop` attribute: looping is implemented
 * manually so every cycle fades out before it restarts.
 *
 * fadeTo(target) always reads the CURRENT inline opacity, so a
 * new fade resumes from wherever the previous one stopped, and
 * each call cancels the previous rAF id first.
 */
function FadingVideo({ src, className = '', style }) {
  const videoRef = useRef(null)
  const rafRef = useRef(null)
  const fadingOutRef = useRef(false)

  useEffect(() => {
    const video = videoRef.current
    if (!video) return undefined

    const cancelFade = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
    }

    const fadeTo = (target, duration = FADE_MS) => {
      cancelFade()
      const from = parseFloat(video.style.opacity || '0') || 0
      const start = performance.now()

      const tick = (now) => {
        const progress = Math.min(1, (now - start) / duration)
        video.style.opacity = String(from + (target - from) * progress)
        if (progress < 1) {
          rafRef.current = requestAnimationFrame(tick)
        } else {
          rafRef.current = null
        }
      }
      rafRef.current = requestAnimationFrame(tick)
    }

    const handleLoaded = () => {
      video.style.opacity = '0'
      video.play().catch(() => {}) // autoplay rejection → stay quiet
      fadeTo(1)
    }

    const handleTimeUpdate = () => {
      if (fadingOutRef.current) return
      const remaining = video.duration - video.currentTime
      if (remaining <= FADE_OUT_LEAD && remaining > 0) {
        fadingOutRef.current = true
        fadeTo(0)
      }
    }

    const handleEnded = () => {
      video.style.opacity = '0'
      setTimeout(() => {
        video.currentTime = 0
        video.play().catch(() => {})
        fadingOutRef.current = false
        fadeTo(1)
      }, 100)
    }

    video.addEventListener('loadeddata', handleLoaded)
    video.addEventListener('timeupdate', handleTimeUpdate)
    video.addEventListener('ended', handleEnded)

    // Cached video may already have data before listeners attach
    if (video.readyState >= 2) handleLoaded()

    return () => {
      cancelFade()
      video.removeEventListener('loadeddata', handleLoaded)
      video.removeEventListener('timeupdate', handleTimeUpdate)
      video.removeEventListener('ended', handleEnded)
    }
  }, [src])

  return (
    <video
      ref={videoRef}
      src={src}
      className={className}
      style={{ opacity: 0, ...style }}
      autoPlay
      muted
      playsInline
      preload="auto"
      aria-hidden="true"
    />
  )
}

export default FadingVideo