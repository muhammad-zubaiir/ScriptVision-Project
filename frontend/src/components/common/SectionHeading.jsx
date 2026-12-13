import BlurText from './BlurText'

/**
 * Reference-style section heading, now animated: kicker, a
 * big UPPERCASE title that blurs in WORD BY WORD (accent word
 * in the brand gradient), and a muted subtitle.
 * Same API as before — pages don't change.
 */
function SectionHeading({
  kicker,
  title,
  accent,
  subtitle,
  align = 'center',
  level = 2,
  className = '',
}) {
  const alignClass = align === 'left' ? 'text-md-start text-center' : 'text-center'

  return (
    <div className={`sv-sh ${alignClass}${className ? ` ${className}` : ''}`}>
      {kicker && <p className="sv-kicker">{kicker}</p>}
      <BlurText
        as={`h${level}`}
        text={accent ? `${title} ${accent}` : title}
        accent={accent}
        accentClassName="sv-accent"
        align={align}
        className="sv-heading"
      />
      {subtitle && <p className="sv-section-subtitle">{subtitle}</p>}
    </div>
  )
}

export default SectionHeading