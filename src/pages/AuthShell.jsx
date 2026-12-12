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
          <span className="brand-text"><strong>AGENT FOX</strong><small>Find smarter. Grow faster.</small></span>
        </Link>
        <div className="auth-pitch">
          <h1>Find your next customers in every city on earth.</h1>
          <p>
            Search compliant business data by country, region and category, qualify every lead with a transparent
            score, and export the ones that matter.
          </p>
          <ul className="auth-points">
            <li><Icon name="check" size={16} /> Live business data only, no invented records</li>
            <li><Icon name="check" size={16} /> Quality scores built only on verifiable facts</li>
            <li><Icon name="check" size={16} /> CRM-style lists, notes and statuses</li>
            <li><Icon name="check" size={16} /> CSV and Excel exports</li>
          </ul>
        </div>
        <p className="auth-legal small">
          Every record keeps its verification status. No record is invented.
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
            Prefer the desktop app?{' '}
            <a href={installer} download>
              Download for Windows
            </a>
          </p>
        </div>
      </main>
    </div>
  )
}
