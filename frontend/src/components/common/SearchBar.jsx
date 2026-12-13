/**
 * Controlled search input with a leading icon and a clear (X)
 * button. `onChange` receives the STRING value, not the event:
 *   <SearchBar value={query} onChange={setQuery} />
 */
function SearchBar({ id, value, onChange, placeholder = 'Search…', className = '' }) {
  return (
    <div className={`sv-search${className ? ` ${className}` : ''}`}>
      <i className="bi bi-search sv-search-icon" aria-hidden="true"></i>
      <input
        id={id}
        type="search"
        className="form-control"
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={placeholder}
      />
      {value && (
        <button
          type="button"
          className="sv-search-clear"
          onClick={() => onChange('')}
          aria-label="Clear search"
        >
          <i className="bi bi-x-lg" aria-hidden="true"></i>
        </button>
      )}
    </div>
  )
}

export default SearchBar