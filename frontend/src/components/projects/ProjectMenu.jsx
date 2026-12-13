/**
 * "⋮" menu for a project card: Open / Rename / Delete
 * (spec §17). Uses Bootstrap's Dropdown via data attributes —
 * the JS bundle imported in main.jsx powers it.
 */
function ProjectMenu({ projectName, onOpen, onRename, onDelete }) {
  return (
    <div className="dropdown">
      <button
        type="button"
        className="sv-icon-btn sv-project-menu-btn"
        data-bs-toggle="dropdown"
        data-bs-auto-close="true"
        aria-expanded="false"
        aria-label={`More actions for ${projectName}`}
      >
        <i className="bi bi-three-dots" aria-hidden="true"></i>
      </button>

      <ul className="dropdown-menu dropdown-menu-end">
        <li>
          <button type="button" className="dropdown-item" onClick={onOpen}>
            <i className="bi bi-folder2-open me-2" aria-hidden="true"></i>Open
          </button>
        </li>
        <li>
          <button type="button" className="dropdown-item" onClick={onRename}>
            <i className="bi bi-pencil me-2" aria-hidden="true"></i>Rename
          </button>
        </li>
        <li>
          <hr className="dropdown-divider" />
        </li>
        <li>
          <button type="button" className="dropdown-item sv-dropdown-danger" onClick={onDelete}>
            <i className="bi bi-trash me-2" aria-hidden="true"></i>Delete
          </button>
        </li>
      </ul>
    </div>
  )
}

export default ProjectMenu