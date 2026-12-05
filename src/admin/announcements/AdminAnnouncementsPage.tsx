import { ImagePlus, Pencil, Pin, PinOff, Trash2, X } from 'lucide-react'
import { useState, type ChangeEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  announcementInput,
  deleteAnnouncement,
  EMPTY_ANNOUNCEMENT,
  fetchAllAnnouncements,
  saveAnnouncement,
  updateAnnouncement,
  validateAnnouncement,
} from '../../lib/civic/announcements'
import { civicImageUrl, removeCivicImage, uploadCivicImage } from '../../lib/civic/civicMedia'
import {
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_STATUSES,
  type Announcement,
  type AnnouncementInput,
  type AnnouncementStatus,
} from '../../lib/civic/types'
import { fetchBarangays } from '../../lib/auth/api'
import type { Barangay } from '../../lib/auth/types'
import { formatDateTime } from '../../lib/format'
import { translateServerError } from '../../lib/serverErrors'
import { useAsyncData } from '../../lib/useAsyncData'
import { PersonalDataWarning } from '../alerts/AdminAlertsPage'

interface Editing {
  id: string | null
  status: AnnouncementStatus | null
  originalImagePath: string | null
  input: AnnouncementInput
}

const NEW: Editing = { id: null, status: null, originalImagePath: null, input: EMPTY_ANNOUNCEMENT }

