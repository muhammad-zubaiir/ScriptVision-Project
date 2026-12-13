import { useEffect, useRef, useState } from 'react'

/** Compare words ignoring punctuation, so "Storyboard." still matches. */
const clean = (word) => word.toLowerCase().replace(/[^\w']+/g, '')

/**
 * Word-by-word blur-in text: IntersectionObserver at 10%
 * visibility + CSS keyframes (no animation library).
 *
 *   text            the full string
 *   accent          space-separated words to highlight
 *   accentClassName class applied to highlighted words
 *                   (e.g. "sv-accent" on the classic design,
 *                    "sv-hero-accent" for hero/CTA titles)
 *   as              rendered tag ("h1"…"h6", default "p")
 *   align           "left" → flex-start on ≥768px (matches
 *                   text-md-start behavior), centered below
 */
function BlurText({
  text,
  accent,
  accentClassName = 'sv-blur-word-accent',
  as: Tag = 'p',
  align,
  className = '',
}) {
  const containerRef = useRef(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    const node = containerRef.current
    if (!node) return undefined

    if (typeof IntersectionObserver === 'undefined') {
      return undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setVisible(true)
            observer.disconnect() // animate once
          }
        })
      },
      { threshold: 0.1 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const accentWords = new Set(
    (accent || '').split(/\s+/).filter(Boolean).map(clean),
  )
  const words = text.split(/\s+/).filter(Boolean)

  const classes = [
    'sv-blur-text',
    align === 'left' ? 'is-left' : '',
    visible ? 'is-visible' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <Tag ref={containerRef} className={classes} aria-label={text}>
      {words.map((word, index) => (
        <span
          key={`${word}-${index}`}
          className={
            accentWords.has(clean(word))
              ? `sv-blur-word ${accentClassName}`
              : 'sv-blur-word'
          }
          style={{ animationDelay: `${index * 100}ms` }}
        >
          {word}
        </span>
      ))}
    </Tag>
  )
}

export default BlurText
