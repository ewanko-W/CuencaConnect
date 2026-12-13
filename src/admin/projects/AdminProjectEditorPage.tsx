import { ArrowLeft, ImagePlus, Trash2 } from 'lucide-react'
import { useState, type ChangeEvent, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ProgressBar } from '../../components/civic/ProgressBar'
import { LocationPicker } from '../../components/map/LocationPicker'
import { fetchBarangays } from '../../lib/auth/api'
import type { Barangay } from '../../lib/auth/types'
import { civicImageUrl, removeCivicImage, uploadCivicImage } from '../../lib/civic/civicMedia'
import {
  MAX_PROJECT_PHOTOS,
  addProjectPhoto,
  addProjectUpdate,
  deleteProject,
  deleteProjectUpdate,
  emptyProject,
  fetchProject,
  projectInput,
  removeProjectPhoto,
  saveProject,
  todayInManila,
  validateProject,
  validateUpdate,
} from '../../lib/civic/projects'
import { fetchCharterOffices } from '../../lib/civic/services'
import {
  PROJECT_STATUSES,
  type CharterOffice,
  type ProjectDetail,
  type ProjectInput,
  type ProjectUpdateInput,
} from '../../lib/civic/types'
import { formatDate } from '../../lib/format'
import { CUENCA_CENTER } from '../../lib/geo/cuenca'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'
import { PersonalDataWarning } from '../alerts/AdminAlertsPage'

/** /admin/projects/new and /admin/projects/:id */
export function AdminProjectEditorPage() {
  const { t } = useTranslation()
  const { id = 'new' } = useParams()
  const isNew = id === 'new'
  const location = useLocation()
  const project = useAsyncData(() => (isNew ? Promise.resolve(null) : fetchProject(id)), [id])
  const offices = useAsyncData(fetchCharterOffices, [])
  const barangays = useAsyncData(fetchBarangays, [])
  const [savedAt, setSavedAt] = useState<number | null>(null)
  // A new project navigates from /new to its id; the page stays mounted, so
  // the "saved" notice for a new project comes from the navigation state.
  const created = (location.state as { created?: number } | null)?.created ?? null

  return (
    <section className="stack">
      <Link to="/admin/projects" className="back-link with-icon">
        <ArrowLeft size={18} aria-hidden="true" />
        {t('admin.projects.back')}
      </Link>
      <header className="page-header">
        <h1>{isNew ? t('admin.projects.newProject') : t('admin.projects.editProject')}</h1>
      </header>
      {(savedAt ?? created) !== null && (
        <p className="alert alert--success small" role="status">
          {t('admin.projects.saved')}
        </p>
      )}
      {project.error && (
        <div className="alert alert--error" role="alert">
          <p>{project.error}</p>
          <button type="button" className="button button--small" onClick={project.reload}>
            {t('common.tryAgain')}
          </button>
        </div>
      )}
      {!isNew && !project.loading && !project.error && !project.data && <p className="card">{t('admin.projects.notFound')}</p>}
      {(isNew || project.data) && (
        <div className="two-column">
          <ProjectForm
            key={project.data?.id ?? 'new'}
            project={project.data}
            offices={offices.data ?? []}
            barangays={barangays.data ?? []}
            onSaved={() => {
              setSavedAt(Date.now())
              project.reload()
            }}
          />
          {project.data ? (
            <div className="stack">
              <PhotosSection project={project.data} onChanged={project.reload} />
              <UpdatesSection project={project.data} onChanged={project.reload} />
            </div>
          ) : (
            <p className="card muted">{t('admin.projects.saveFirst')}</p>
          )}
        </div>
      )}
    </section>
  )
}

