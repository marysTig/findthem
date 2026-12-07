import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, fmtDate, fmtDateTime } from './api.js'

/* ─── icons ─────────────────────────────────────────────────────────────── */

const ICONS = {
  dashboard: 'M4 13h6V4H4v9zm0 7h6v-5H4v5zm10 0h6V11h-6v9zm0-16v5h6V4h-6z',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2-4.35-4.35',
  leads: 'M17 20h5v-2a4 4 0 0 0-3-3.87M9 20H4v-2a4 4 0 0 1 3-3.87M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  export: 'M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2',
  billing: 'M3 10h18M7 15h4m-8 4V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  profile: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4m7 14 5-5-5-5m5 5H9',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M20 6 9 17l-5-5',
  alert: 'M12 9v4m0 4h.01M10.3 3.6 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0z',
  external: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6m6-3h6v6m-9 3 9-9',
  plus: 'M12 5v14M5 12h14',
  trash: 'M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14',
  globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zm0 0c3 0 5-4.5 5-10S15 2 12 2 7 6.5 7 12s2 10 5 10zM2 12h20',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  spark: 'M12 2v6m0 8v6M2 12h6m8 0h6M5 5l4 4m6 6 4 4M19 5l-4 4m-6 6-4 4',
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19 19 0 0 1-8.3-3 19 19 0 0 1-6-6 19 19 0 0 1-3-8.4A2 2 0 0 1 4.5 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.5 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2z',
  mail: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm18 2-10 7L2 6',
  pin: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0zm-8 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  filter: 'M4 5h16M7 12h10m-7 7h4',
  chevron: 'M9 6l6 6-6 6',
  refresh: 'M21 12a9 9 0 1 1-3-6.7M21 4v5h-5',
  download: 'M12 3v12m0 0 4-4m-4 4-4-4M4 21h16',
  list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  building: 'M3 21h18M6 21V4.5A1.5 1.5 0 0 1 7.5 3h5A1.5 1.5 0 0 1 14 4.5V21M14 21V10h3.5A1.5 1.5 0 0 1 19 11.5V21M9 7h2M9 11h2M9 15h2M17 14h.01M17 18h.01',
  trend: 'M3 17l5.5-5.5 3.5 3.5L21 6M15 6h6v6',
}

export function Icon({ name, size = 18, stroke = 1.8, className = '' }) {
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name] || ICONS.spark} />
    </svg>
  )
}

/* ─── toasts ────────────────────────────────────────────────────────────── */

const ToastContext = createContext({ push: () => {} })

export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const push = useCallback((message, tone = 'info') => {
    const id = Math.random().toString(36).slice(2)
    setItems((prev) => [...prev, { id, message, tone }])
    setTimeout(() => setItems((prev) => prev.filter((t) => t.id !== id)), 5000)
  }, [])
  const value = useMemo(() => ({ push }), [push])
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <Icon name={t.tone === 'error' ? 'alert' : 'check'} size={16} />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export const useToast = () => useContext(ToastContext)

/* ─── atoms ─────────────────────────────────────────────────────────────── */

export function Card({ children, className = '', as: Tag = 'section' }) {
  return <Tag className={`card ${className}`}>{children}</Tag>
}

export function CardHeader({ title, subtitle, actions }) {
  return (
    <div className="card-head">
      <div>
        <h2>{title}</h2>
        {subtitle ? <p className="muted small">{subtitle}</p> : null}
      </div>
      {actions ? <div className="row gap-8">{actions}</div> : null}
    </div>
  )
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="spinner-wrap">
      <span className="spinner" aria-hidden="true" />
      <span className="small muted">{label}</span>
    </div>
  )
}

export function EmptyState({ icon = 'search', title, body, action }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={22} /></div>
      <h3>{title}</h3>
      {body ? <p className="muted small">{body}</p> : null}
      {action}
    </div>
  )
}

const VERIFICATION = {
  source_verified: { label: 'Verified at source', tone: 'green' },
  website_reachable: { label: 'Website reachable', tone: 'green' },
  website_unreachable: { label: 'Website unreachable', tone: 'red' },
  unverified: { label: 'Unverified', tone: 'gray' },
  demo: { label: 'Demo record', tone: 'amber' },
}

export function VerificationPill({ status }) {
  const v = VERIFICATION[status] || VERIFICATION.unverified
  return <span className={`pill pill-${v.tone}`}>{v.label}</span>
}

