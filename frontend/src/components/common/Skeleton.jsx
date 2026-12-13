/**
 * Shimmering placeholder block (spec §32).
 * Variants: 'text' (a line), 'rect' (a block/panel),
 * 'circle' (an avatar). Width/height override via props.
 * Purely decorative → aria-hidden; parent containers mark
 * themselves aria-busy while loading.
 */
function Skeleton({ variant = 'text', width, height, className = '', style }) {
  return (
    <span
      aria-hidden="true"
      className={`sv-skeleton sv-skeleton-${variant}${className ? ` ${className}` : ''}`}
      style={{ width, height, ...style }}
    />
  )
}

export default Skeleton