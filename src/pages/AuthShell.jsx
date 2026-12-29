import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../components.jsx'
import logo from '../logo.png'

// Built from package.json, never hand-edited. It is replaced at runtime by the
// URL in /downloads/version.json, so the link always names the current release.
const DEFAULT_INSTALLER = `/downloads/AGENT FOX-Setup-${__APP_VERSION__}.exe`

export default function AuthShell({ title, subtitle, children, footer }) {
  // The published version file names the current installer, so this link never
  // points to an old file after a release.
  const [installer, setInstaller] = useState(DEFAULT_INSTALLER)
  useEffect(() => {
    let alive = true
    fetch('/downloads/version.json', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (alive && data?.url) setInstaller(data.url) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  return (
    <div className="auth">
      <aside className="auth-aside">
        <Link to="/" className="brand light">
          <span className="brand-mark"><img src={logo} alt="AGENT FOX" /></span>
          <span className="brand-text"><strong>AGENT FOX</strong><small>Cherchez mieux. Vendez plus vite.</small></span>
        </Link>
        <div className="auth-pitch">
          <h1>Trouvez vos prochains clients dans chaque ville du monde.</h1>
          <p>
            Recherchez des données d'entreprises par pays, région et catégorie, qualifiez chaque prospect avec un score
            transparent, et exportez ceux qui comptent.
          </p>
          <ul className="auth-points">
            <li><Icon name="check" size={16} /> Données d'entreprises réelles uniquement, aucune fiche inventée</li>
            <li><Icon name="check" size={16} /> Des scores de qualité fondés seulement sur des faits vérifiables</li>
            <li><Icon name="check" size={16} /> Listes, notes et statuts façon CRM</li>
            <li><Icon name="check" size={16} /> Exports CSV et Excel</li>
          </ul>
        </div>
        <p className="auth-legal small">
          Chaque fiche garde son statut de vérification. Aucune fiche n'est inventée.
        </p>
      </aside>

      <main className="auth-main">
        <div className="auth-card">
          <header className="auth-head">
            <h2>{title}</h2>
            {subtitle ? <p className="muted">{subtitle}</p> : null}
          </header>
          {children}
          {footer ? <div className="auth-foot">{footer}</div> : null}
          <p className="small muted auth-download">
            Vous préférez l'application de bureau ?{' '}
            <a href={installer} download>
              Télécharger pour Windows
            </a>
          </p>
        </div>
      </main>
    </div>
  )
}
