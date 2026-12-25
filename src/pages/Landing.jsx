import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.js'
import { Card, CardHeader, Icon } from '../components.jsx'
import logo from '../logo.png'
import fox from '../fox.webp'

// Public preview of the dashboard. A visitor sees the page, but any action asks
// for sign in (or account creation) first.
const QUICK_ACTIONS = [
  { to: '/app/search', icon: 'search', label: 'Search businesses', hot: true },
  { to: '/app/leads', icon: 'leads', label: 'Manage prospects' },
  { to: '/app/exports', icon: 'export', label: 'Export data' },
  { to: '/app/billing', icon: 'billing', label: 'Plan & credits' },
]

const ACTIVITY = [
  { label: 'Pharmacy — Algiers', meta: '24 businesses found · Google Places', time: '2 h ago' },
  { label: 'Clothing wholesale — Oran', meta: '18 businesses found · Google Places', time: 'Yesterday' },
  { label: 'Phone accessories — Constantine', meta: '31 businesses found · Google Places', time: '2 days ago' },
]

const STATUS_META = [
  { key: 'new', label: 'New', tone: 'gray', value: 12 },
  { key: 'contacted', label: 'Contacted', tone: 'blue', value: 7 },
  { key: 'interested', label: 'Interested', tone: 'amber', value: 4 },
  { key: 'converted', label: 'Converted', tone: 'green', value: 2 },
]

function Brand() {
  return (
    <Link to="/" className="brand">
      <span className="brand-mark"><img src={logo} alt="AGENT FOX" /></span>
      <span className="brand-text">
        <strong>AGENT FOX</strong>
        <small>Find smarter. Grow faster.</small>
      </span>
    </Link>
  )
}

