import ProjectCard from './ProjectCard'
import Skeleton from '../common/Skeleton'

/**
 * Responsive project grid — 3 columns desktop, 2 from sm,
 * 1 on mobile. `loading` renders six skeleton cards
 * (spec §32: no blank screens while the list loads).
 */
function ProjectGrid({ projects = [], loading = false, onRename, onDelete }) {
  if (loading) {
    return (
      <div className="row g-4" aria-busy="true" aria-label="Loading projects">
        {Array.from({ length: 6 }).map((_, index) => (
          <div className="col-sm-6 col-lg-4" key={index}>
            <div className="sv-project-card" aria-hidden="true">
              <div className="sv-project-thumb">
                <Skeleton variant="rect" className="sv-skeleton-thumb" />
              </div>
              <div className="sv-project-body">
                <Skeleton variant="text" width="70%" className="mb-2" />
                <Skeleton variant="text" width="45%" />
              </div>
            </div>
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="row g-4">
      {projects.map((project) => (
        <div className="col-sm-6 col-lg-4" key={project.id}>
          <ProjectCard project={project} onRename={onRename} onDelete={onDelete} />
        </div>
      ))}
    </div>
  )
}

export default ProjectGrid