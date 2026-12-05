import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDateTime, numberFmt, providerLabel } from '../api.js'
import { Card, CardHeader, EmptyState, Icon, Spinner } from '../components.jsx'

const STATUS_META = [
  { key: 'new', label: 'New', tone: 'gray' },
  { key: 'contacted', label: 'Contacted', tone: 'blue' },
  { key: 'interested', label: 'Interested', tone: 'amber' },
  { key: 'converted', label: 'Converted', tone: 'green' },
]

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

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Overview</span>
          <h1>Prospecting dashboard</h1>
          <p className="muted">Everything happening across your searches, saved leads and exports.</p>
        </div>
        <Link to="/app/search" className="btn btn-primary">
          <Icon name="search" size={16} /> Find new leads
        </Link>
      </header>

      <div className="stat-grid">
        <Card className="stat">
          <div className="stat-top"><span className="stat-icon blue"><Icon name="globe" size={18} /></span><span className="muted small">Total</span></div>
          <strong className="stat-value">{numberFmt(stats.leadsDiscovered)}</strong>
          <span className="stat-label">Leads discovered</span>
        </Card>
        <Card className="stat">
          <div className="stat-top"><span className="stat-icon purple"><Icon name="leads" size={18} /></span><span className="muted small">Workspace</span></div>
          <strong className="stat-value">{numberFmt(stats.leadsSaved)}</strong>
          <span className="stat-label">Leads saved</span>
        </Card>
        <Card className="stat">
          <div className="stat-top"><span className="stat-icon slate"><Icon name="search" size={18} /></span><span className="muted small">History</span></div>
          <strong className="stat-value">{numberFmt(stats.searches)}</strong>
          <span className="stat-label">Searches performed</span>
        </Card>
        <Card className="stat">
          <div className="stat-top"><span className="stat-icon green"><Icon name="spark" size={18} /></span><span className="muted small">of {numberFmt(plan.credits)}</span></div>
          <strong className="stat-value">{numberFmt(stats.creditsRemaining)}</strong>
          <span className="stat-label">Remaining lead credits</span>
        </Card>
      </div>

      <div className="grid-main">
        <Card>
          <CardHeader
            title="Recent searches"
            subtitle="Your last discovery runs and their credit usage."
            actions={<Link className="btn btn-ghost btn-sm" to="/app/search">New search</Link>}
          />
          {recentSearches.length === 0 ? (
            <EmptyState
              icon="search"
              title="No searches yet"
              body="Run your first search to discover businesses by location and category."
              action={<Link to="/app/search" className="btn btn-primary btn-sm">Find new leads</Link>}
            />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Search</th>
                    <th>Source</th>
                    <th className="num">Leads</th>
                    <th className="num">Credits</th>
                    <th>When</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {recentSearches.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <strong>{s.label}</strong>
                        {s.mode === 'demo' ? <span className="pill pill-amber ml-8">Demo</span> : null}
                      </td>
                      <td className="muted">{providerLabel(s.provider)}</td>
                      <td className="num">{s.resultsCount}</td>
                      <td className="num">{s.creditsSpent || '—'}</td>
                      <td className="muted">{fmtDateTime(s.createdAt)}</td>
                      <td className="right"><Link className="link small" to={`/app/searches/${s.id}`}>Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <div className="stack gap-20">
          <Card>
            <CardHeader title="Subscription" subtitle="Plan, credits and renewal status." />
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
            <CardHeader title="Lead pipeline" subtitle="Saved leads by status." />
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