/** /admin/announcements: write, publish, pin, archive, and delete posts for residents. */
export function AdminAnnouncementsPage() {
  const { t } = useTranslation()
  const posts = useAsyncData(fetchAllAnnouncements, [])
  const barangays = useAsyncData(fetchBarangays, [])
  const [editing, setEditing] = useState<Editing>(NEW)
  const [filter, setFilter] = useState<AnnouncementStatus | 'all'>('all')
  const [actionError, setActionError] = useState<string | null>(null)
  const [formKey, setFormKey] = useState(0)
  const [saved, setSaved] = useState(false)
  const names = new Map((barangays.data ?? []).map((b) => [b.id, b.name]))
  const shown = (posts.data ?? []).filter((p) => filter === 'all' || p.status === filter)

  async function act(action: () => Promise<void>) {
    setActionError(null)
    try {
      await action()
      posts.reload()
    } catch (err) {
      setActionError(err instanceof Error ? translateServerError(err.message) : t('admin.announcements.notSaved'))
    }
  }

  function edit(post: Announcement) {
    setSaved(false)
    setEditing({ id: post.id, status: post.status, originalImagePath: post.image_path, input: announcementInput(post) })
    window.scrollTo?.({ top: 0 })
  }

  return (
    <section className="stack">
      <header className="page-header">
        <h1>{t('admin.announcements.title')}</h1>
        <p className="muted">{t('admin.announcements.intro')}</p>
      </header>
      {saved && (
        <p className="alert alert--success small" role="status">
          {t('admin.announcements.saved')}
        </p>
      )}
      <div className="two-column">
        <AnnouncementEditor
          key={`${editing.id ?? 'new'}-${formKey}`}
          editing={editing}
          barangays={barangays.data ?? []}
          onCancel={() => setEditing(NEW)}
          onSaved={() => {
            setEditing(NEW)
            setFormKey((k) => k + 1)
            setSaved(true)
            posts.reload()
          }}
        />
        <section className="stack" aria-labelledby="posts-title">
          <h2 id="posts-title">{t('admin.announcements.listTitle')}</h2>
          <div className="segmented-toggle" role="group" aria-label={t('admin.announcements.statusFilter')}>
            {(['all', ...ANNOUNCEMENT_STATUSES] as const).map((s) => (
              <button key={s} type="button" aria-pressed={filter === s} onClick={() => setFilter(s)}>
                {s === 'all' ? t('admin.announcements.all') : t(`announcementStatus.${s}`)}
              </button>
            ))}
          </div>
          {posts.error && <p className="alert alert--error">{posts.error}</p>}
          {actionError && (
            <p className="alert alert--error" role="alert">
              {actionError}
            </p>
          )}
          {posts.data && shown.length === 0 && <p className="muted">{t('admin.announcements.none')}</p>}
          <ul className="list">
            {shown.map((post) => (
              <li key={post.id} className={`card stack-tight${post.status === 'archived' ? ' is-muted' : ''}`}>
                <span className="badge-row">
                  <span className={`badge badge--news-${post.category}`}>{t(`announcementCategory.${post.category}`)}</span>
                  <span className={`badge badge--status-${post.status}`}>{t(`announcementStatus.${post.status}`)}</span>
                  {post.is_pinned && (
                    <span className="badge badge--pinned with-icon">
                      <Pin size={14} aria-hidden="true" />
                      {t('resident.news.pinned')}
                    </span>
                  )}
                </span>
                <h3>{post.title}</h3>
                <p className="muted small">
                  {post.target_barangay_ids.length === 0
                    ? t('admin.announcements.allBarangays')
                    : post.target_barangay_ids.map((id) => names.get(id) ?? `#${id}`).join(', ')}{' '}
                  · {t('admin.announcements.updated', { date: formatDateTime(post.updated_at) })}
                  {post.event_date && <> · {t('admin.announcements.eventOn', { date: formatDateTime(post.event_date) })}</>}
                </p>
                <div className="button-row">
                  <button
                    type="button"
                    className="button button--small with-icon"
                    aria-label={t('admin.announcements.editLabel', { title: post.title })}
                    onClick={() => edit(post)}
                  >
                    <Pencil size={16} aria-hidden="true" />
                    {t('admin.announcements.edit')}
                  </button>
                  {post.status === 'published' && (
                    <button
                      type="button"
                      className="button button--small with-icon"
                      onClick={() => void act(() => updateAnnouncement(post.id, { is_pinned: !post.is_pinned }))}
                    >
                      {post.is_pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
                      {post.is_pinned ? t('admin.announcements.unpin') : t('admin.announcements.pinAction')}
                    </button>
                  )}
                  {post.status === 'published' && (
                    <button
                      type="button"
                      className="button button--small"
                      onClick={() => void act(() => updateAnnouncement(post.id, { status: 'draft' }))}
                    >
                      {t('admin.announcements.unpublish')}
                    </button>
                  )}
                  {post.status !== 'archived' && (
                    <button
                      type="button"
                      className="button button--small"
                      onClick={() => {
                        if (window.confirm(t('admin.announcements.archiveConfirm')))
                          void act(() => updateAnnouncement(post.id, { status: 'archived' }))
                      }}
                    >
                      {t('admin.announcements.archive')}
                    </button>
                  )}
                  {post.status !== 'published' && (
                    <button
                      type="button"
                      className="button button--small button--danger with-icon"
                      onClick={() => {
                        if (!window.confirm(t('admin.announcements.deleteConfirm'))) return
                        void act(async () => {
                          await deleteAnnouncement(post.id)
                          if (post.image_path) await removeCivicImage(post.image_path)
                        })
                      }}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                      {t('common.delete')}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </section>
  )
}

export function AnnouncementEditor({
  editing,
  barangays,
  onCancel,
  onSaved,
}: {
  editing: Editing
  barangays: Barangay[]
  onCancel: () => void
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const [input, setInput] = useState<AnnouncementInput>(editing.input)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(false)
  const set = <K extends keyof AnnouncementInput>(key: K, value: AnnouncementInput[K]) =>
    setInput((i) => ({ ...i, [key]: value }))
  const imageUrl = civicImageUrl(input.imagePath)

  function toggleBarangay(id: number) {
    set(
      'targetBarangayIds',
      input.targetBarangayIds.includes(id) ? input.targetBarangayIds.filter((b) => b !== id) : [...input.targetBarangayIds, id],
    )
  }

  async function chooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setError(null)
    setUploading(true)
    try {
      set('imagePath', await uploadCivicImage('announcements', file))
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.announcements.notSaved'))
    } finally {
      setUploading(false)
    }
  }

  async function save(status: AnnouncementStatus) {
    const problem = validateAnnouncement(input, status)
    setError(problem)
    if (problem) return
    if (status === 'published' && editing.status !== 'published') {
      const audience = input.allBarangays
        ? t('admin.announcements.audienceAll')
        : t('admin.announcements.audienceSome', { count: input.targetBarangayIds.length })
      if (!window.confirm(t('admin.announcements.publishConfirm', { audience }))) return
    }
    setBusy(true)
    try {
      await saveAnnouncement(input, status, editing.id)
      if (editing.originalImagePath && editing.originalImagePath !== input.imagePath) {
        await removeCivicImage(editing.originalImagePath)
      }
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? translateServerError(err.message) : t('admin.announcements.notSaved'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="card stack"
      aria-labelledby="editor-title"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        void save('published')
      }}
    >
      <h2 id="editor-title">{editing.id ? t('admin.announcements.editPost') : t('admin.announcements.newPost')}</h2>
      <label className="field">
        <span>{t('admin.announcements.fieldTitle')}</span>
        <input value={input.title} maxLength={150} onChange={(e) => set('title', e.target.value)} />
      </label>
      <label className="field">
        <span>{t('admin.announcements.fieldBody')}</span>
        <textarea rows={6} maxLength={5000} value={input.body} onChange={(e) => set('body', e.target.value)} />
      </label>
      <PersonalDataWarning
        input={{ titleEn: input.title, bodyEn: input.body, titleFil: '', bodyFil: '' }}
        titleKey="admin.announcements.warningTitle"
        noteKey="admin.announcements.warningNote"
      />
      <div className="filter-bar">
        <label className="field">
          <span>{t('admin.announcements.category')}</span>
          <select
            value={input.category}
            onChange={(e) => set('category', e.target.value as AnnouncementInput['category'])}
          >
            {ANNOUNCEMENT_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`announcementCategory.${c}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('admin.announcements.eventDate')}</span>
          <input type="datetime-local" value={input.eventDate} onChange={(e) => set('eventDate', e.target.value)} />
        </label>
      </div>

      <fieldset className="stack">
        <legend>{t('admin.announcements.image')}</legend>
        <p className="muted small">{t('admin.announcements.imageGuidance')}</p>
        {imageUrl && (
          <figure className="photo-thumb photo-thumb--large">
            <img src={imageUrl} alt={t('admin.announcements.imagePreview')} />
            <button
              type="button"
              className="photo-thumb__remove"
              aria-label={t('admin.announcements.removeImage')}
              onClick={() => set('imagePath', null)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </figure>
        )}
        <label className="button button--small with-icon file-button">
          <ImagePlus size={16} aria-hidden="true" />
          {uploading ? t('admin.announcements.uploading') : t('admin.announcements.chooseImage')}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="visually-hidden"
            disabled={uploading}
            onChange={(e) => void chooseImage(e)}
          />
        </label>
      </fieldset>

      <fieldset className="segmented">
        <legend>{t('admin.announcements.audience')}</legend>
        <label className="segmented__option">
          <input type="radio" name="audience" checked={input.allBarangays} onChange={() => set('allBarangays', true)} />
          {t('admin.announcements.allBarangays')}
        </label>
        <label className="segmented__option">
          <input type="radio" name="audience" checked={!input.allBarangays} onChange={() => set('allBarangays', false)} />
          {t('admin.announcements.selectedBarangays')}
        </label>
      </fieldset>
      {!input.allBarangays && (
        <fieldset className="checkbox-grid">
          <legend>{t('admin.announcements.barangays')}</legend>
          {barangays.map((b) => (
            <label key={b.id} className="checkbox">
              <input type="checkbox" checked={input.targetBarangayIds.includes(b.id)} onChange={() => toggleBarangay(b.id)} />
              <span>{b.name}</span>
            </label>
          ))}
        </fieldset>
      )}
      <label className="checkbox">
        <input type="checkbox" checked={input.isPinned} onChange={(e) => set('isPinned', e.target.checked)} />
        <span>{t('admin.announcements.pin')}</span>
      </label>

      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button type="submit" className="button button--primary" disabled={busy || uploading}>
          {busy ? t('common.saving') : t('admin.announcements.publish')}
        </button>
        <button type="button" className="button" disabled={busy || uploading} onClick={() => void save('draft')}>
          {t('admin.announcements.saveDraft')}
        </button>
        {editing.id && (
          <button type="button" className="button" onClick={onCancel}>
            {t('admin.announcements.cancelEdit')}
          </button>
        )}
      </div>
    </form>
  )
}
