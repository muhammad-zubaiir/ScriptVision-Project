import logo from '../../assets/scriptvision-logo.png'

export default function BrandSpinner() {
  return (
    <span className="sv-brand-spinner" aria-hidden="true">
      <svg className="sv-brand-ring" viewBox="0 0 100 100" fill="none">
        <circle className="sv-brand-ring-track" cx="50" cy="50" r="46" />
        <circle className="sv-brand-ring-progress" cx="50" cy="50" r="46" />
      </svg>
      <img src={logo} alt="" width="56" height="56" />
    </span>
  )
}
