import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDateTime, numberFmt, providerLabel } from '../api.js'
import { Card, CardHeader, EmptyState, Icon, Spinner } from '../components.jsx'
import fox from '../fox.webp'

const STATUS_META = [
  { key: 'new', label: 'New', tone: 'gray' },
  { key: 'contacted', label: 'Contacted', tone: 'blue' },
  { key: 'interested', label: 'Interested', tone: 'amber' },
  { key: 'converted', label: 'Converted', tone: 'green' },
]

const QUICK_ACTIONS = [
  { to: '/app/search', icon: 'search', label: 'Search businesses', hot: true },
  { to: '/app/leads', icon: 'leads', label: 'Manage prospects' },
  { to: '/app/exports', icon: 'export', label: 'Export data' },
  { to: '/app/billing', icon: 'billing', label: 'Plan & credits' },
]

function ago(value) {
  if (!value) return ''
  const then = new Date(value).getTime()
  if (Number.isNaN(then)) return ''
  const minutes = Math.round(Math.max(0, Date.now() - then) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days} ${days === 1 ? 'day' : 'days'} ago`
  return fmtDateTime(value)
}

export default function Dashboard() {
  const [data, setData] = useState(null)
  const [meta, setMeta] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    Promise.all([api('/api/dashboard'), api('/api/meta')])
      .then(([dash, metaData]) => {
        if (!alive) return
        setData(dash)
        setMeta(metaData)
      })
      .catch((err) => alive && setError(err.message))
    return () => { alive = false }
  }, [])

  if (error) return <div className="alert alert-error">{error}</div>
  if (!data) return <Spinner label="Loading dashboard…" />

  const { stats, recentSearches, recentExports, plan, subscription } = data
  const liveProvider = meta?.providers?.find((p) => p.id !== 'demo' && p.configured && p.enabled)
  const searchesLabel = `${numberFmt(stats.searches)} search${stats.searches === 1 ? '' : 'es'}`

  return (
    <div className="dash">
      <section className="dash-hero">
        <div className="dash-hero-copy">
          <h1 className="dash-wordmark">
            <span>AGENT</span>
            <em>FOX</em>
          </h1>
          <p className="dash-tagline">Find Smarter. <b>Grow Faster.</b></p>
          <p className="dash-lede">
            Your intelligent business finder. Discover real companies, qualify each one with a
            score you can explain, and work every opportunity from one workspace.
          </p>
          <div className="dash-actions">
            <Link to="/app/search" className="dash-cta">
              <Icon name="search" size={16} />
              Start searching
              <span className="dash-cta-arrow" aria-hidden="true">→</span>
            </Link>
            <Link to="/app/leads" className="dash-cta ghost">
              <Icon name="leads" size={16} />
              View prospects
            </Link>
          </div>
        </div>
        <img className="dash-hero-art" src={fox} alt="" aria-hidden="true" />
      </section>

      <div className="dash-stats">
        <article className="dash-stat">
          <span className="dash-stat-icon"><Icon name="building" size={20} /></span>
          <div className="dash-stat-body">
            <strong className="dash-stat-value">{numberFmt(stats.leadsDiscovered)}</strong>
            <span className="dash-stat-label">Businesses found</span>
          </div>
          <span className="dash-stat-note">across {searchesLabel}</span>
        </article>

        <article className="dash-stat">
          <span className="dash-stat-icon"><Icon name="leads" size={20} /></span>
          <div className="dash-stat-body">
            <strong className="dash-stat-value">{numberFmt(stats.leadsSaved)}</strong>
            <span className="dash-stat-label">Qualified prospects</span>
          </div>
          <span className="dash-stat-note">{numberFmt(stats.statuses.converted || 0)} converted</span>
        </article>

        <article className="dash-stat">
          <span className="dash-stat-icon"><Icon name="trend" size={20} /></span>
          <div className="dash-stat-body">
            <strong className="dash-stat-value">{numberFmt(stats.creditsRemaining)}</strong>
            <span className="dash-stat-label">Lead credits left</span>
          </div>
          <span className="dash-stat-note">of {numberFmt(plan.credits)}</span>
        </article>
      </div>

      <div className="dash-split">
        <section className="dash-panel">
          <header className="dash-panel-head">
            <h2>
              <span className="dash-panel-icon"><Icon name="spark" size={15} /></span>
              Recent activity
            </h2>
            <Link to="/app/search" className="dash-link">
              View all <span aria-hidden="true">→</span>
            </Link>
          </header>

          {recentSearches.length === 0 ? (
            <EmptyState
              icon="search"
              title="No activity yet"
              body="Run your first search to discover businesses by location and category."
              action={<Link to="/app/search" className="btn btn-primary btn-sm">Start searching</Link>}
            />
          ) : (
            <ul className="dash-activity">
              {recentSearches.slice(0, 4).map((s) => (
                <li key={s.id}>
                  <span className="dash-activity-icon"><Icon name="search" size={15} /></span>
                  <span className="dash-activity-text">
                    <strong>{s.label}</strong>
                    <small>
                      {s.resultsCount} business{s.resultsCount === 1 ? '' : 'es'} found · {providerLabel(s.provider)}
                      {s.mode === 'demo' ? ' · demo' : ''}
                    </small>
                  </span>
                  <span className="dash-activity-time">{ago(s.createdAt)}</span>
                  <Link to={`/app/searches/${s.id}`} className="dash-activity-open" aria-label={`Open ${s.label}`}>
                    <Icon name="chevron" size={14} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="dash-panel">
          <header className="dash-panel-head">
            <h2>
              <span className="dash-panel-icon hot"><Icon name="spark" size={15} /></span>
              Quick actions
            </h2>
          </header>
          <div className="dash-quick">
            {QUICK_ACTIONS.map((action) => (
              <Link
                key={action.to}
                to={action.to}
                className={`dash-quick-item ${action.hot ? 'hot' : ''}`}
              >
                <span className="dash-quick-icon"><Icon name={action.icon} size={18} /></span>
                <span>{action.label}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <div className="dash-grid">
        <Card>
          <CardHeader title="Lead pipeline" subtitle="Saved prospects by status." />
          <div className="pipeline">
            {STATUS_META.map((s) => (
              <div key={s.key} className="pipeline-item">
                <span className={`pill pill-${s.tone}`}>{s.label}</span>
                <strong>{numberFmt(stats.statuses[s.key] || 0)}</strong>
              </div>
            ))}
          </div>
          <Link to="/app/leads" className="btn btn-ghost btn-sm full">Open lead management</Link>
        </Card>

        <Card>
          <CardHeader title="Plan &amp; credits" subtitle="Plan, credits and renewal status." />
          <div className="plan-summary">
            <div className="row between">
              <div>
                <strong className="plan-name">{plan.name}</strong>
                <p className="small muted">${plan.price}/month when billing is enabled</p>
              </div>
              <span className={`pill ${subscription?.status === 'active' ? 'pill-green' : 'pill-amber'}`}>
                {subscription?.status === 'active' ? 'Active' : 'Trial'}
              </span>
            </div>
            <div className="progress" aria-label="Credits used">
              <span style={{ width: `${Math.min(100, Math.max(0, (stats.creditsUsed / Math.max(plan.credits + stats.creditsUsed, 1)) * 100))}%` }} />
            </div>
            <p className="small muted">
              {numberFmt(stats.creditsRemaining)} of {numberFmt(plan.credits)} credits remaining · {numberFmt(stats.creditsUsed)} used on live searches
            </p>
            <div className="row gap-8">
              <Link to="/app/billing" className="btn btn-secondary btn-sm">View plans</Link>
              <Link to="/app/exports" className="btn btn-ghost btn-sm">Export history</Link>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="Data source" subtitle="Where your live records come from." />
          <div className="stack gap-8">
            {meta?.providers?.map((p) => (
              <div key={p.id} className="source-row">
                <div>
                  <strong>{p.label}</strong>
                  <p className="small muted">{p.license}</p>
                </div>
                <span className={`pill ${p.id === 'demo' ? 'pill-amber' : p.configured ? 'pill-green' : 'pill-red'}`}>
                  {p.id === 'demo' ? 'Fallback' : p.configured ? 'Live' : 'Off'}
                </span>
              </div>
            ))}
            <p className="small muted">
              {liveProvider
                ? 'Live provider active. Attribution is included in every export.'
                : 'No live provider reachable — searches fall back to clearly labelled demo records.'}
            </p>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Recent exports"
          subtitle="Files generated from this workspace."
          actions={<Link className="btn btn-ghost btn-sm" to="/app/exports">All exports</Link>}
        />
        {recentExports.length === 0 ? (
          <EmptyState icon="export" title="No exports yet" body="Save a few leads, then export them as CSV or Excel." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>File</th><th>Scope</th><th>Format</th><th className="num">Leads</th><th>When</th></tr>
              </thead>
              <tbody>
                {recentExports.map((e) => (
                  <tr key={e.id}>
                    <td><strong>{e.filename}</strong></td>
                    <td className="muted">{e.scopeLabel || e.scope}</td>
                    <td><span className="pill pill-gray">{e.format.toUpperCase()}</span></td>
                    <td className="num">{e.leadsCount}</td>
                    <td className="muted">{fmtDateTime(e.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
