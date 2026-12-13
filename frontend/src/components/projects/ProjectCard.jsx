import { Link, useNavigate } from 'react-router-dom'
import ProjectMenu from './ProjectMenu'

/**
 * Project card (spec §17/§21): clickable thumbnail + name,
 * scene-count badge on the image, "Updated …" caption, and the
 * more menu. Completed projects use their first saved scene image;
 * projects without images get a stable, project-specific fallback.
 */
function ProjectCard({ project, onRename, onDelete }) {
  const navigate = useNavigate()
  const storyboardPath = project.resumable ? `/projects/${project.id}/resume` : `/storyboard/${project.id}`
  const sceneLabel =
    project.scenes === 1 ? '1 scene' : `${project.scenes} scenes`

  return (
    <article className="sv-project-card">
      <Link
        to={storyboardPath}
        className="sv-project-thumb"
        aria-label={`Open ${project.name}`}
      >
        <img
          src={project.coverImage || `https://picsum.photos/seed/${encodeURIComponent(project.id)}/640/420.jpg`}
          alt={`${project.name} storyboard thumbnail`}
          loading="lazy"
        />
        <span className="sv-project-scenes">{sceneLabel}</span>
      </Link>

      <div className="sv-project-body">
        <div className="d-flex align-items-start justify-content-between gap-2">
          <Link
            to={storyboardPath}
            className="sv-project-name text-truncate"
            style={{ minWidth: 0 }}
          >
            {project.name}
          </Link>

          <ProjectMenu
            projectName={project.name}
            onOpen={() => navigate(storyboardPath)}
            onRename={() => onRename(project)}
            onDelete={() => onDelete(project)}
          />
        </div>

        <p className="sv-caption mb-0">{project.resumable ? 'In progress · ' : ''}Updated {new Date(project.updatedAt).toLocaleString()}</p>
      </div>
    </article>
  )
}

export default ProjectCard
