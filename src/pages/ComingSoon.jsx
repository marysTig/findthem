import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components.jsx'

export default function ComingSoon() {
  const [params] = useSearchParams()
  const title = params.get('title') || 'Cette section'

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">En développement</span>
          <h1>{title}</h1>
          <p className="muted">Cette partie d'AGENT FOX n'est pas encore prête.</p>
        </div>
      </header>

      <div className="card" style={{ padding: 24 }}>
        <div className="row gap-12" style={{ alignItems: 'center' }}>
          <span className="empty-icon"><Icon name="spark" size={22} /></span>
          <div>
            <h3 style={{ margin: 0 }}>Bientôt disponible</h3>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              Nous construisons cette fonctionnalité. Elle sera disponible dans une prochaine mise à jour.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