export function ScorePill({ score = 0, showBand = true }) {
  const tone = score >= 80 ? 'green' : score >= 60 ? 'blue' : score >= 40 ? 'amber' : 'red'
  return (
    <span className={`score score-${tone}`} title="Lead quality score (0–100)">
      {score}
      {showBand ? <span className="score-max">/100</span> : null}
    </span>
  )
}

export function StatusPill({ status }) {
  const map = {
    new: { label: 'New', tone: 'gray' },
    contacted: { label: 'Contacted', tone: 'blue' },
    interested: { label: 'Interested', tone: 'amber' },
    converted: { label: 'Converted', tone: 'green' },
  }
  const v = map[status] || map.new
  return <span className={`pill pill-${v.tone}`}>{v.label}</span>
}

export function Modal({ open, onClose, title, children, footer, wide = false }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  )
}

export function Pagination({ page, pages, total, onChange }) {
  if (!total) return null
  const windowed = []
  for (let p = Math.max(1, page - 2); p <= Math.min(pages, page + 2); p++) windowed.push(p)
  return (
    <div className="pagination">
      <span className="small muted">{total.toLocaleString()} result(s)</span>
      <div className="row gap-4">
        <button className="btn btn-ghost btn-sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</button>
        {windowed.map((p) => (
          <button key={p} className={`btn btn-sm ${p === page ? 'btn-primary' : 'btn-ghost'}`} onClick={() => onChange(p)}>{p}</button>
        ))}
        <button className="btn btn-ghost btn-sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</button>
      </div>
    </div>
  )
}

export function Select({ label, value, onChange, options, placeholder, disabled }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  )
}

/* ─── lead drawer ───────────────────────────────────────────────────────── */