export default function Landing() {
  const { session } = useAuth()
  const navigate = useNavigate()
  const loggedIn = Boolean(session?.user)

  // Opens the target when signed in; otherwise asks to sign in or create an account.
  const gate = (to) => (event) => {
    event.preventDefault()
    if (loggedIn) navigate(to)
    else navigate('/login', { state: { from: to } })
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-top">
          <Brand />
        </div>
        <nav className="nav">
          <span className="nav-label">Workspace</span>
          <a href="/app" className="nav-item active" onClick={gate('/app')}>
            <Icon name="dashboard" size={18} /> <span>Dashboard</span>
          </a>
          <a href="/app/search" className="nav-item" onClick={gate('/app/search')}>
            <Icon name="search" size={18} /> <span>Find my leads</span>
          </a>
          <a href="/app/leads" className="nav-item" onClick={gate('/app/leads')}>
            <Icon name="leads" size={18} /> <span>My leads</span>
          </a>
          <a href="/app/exports" className="nav-item" onClick={gate('/app/exports')}>
            <Icon name="export" size={18} /> <span>Export my list</span>
          </a>
          <a href="/app/marche-dz" className="nav-item" onClick={gate('/app/marche-dz')}>
            <Icon name="building" size={18} /> <span>Marché algérien</span>
          </a>
          <a href="/app/billing" className="nav-item" onClick={gate('/app/billing')}>
            <Icon name="billing" size={18} /> <span>Billing</span>
          </a>
        </nav>

        <div className="sidebar-card">
          <span className="eyebrow light">Get started</span>
          <strong>Create your workspace</strong>
          <p className="small">Sign in or create an account to use AGENT FOX.</p>
          <Link className="btn btn-light btn-sm" to="/signup">Create an account</Link>
        </div>

        <div className="sidebar-foot">
          <div className="sidebar-user">
            <span className="avatar">A</span>
            <span className="sidebar-user-text">
              <strong>Guest</strong>
              <small>Not signed in</small>
            </span>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-brand"><Brand /></div>
          <div className="topbar-spacer" />
          <Link to="/login" className="btn btn-ghost btn-sm">Sign in</Link>
          <Link to="/signup" className="btn btn-primary btn-sm">Create an account</Link>
        </header>

        <main className="content">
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
                  <a href="/app/search" className="dash-cta" onClick={gate('/app/search')}>
                    <Icon name="search" size={16} />
                    Start searching
                    <span className="dash-cta-arrow" aria-hidden="true">→</span>
                  </a>
                  <Link to="/login" className="dash-cta ghost">
                    <Icon name="profile" size={16} />
                    Sign in
                  </Link>
                </div>
              </div>
              <img className="dash-hero-art" src={fox} alt="" aria-hidden="true" />
            </section>

            <div className="dash-stats">
              <article className="dash-stat">
                <span className="dash-stat-icon"><Icon name="building" size={20} /></span>
                <div className="dash-stat-body">
                  <strong className="dash-stat-value">1 250</strong>
                  <span className="dash-stat-label">Businesses found</span>
                </div>
                <span className="dash-stat-note">across 12 searches</span>
              </article>
              <article className="dash-stat">
                <span className="dash-stat-icon"><Icon name="leads" size={20} /></span>
                <div className="dash-stat-body">
                  <strong className="dash-stat-value">48</strong>
                  <span className="dash-stat-label">Qualified prospects</span>
                </div>
                <span className="dash-stat-note">2 converted</span>
              </article>
              <article className="dash-stat">
                <span className="dash-stat-icon"><Icon name="trend" size={20} /></span>
                <div className="dash-stat-body">
                  <strong className="dash-stat-value">25</strong>
                  <span className="dash-stat-label">Lead credits left</span>
                </div>
                <span className="dash-stat-note">of 50</span>
              </article>
            </div>

            <section className="dash-panel">
              <header className="dash-panel-head">
                <h2>
                  <span className="dash-panel-icon hot"><Icon name="building" size={15} /></span>
                  Marché algérien
                </h2>
                <a href="/app/marche-dz" className="dash-link" onClick={gate('/app/marche-dz')}>
                  Voir le marché <span aria-hidden="true">→</span>
                </a>
              </header>
              <p className="small muted">
                Groupes de gros et d'import algériens, avec leur lien de contact.
              </p>
              <div className="dash-actions">
                <a href="/app/marche-dz" className="btn btn-primary btn-sm" onClick={gate('/app/marche-dz')}>
                  <Icon name="building" size={16} />
                  Voir le marché algérien
                </a>
              </div>
            </section>

            <div className="dash-split">
              <section className="dash-panel">
                <header className="dash-panel-head">
                  <h2>
                    <span className="dash-panel-icon"><Icon name="spark" size={15} /></span>
                    Recent activity
                  </h2>
                </header>
                <ul className="dash-activity">
                  {ACTIVITY.map((item) => (
                    <li key={item.label}>
                      <span className="dash-activity-icon"><Icon name="search" size={15} /></span>
                      <span className="dash-activity-text">
                        <strong>{item.label}</strong>
                        <small>{item.meta}</small>
                      </span>
                      <span className="dash-activity-time">{item.time}</span>
                    </li>
                  ))}
                </ul>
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
                    <a
                      key={action.to}
                      href={action.to}
                      className={`dash-quick-item ${action.hot ? 'hot' : ''}`}
                      onClick={gate(action.to)}
                    >
                      <span className="dash-quick-icon"><Icon name={action.icon} size={18} /></span>
                      <span>{action.label}</span>
                    </a>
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
                      <strong>{s.value}</strong>
                    </div>
                  ))}
                </div>
                <a href="/app/leads" className="btn btn-ghost btn-sm full" onClick={gate('/app/leads')}>
                  Open lead management
                </a>
              </Card>

              <Card>
                <CardHeader title="Plan &amp; credits" subtitle="Plan, credits and renewal status." />
                <div className="plan-summary">
                  <div className="row between">
                    <div>
                      <strong className="plan-name">Base</strong>
                      <p className="small muted">Free base plan with 10 credits. Sign in to see your own plan and credits.</p>
                    </div>
                    <span className="pill pill-green">Free</span>
                  </div>
                  <a href="/app/billing" className="btn btn-secondary btn-sm" onClick={gate('/app/billing')}>
                    View plans
                  </a>
                </div>
              </Card>
            </div>

            <Card>
              <CardHeader
                title="Recent exports"
                subtitle="Files generated from your workspace."
                actions={
                  <a href="/app/exports" className="btn btn-ghost btn-sm" onClick={gate('/app/exports')}>
                    All exports
                  </a>
                }
              />
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>File</th><th>Scope</th><th>Format</th><th className="num">Leads</th><th>When</th></tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>pharmacies-alger.csv</strong></td>
                      <td className="muted">Saved leads</td>
                      <td><span className="pill pill-gray">CSV</span></td>
                      <td className="num">24</td>
                      <td className="muted">2 days ago</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </main>
      </div>
    </div>
  )
}