function ProjectForm({
  project,
  offices,
  barangays,
  onSaved,
}: {
  project: ProjectDetail | null
  offices: CharterOffice[]
  barangays: Barangay[]
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [input, setInput] = useState<ProjectInput>(project ? projectInput(project) : emptyProject())
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof ProjectInput>(key: K, value: ProjectInput[K]) => setInput((i) => ({ ...i, [key]: value }))
  const location = input.lat !== null && input.lng !== null ? { lat: input.lat, lng: input.lng } : null

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validateProject(input)
    setError(problem)
    if (problem) return
    setBusy(true)
    try {
      const id = await saveProject(input, project?.id ?? null)
      if (project) onSaved()
      else navigate(`/admin/projects/${id}`, { replace: true, state: { created: Date.now() } })
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.projects.notSaved'))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!project || !window.confirm(t('admin.projects.deleteConfirm'))) return
    setBusy(true)
    try {
      await deleteProject(project)
      navigate('/admin/projects', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.projects.notSaved'))
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} aria-labelledby="project-form-title" noValidate>
      <h2 id="project-form-title">{t('admin.projects.details')}</h2>
      <label className="field">
        <span>{t('admin.projects.name')}</span>
        <input value={input.name} maxLength={150} onChange={(e) => set('name', e.target.value)} />
      </label>
      <label className="field">
        <span>{t('admin.projects.description')}</span>
        <textarea rows={5} maxLength={3000} value={input.description} onChange={(e) => set('description', e.target.value)} />
      </label>
      <PersonalDataWarning
        input={{ titleEn: input.name, bodyEn: input.description, titleFil: '', bodyFil: '' }}
        titleKey="admin.announcements.warningTitle"
        noteKey="admin.announcements.warningNote"
      />
      <label className="field">
        <span>{t('admin.projects.office')}</span>
        <select value={input.officeId ?? ''} onChange={(e) => set('officeId', e.target.value ? Number(e.target.value) : null)}>
          <option value="">{t('admin.projects.chooseOffice')}</option>
          {offices.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>{t('admin.projects.barangay')}</span>
        <select value={input.barangayId ?? ''} onChange={(e) => set('barangayId', e.target.value ? Number(e.target.value) : null)}>
          <option value="">{t('admin.projects.municipalWide')}</option>
          {barangays.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>

      <fieldset className="stack">
        <legend>{t('admin.projects.location')}</legend>
        <p className="muted small">{t('admin.projects.locationHint')}</p>
        <LocationPicker
          value={location}
          accuracy={null}
          recenterOn={null}
          fallbackCenter={CUENCA_CENTER}
          label={t('admin.projects.mapLabel')}
          onChange={(p) => setInput((i) => ({ ...i, lat: p.lat, lng: p.lng }))}
        />
        <p className="small" aria-live="polite">
          {location
            ? t('admin.projects.locationSet', { lat: location.lat.toFixed(5), lng: location.lng.toFixed(5) })
            : t('admin.projects.noLocation')}
        </p>
      </fieldset>

      <label className="field">
        <span>{t('admin.projects.status')}</span>
        <select value={input.status} onChange={(e) => set('status', e.target.value as ProjectInput['status'])}>
          {PROJECT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`projectStatus.${s}`)}
            </option>
          ))}
        </select>
      </label>
      {project && (
        <div className="stack-tight">
          <span className="small">{t('admin.projects.progressFromUpdates')}</span>
          <ProgressBar percent={project.percent_complete} />
        </div>
      )}
      <label className="field">
        <span>{t('admin.projects.budget')}</span>
        <input inputMode="decimal" value={input.budget} onChange={(e) => set('budget', e.target.value)} />
      </label>
      <label className="field">
        <span>{t('admin.projects.fundSource')}</span>
        <input value={input.fundSource} maxLength={150} onChange={(e) => set('fundSource', e.target.value)} />
      </label>
      <label className="field">
        <span>{t('admin.projects.contractor')}</span>
        <input value={input.contractor} maxLength={150} onChange={(e) => set('contractor', e.target.value)} />
      </label>
      <div className="date-fields">
        <label className="field">
          <span>{t('admin.projects.startDate')}</span>
          <input type="date" value={input.startDate} onChange={(e) => set('startDate', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('admin.projects.targetEndDate')}</span>
          <input type="date" value={input.targetEndDate} onChange={(e) => set('targetEndDate', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('admin.projects.actualEndDate')}</span>
          <input type="date" value={input.actualEndDate} onChange={(e) => set('actualEndDate', e.target.value)} />
        </label>
      </div>
      <label className="checkbox">
        <input type="checkbox" checked={input.isPublished} onChange={(e) => set('isPublished', e.target.checked)} />
        <span>{t('admin.projects.isPublished')}</span>
      </label>
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? t('admin.projects.saving') : t('admin.projects.save')}
        </button>
        {project && (
          <button type="button" className="button button--danger with-icon" disabled={busy} onClick={() => void remove()}>
            <Trash2 size={16} aria-hidden="true" />
            {t('admin.projects.delete')}
          </button>
        )}
      </div>
    </form>
  )
}

function PhotosSection({ project, onChanged }: { project: ProjectDetail; onChanged: () => void }) {
  const { t } = useTranslation()
  const [caption, setCaption] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const full = project.photos.length >= MAX_PROJECT_PHOTOS

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setError(null)
    let path: string | null = null
    try {
      path = await uploadCivicImage('projects', file)
      const order = Math.max(0, ...project.photos.map((p) => p.sort_order)) + 1
      await addProjectPhoto(project.id, path, caption, Math.min(order, 999))
      setCaption('')
      onChanged()
    } catch (err) {
      if (path) await removeCivicImage(path)
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.projects.notSaved'))
    } finally {
      setBusy(false)
    }
  }

  async function remove(index: number) {
    if (!window.confirm(t('admin.projects.removePhotoConfirm'))) return
    setError(null)
    try {
      await removeProjectPhoto(project.photos[index])
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.projects.notSaved'))
    }
  }

  return (
    <section className="card stack" aria-labelledby="photos-admin-title">
      <h2 id="photos-admin-title">{t('admin.projects.photos')}</h2>
      <p className="muted small">{t('admin.announcements.imageGuidance')}</p>
      <p className="small">{t('admin.projects.photoCount', { count: project.photos.length, max: MAX_PROJECT_PHOTOS })}</p>
      {project.photos.length > 0 && (
        <ul className="photo-grid">
          {project.photos.map((photo, index) => (
            <li key={photo.id}>
              <figure>
                <img src={civicImageUrl(photo.storage_path)} alt={photo.caption ?? t('admin.projects.photoNumber', { number: index + 1 })} />
                {photo.caption && <figcaption className="small">{photo.caption}</figcaption>}
              </figure>
              <button
                type="button"
                className="button button--small with-icon"
                aria-label={t('admin.projects.removePhotoLabel', { number: index + 1 })}
                onClick={() => void remove(index)}
              >
                <Trash2 size={16} aria-hidden="true" />
                {t('admin.projects.removePhoto')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {full ? (
        <p className="muted small">{t('admin.projects.photoLimit', { max: MAX_PROJECT_PHOTOS })}</p>
      ) : (
        <>
          <label className="field">
            <span>{t('admin.projects.caption')}</span>
            <input value={caption} maxLength={200} onChange={(e) => setCaption(e.target.value)} />
          </label>
          <label className="button button--small with-icon file-button">
            <ImagePlus size={16} aria-hidden="true" />
            {busy ? t('admin.projects.uploading') : t('admin.projects.addPhoto')}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="visually-hidden"
              disabled={busy}
              onChange={(e) => void choose(e)}
            />
          </label>
        </>
      )}
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

function UpdatesSection({ project, onChanged }: { project: ProjectDetail; onChanged: () => void }) {
  const { t } = useTranslation()
  const empty: ProjectUpdateInput = { updateDate: todayInManila(), note: '', percent: String(project.percent_complete), photoPath: null }
  const [input, setInput] = useState<ProjectUpdateInput>(empty)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState(false)
  const set = <K extends keyof ProjectUpdateInput>(key: K, value: ProjectUpdateInput[K]) =>
    setInput((i) => ({ ...i, [key]: value }))

  async function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      if (input.photoPath) await removeCivicImage(input.photoPath)
      set('photoPath', await uploadCivicImage('project-updates', file))
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.projects.notSaved'))
    } finally {
      setBusy(false)
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setAdded(false)
    const problem = validateUpdate(input)
    setError(problem)
    if (problem) return
    setBusy(true)
    try {
      await addProjectUpdate(project.id, input)
      setInput({ ...empty, percent: input.percent })
      setAdded(true)
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.projects.notSaved'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card stack" aria-labelledby="updates-admin-title">
      <h2 id="updates-admin-title">{t('admin.projects.updates')}</h2>
      <form className="stack" onSubmit={submit} noValidate aria-label={t('admin.projects.addUpdate')}>
        <div className="date-fields">
          <label className="field">
            <span>{t('admin.projects.updateDate')}</span>
            <input type="date" value={input.updateDate} onChange={(e) => set('updateDate', e.target.value)} />
          </label>
          <label className="field">
            <span>{t('admin.projects.updatePercent')}</span>
            <input inputMode="numeric" value={input.percent} maxLength={3} onChange={(e) => set('percent', e.target.value)} />
          </label>
        </div>
        <label className="field">
          <span>{t('admin.projects.updateNote')}</span>
          <textarea rows={3} maxLength={1000} value={input.note} onChange={(e) => set('note', e.target.value)} />
        </label>
        <div className="button-row">
          <label className="button button--small with-icon file-button">
            <ImagePlus size={16} aria-hidden="true" />
            {input.photoPath ? t('admin.projects.replaceUpdatePhoto') : t('admin.projects.updatePhoto')}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="visually-hidden"
              disabled={busy}
              onChange={(e) => void choosePhoto(e)}
            />
          </label>
          {input.photoPath && <span className="small">{t('admin.projects.updatePhotoReady')}</span>}
        </div>
        {error && (
          <p className="alert alert--error small" role="alert">
            {error}
          </p>
        )}
        {added && (
          <p className="alert alert--success small" role="status">
            {t('admin.projects.updateAdded')}
          </p>
        )}
        <button type="submit" className="button button--primary" disabled={busy}>
          {t('admin.projects.addUpdate')}
        </button>
      </form>

      {project.updates.length === 0 ? (
        <p className="muted">{t('admin.projects.noUpdates')}</p>
      ) : (
        <ul className="list" aria-label={t('admin.projects.updatesLabel')}>
          {project.updates.map((u) => (
            <li key={u.id} className="list__item">
              <span className="stack-tight">
                <strong>
                  {formatDate(u.update_date)} · {t('resident.projects.progress', { percent: u.percent_complete })}
                </strong>
                <span className="small">{u.note}</span>
              </span>
              <button
                type="button"
                className="button button--small with-icon"
                aria-label={t('admin.projects.deleteUpdateLabel', { date: formatDate(u.update_date) })}
                onClick={() => {
                  if (!window.confirm(t('admin.projects.deleteUpdateConfirm'))) return
                  void deleteProjectUpdate(u)
                    .then(onChanged)
                    .catch((err: unknown) =>
                      setError(err instanceof Error ? translateServerError(err.message) : t('admin.projects.notSaved')),
                    )
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
                {t('common.delete')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
