import { useSearchParams } from 'react-router-dom'
import { Icon } from '../components.jsx'

export default function ComingSoon() {
  const [params] = useSearchParams()
  const title = params.get('title') || 'This section'

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">In development</span>
          <h1>{title}</h1>
          <p className="muted">This part of AGENT FOX is not ready yet.</p>
        </div>
      </header>

      <div className="card" style={{ padding: 24 }}>
        <div className="row gap-12" style={{ alignItems: 'center' }}>
          <span className="empty-icon"><Icon name="spark" size={22} /></span>
          <div>
            <h3 style={{ margin: 0 }}>Coming soon</h3>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              We are building this feature. It will be available in a future update.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}