export function LeadDrawer({ leadId, onClose, onChanged }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const toast = useToast()

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await api(`/api/businesses/${leadId}`))
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [leadId])

  useEffect(() => { if (leadId) load() }, [leadId, load])

  const verify = async () => {
    setBusy('verify')
    try {
      const res = await api(`/api/businesses/${leadId}/verify`, { method: 'POST', body: {} })
      toast.push(res.message || 'Verification finished', res.status === 'website_reachable' ? 'success' : 'info')
      await load()
      onChanged?.()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const refreshSource = async () => {
    setBusy('refresh')
    try {
      const res = await api(`/api/businesses/${leadId}/refresh-source`, { method: 'POST', body: {} })
      toast.push(
        res.found?.length
          ? `Contact details refreshed: ${res.found.join(', ')}`
          : 'Refreshed — the source entry publishes no contact details',
        res.found?.length ? 'success' : 'info',
      )
      await load()
      onChanged?.()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    setBusy('save')
    try {
      await api('/api/saved', { method: 'POST', body: { businessIds: [leadId] } })
      toast.push('Lead saved to your workspace', 'success')
      await load()
      onChanged?.()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const setStatus = async (status) => {
    if (!data?.saved) return
    setBusy('status')
    try {
      await api(`/api/saved/${data.saved.savedId}`, { method: 'PATCH', body: { status } })
      toast.push('Status updated', 'success')
      await load()
      onChanged?.()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const addNote = async () => {
    if (!note.trim() || !data?.saved) return
    setBusy('note')
    try {
      await api(`/api/saved/${data.saved.savedId}/notes`, { method: 'POST', body: { body: note } })
      setNote('')
      await load()
      toast.push('Note added', 'success')
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  if (!leadId) return null
  const lead = data?.lead

  return (
    <div className="drawer-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label="Lead details">
        <header className="drawer-head">
          <div>
            <span className="eyebrow">Business profile</span>
            <h2>{lead?.name || (loading ? 'Loading…' : 'Not available')}</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </header>

        {error ? <div className="alert alert-error">{error}</div> : null}
        {loading ? <Spinner label="Loading lead…" /> : lead ? (
          <div className="drawer-body">
            <div className="row gap-8 wrap">
              <ScorePill score={lead.qualityScore} />
              <VerificationPill status={lead.verificationStatus} />
              <span className="pill pill-gray">{lead.categoryLabel}</span>
              {lead.isDemo ? <span className="pill pill-amber">Demo data</span> : null}
            </div>

            {lead.isDemo ? (
              <div className="alert alert-warn">
                This is a demo record. It is not a real business and contains no contact information.
              </div>
            ) : null}

            <dl className="detail-grid">
              <div><dt>Country</dt><dd>{lead.country || '—'}</dd></div>
              <div><dt>Region</dt><dd>{lead.region || '—'}</dd></div>
              <div><dt>City</dt><dd>{lead.city || '—'}</dd></div>
              <div><dt>Address</dt><dd>{lead.address || 'Not published'}</dd></div>
              <div>
                <dt>Phone</dt>
                <dd>{lead.phone ? <a href={`tel:${lead.phone}`}>{lead.phone}</a> : <span className="muted">Not published</span>}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{lead.email ? <a href={`mailto:${lead.email}`}>{lead.email}</a> : <span className="muted">Not published</span>}</dd>
              </div>
              <div>
                <dt>Website</dt>
                <dd>
                  {lead.website ? (
                    <a href={lead.website} target="_blank" rel="noreferrer noopener">{new URL(lead.website).hostname}</a>
                  ) : <span className="muted">Not published</span>}
                </dd>
              </div>
              <div><dt>Last verified</dt><dd>{lead.lastVerifiedAt ? fmtDate(lead.lastVerifiedAt) : 'Not verified'}</dd></div>
            </dl>

            <section className="panel">
              <h3>Quality score explained</h3>
              <ul className="score-list">
                {(lead.scoreBreakdown || []).map((item) => (
                  <li key={item.label}>
                    <div className="row between">
                      <span>{item.label}</span>
                      <strong>{item.points}/{item.max}</strong>
                    </div>
                    <p className="small muted">{item.detail}</p>
                  </li>
                ))}
              </ul>
              <p className="small muted">
                Only information present at the source is scored. Missing data is never guessed.
              </p>
            </section>

            <section className="panel">
              <h3>Source &amp; verification</h3>
              <p className="small">
                <strong>{lead.sourceLabel}</strong>
                {lead.sourceUrl ? <> · <a href={lead.sourceUrl} target="_blank" rel="noreferrer noopener">open source record</a></> : null}
              </p>
              <p className="small muted">{lead.verificationNote || 'No verification note recorded.'}</p>
              <div className="row gap-8 wrap">
                <button className="btn btn-secondary btn-sm" onClick={verify} disabled={!lead.website || busy === 'verify'}>
                  <Icon name="shield" size={15} />
                  {busy === 'verify' ? 'Checking…' : lead.website ? 'Check website availability' : 'No website to check'}
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={refreshSource}
                  disabled={lead.isDemo || busy === 'refresh'}
                  title={lead.isDemo ? 'Demo records have no source record' : 'Re-read this business from OpenStreetMap'}
                >
                  <Icon name="refresh" size={15} />
                  {busy === 'refresh' ? 'Refreshing…' : 'Refresh from source'}
                </button>
              </div>
            </section>

            <section className="panel">
              <h3>Workspace</h3>
              {data?.saved ? (
                <>
                  <div className="row between wrap gap-8">
                    <span className="small muted">Status</span>
                    <div className="segmented">
                      {['new', 'contacted', 'interested', 'converted'].map((s) => (
                        <button
                          key={s}
                          className={data.saved.status === s ? 'active' : ''}
                          onClick={() => setStatus(s)}
                          disabled={busy === 'status'}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="note-form">
                    <textarea
                      className="input"
                      rows={3}
                      placeholder="Private note about this lead…"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                    />
                    <button className="btn btn-primary btn-sm" onClick={addNote} disabled={!note.trim() || busy === 'note'}>
                      Add note
                    </button>
                  </div>
                  <ul className="notes">
                    {(data.notes || []).map((n) => (
                      <li key={n.id}>
                        <p>{n.body}</p>
                        <span className="small muted">{fmtDateTime(n.createdAt)}</span>
                      </li>
                    ))}
                    {!data.notes?.length ? <li className="small muted">No notes yet.</li> : null}
                  </ul>
                  {data.lists?.length ? (
                    <p className="small muted">In lists: {data.lists.map((l) => l.name).join(', ')}</p>
                  ) : null}
                </>
              ) : (
                <div className="stack gap-8">
                  <p className="small muted">Save this lead to track status, add private notes and build lists.</p>
                  <button className="btn btn-primary" onClick={save} disabled={busy === 'save'}>
                    <Icon name="plus" size={16} /> {busy === 'save' ? 'Saving…' : 'Save lead'}
                  </button>
                </div>
              )}
            </section>
          </div>
        ) : null}
      </aside>
    </div>
  )
}
