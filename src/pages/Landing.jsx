import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth.js'
import { Card, CardHeader, Icon } from '../components.jsx'
import logo from '../logo.png'
import fox from '../fox.webp'

// Public preview of the dashboard. A visitor sees the page, but any action asks
// for sign in (or account creation) first.
const QUICK_ACTIONS = [
  { to: '/app/search', icon: 'search', label: 'Rechercher des entreprises', hot: true },
  { to: '/app/leads', icon: 'leads', label: 'Gérer mes prospects' },
  { to: '/app/exports', icon: 'export', label: 'Exporter mes données' },
  { to: '/app/billing', icon: 'billing', label: 'Plan et crédits' },
]

const ACTIVITY = [
  { label: 'Pharmacie — Alger', meta: '24 entreprises trouvées · Google Places', time: 'il y a 2 h' },
  { label: 'Vêtements en gros — Oran', meta: '18 entreprises trouvées · Google Places', time: 'Hier' },
  { label: 'Accessoires téléphone — Constantine', meta: '31 entreprises trouvées · Google Places', time: 'il y a 2 jours' },
]

function Brand() {
  return (
    <Link to="/" className="brand">
      <span className="brand-mark"><img src={logo} alt="AGENT FOX" /></span>
      <span className="brand-text">
        <strong>AGENT FOX</strong>
        <small>Cherchez mieux. Vendez plus vite.</small>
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
          <span className="nav-label">Espace de travail</span>
          <a href="/app" className="nav-item active" onClick={gate('/app')}>
            <Icon name="dashboard" size={18} /> <span>Tableau de bord</span>
          </a>
          <a href="/app/search" className="nav-item" onClick={gate('/app/search')}>
            <Icon name="search" size={18} /> <span>Trouver mes prospects</span>
          </a>
          <a href="/app/leads" className="nav-item" onClick={gate('/app/leads')}>
            <Icon name="leads" size={18} /> <span>Mes prospects</span>
          </a>
          <a href="/app/exports" className="nav-item" onClick={gate('/app/exports')}>
            <Icon name="export" size={18} /> <span>Exporter ma liste</span>
          </a>
          <a href="/app/marche-dz" className="nav-item" onClick={gate('/app/marche-dz')}>
            <Icon name="building" size={18} /> <span>Marché algérien</span>
          </a>
          <a href="/app/billing" className="nav-item" onClick={gate('/app/billing')}>
            <Icon name="billing" size={18} /> <span>Abonnement</span>
          </a>
        </nav>

        <div className="sidebar-card">
          <span className="eyebrow light">Bien démarrer</span>
          <strong>Créez votre espace</strong>
          <p className="small">Connectez-vous ou créez un compte pour utiliser AGENT FOX.</p>
          <Link className="btn btn-light btn-sm" to="/signup">Créer un compte</Link>
        </div>

        <div className="sidebar-foot">
          <div className="sidebar-user">
            <span className="avatar">A</span>
            <span className="sidebar-user-text">
              <strong>Invité</strong>
              <small>Non connecté</small>
            </span>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-brand"><Brand /></div>
          <div className="topbar-spacer" />
          <Link to="/login" className="btn btn-ghost btn-sm">Se connecter</Link>
          <Link to="/signup" className="btn btn-primary btn-sm">Créer un compte</Link>
        </header>

        <main className="content">
          <div className="dash">
            <section className="dash-hero">
              <div className="dash-hero-copy">
                <h1 className="dash-wordmark">
                  <span>AGENT</span>
                  <em>FOX</em>
                </h1>
                <p className="dash-tagline">Cherchez mieux. <b>Vendez plus vite.</b></p>
                <p className="dash-lede">
                  Votre chercheur d'entreprises intelligent. Découvrez de vraies sociétés, qualifiez chacune
                  avec un score que vous pouvez expliquer, et travaillez chaque opportunité depuis un seul
                  espace de travail.
                </p>
                <div className="dash-actions">
                  <a href="/app/search" className="dash-cta" onClick={gate('/app/search')}>
                    <Icon name="search" size={16} />
                    Lancer une recherche
                    <span className="dash-cta-arrow" aria-hidden="true">→</span>
                  </a>
                  <Link to="/login" className="dash-cta ghost">
                    <Icon name="profile" size={16} />
                    Se connecter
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
                  <span className="dash-stat-label">Entreprises trouvées</span>
                </div>
                <span className="dash-stat-note">sur 12 recherches</span>
              </article>
              <article className="dash-stat">
                <span className="dash-stat-icon"><Icon name="leads" size={20} /></span>
                <div className="dash-stat-body">
                  <strong className="dash-stat-value">48</strong>
                  <span className="dash-stat-label">Prospects qualifiés</span>
                </div>
                <span className="dash-stat-note">2 convertis</span>
              </article>
              <article className="dash-stat">
                <span className="dash-stat-icon"><Icon name="trend" size={20} /></span>
                <div className="dash-stat-body">
                  <strong className="dash-stat-value">25</strong>
                  <span className="dash-stat-label">Crédits de prospects restants</span>
                </div>
                <span className="dash-stat-note">sur 50</span>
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
                    Activité récente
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
                    Actions rapides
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
                <CardHeader title="Plan et crédits" subtitle="Plan, crédits et renouvellement." />
                <div className="plan-summary">
                  <div className="row between">
                    <div>
                      <strong className="plan-name">Base</strong>
                      <p className="small muted">Plan de base gratuit avec 10 crédits. Connectez-vous pour voir votre plan et vos crédits.</p>
                    </div>
                    <span className="pill pill-green">Gratuit</span>
                  </div>
                  <a href="/app/billing" className="btn btn-secondary btn-sm" onClick={gate('/app/billing')}>
                    Voir les plans
                  </a>
                </div>
              </Card>
            </div>
          </div>
        </main>
      </div>
    </div>
  )
}
