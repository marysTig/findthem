import { Link } from 'react-router-dom'
import { Icon } from '../components.jsx'
import logo from '../logo.png'

export default function AuthShell({ title, subtitle, children, footer }) {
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
            <li><Icon name="check" size={16} /> Live business data, with clear sample rows when live search is off</li>
            <li><Icon name="check" size={16} /> Quality scores built only on verifiable facts</li>
            <li><Icon name="check" size={16} /> CRM-style lists, notes and statuses</li>
            <li><Icon name="check" size={16} /> CSV and Excel exports</li>
          </ul>
        </div>
        <p className="auth-legal small">
          Every record keeps its verification status. Sample rows are always labelled as samples.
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
            <a href="/downloads/AGENT%20FOX-Setup-1.0.0.exe" download>
              Download for Windows
            </a>
          </p>
        </div>
      </main>
    </div>
  )
}
