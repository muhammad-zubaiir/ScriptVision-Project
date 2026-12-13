import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import PageHeader from '../components/layout/PageHeader'
import SearchBar from '../components/common/SearchBar'
import ProjectGrid from '../components/projects/ProjectGrid'
import EmptyProjects from '../components/projects/EmptyProjects'
import Modal from '../components/common/Modal'
import Input from '../components/common/Input'
import Button from '../components/common/Button'
import Alert from '../components/common/Alert'
import ConfirmModal from '../components/common/ConfirmModal'
import { useToast } from '../components/common/Toast'
import {
  deleteProject,
  getProjects,
  renameProject,
} from '../services/projectService'

/**
 * Dashboard — "Your Projects" (spec §21).
 * projects === null  → loading (skeletons)
 * projects === []    → empty state
 * error === true     → error state with Try Again
 */
function Dashboard() {
  const toast = useToast()

  const [projects, setProjects] = useState(null)
  const [error, setError] = useState(false)
  const [query, setQuery] = useState('')

  // Rename dialog
  const [renameTarget, setRenameTarget] = useState(null)
  const [renameName, setRenameName] = useState('')
  const [renameError, setRenameError] = useState(undefined)
  const [renaming, setRenaming] = useState(false)

  // Delete dialog
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleting, setDeleting] = useState(false)

  const load = async () => {
    setError(false)
    setProjects(null) // null = show skeletons
    try {
      setProjects(await getProjects())
    } catch {
      setError(true)
    }
  }

  useEffect(() => {
    let cancelled = false
    getProjects().then((result) => { if (!cancelled) setProjects(result) })
      .catch(() => { if (!cancelled) setError(true) })
    return () => { cancelled = true }
  }, [])

  const filtered = useMemo(() => {
    if (!projects) return []
    const q = query.trim().toLowerCase()
    if (!q) return projects
    return projects.filter((project) => project.name.toLowerCase().includes(q))
  }, [projects, query])

  /* ---------- rename ---------- */

  const openRename = (project) => {
    setRenameTarget(project)
    setRenameName(project.name)
    setRenameError(undefined)
  }

  const submitRename = async () => {
    const name = renameName.trim()
    if (!name) {
      setRenameError('Project name is required.')
      return
    }
    if (name === renameTarget.name) {
      setRenameTarget(null) // unchanged — just close
      return
    }

    setRenaming(true)
    try {
      const updated = await renameProject(renameTarget.id, name)
      setProjects(updated)
      setRenameTarget(null)
      toast.success('Project renamed.')
    } catch {
      setRenameError('Something went wrong. Please try again.')
    } finally {
      setRenaming(false)
    }
  }

  /* ---------- delete ---------- */

  const submitDelete = async () => {
    setDeleting(true)
    try {
      const updated = await deleteProject(deleteTarget.id)
      setProjects(updated)
      setDeleteTarget(null)
      toast.success('Project deleted.')
    } catch {
      setDeleteTarget(null)
      toast.error('Something went wrong. Please try again.')
    } finally {
      setDeleting(false)
    }
  }

  /* ---------- render ---------- */

  return (
    <div>
      <PageHeader
        title="Your"
        accent="Projects"
        subtitle="Manage your storyboards and continue creating."
        actions={
          <Link to="/create-project" className="btn btn-primary">
            <i className="bi bi-plus-lg me-2" aria-hidden="true"></i>
            New Project
          </Link>
        }
      />

      {error ? (
        <Alert
          variant="error"
          title="Projects couldn't be loaded."
          actionLabel="Try Again"
          onAction={load}
        >
          Something went wrong while loading your projects.
        </Alert>
      ) : (
        <>
          {projects && projects.length > 0 && (
            <div className="d-flex flex-wrap align-items-center gap-2 mb-4">
              <SearchBar
                id="project-search"
                value={query}
                onChange={setQuery}
                placeholder="Search projects…"
              />
              <span className="sv-caption" aria-live="polite">
                {filtered.length} of {projects.length} projects
              </span>
            </div>
          )}

          {projects === null ? (
            <ProjectGrid loading />
          ) : projects.length === 0 ? (
            <EmptyProjects />
          ) : filtered.length === 0 ? (
            <EmptyProjects query={query} onClearSearch={() => setQuery('')} />
          ) : (
            <ProjectGrid
              projects={filtered}
              onRename={openRename}
              onDelete={setDeleteTarget}
            />
          )}
        </>
      )}

      {/* Rename dialog */}
      <Modal
        open={renameTarget !== null}
        onClose={() => {
          if (!renaming) setRenameTarget(null)
        }}
        title="Rename project"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setRenameTarget(null)}
              disabled={renaming}
            >
              Cancel
            </Button>
            <Button onClick={submitRename} loading={renaming} loadingText="Saving…">
              Save Changes
            </Button>
          </>
        }
      >
        <Input
          label="Project name"
          id="rename-input"
          value={renameName}
          autoFocus
          onChange={(event) => {
            setRenameName(event.target.value)
            setRenameError(undefined)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submitRename()
          }}
          error={renameError}
        />
      </Modal>

      {/* Delete confirmation (spec §31) */}
      <ConfirmModal
        open={deleteTarget !== null}
        onClose={() => {
          if (!deleting) setDeleteTarget(null)
        }}
        onConfirm={submitDelete}
        loading={deleting}
        title="Delete this project?"
        message="This action cannot be undone."
      />
    </div>
  )
}

export default Dashboard
