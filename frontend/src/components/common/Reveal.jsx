import { useEffect, useRef, useState } from 'react'

/**
 * Scroll-triggered entrance wrapper: children rise out of a
 * soft blur when ~15% visible (fires immediately for content
 * already on screen — so the hero staggers on load).
 *
 *   delay    ms before the animation starts (stagger)
 *   as       rendered tag — use "li"/"p"/etc. to keep DOM semantics
 *   className merges onto the wrapper (e.g. the block's own classes)
 *
 * Reduced-motion users see content instantly (see CSS).
 */
function Reveal({ children, delay = 0, className = '', as: Tag = 'div', ...rest }) {
  const ref = useRef(null)
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === 'undefined')

  useEffect(() => {
    const node = ref.current
    if (!node) return undefined

    if (typeof IntersectionObserver === 'undefined') {
      return undefined
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setVisible(true)
            observer.disconnect()
          }
        })
      },
      { threshold: 0.15 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const classes = ['sv-reveal', visible ? 'is-visible' : '', className]
    .filter(Boolean)
    .join(' ')

  return (
    <Tag
      ref={ref}
      className={classes}
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
      {...rest}
    >
      {children}
    </Tag>
  )
}

export default Reveal
