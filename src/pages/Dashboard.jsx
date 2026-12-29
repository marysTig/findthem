import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDateTime, numberFmt, fmtDA } from '../api.js'
import { Card, EmptyState, Icon, Spinner } from '../components.jsx'
import { marcheCategoryImage } from '../lib/marcheImages.js'
import fox from '../fox.webp'

function ago(value) {
  if (!value) return ''
  const then = new Date(value).getTime()
  if (Number.isNaN(then)) return ''
  const minutes = Math.round(Math.max(0, Date.now() - then) / 60000)
  if (minutes < 1) return 'à l’instant'
  if (minutes < 60) return `il y a ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `il y a ${hours} h`
  const days = Math.round(hours / 24)
  if (days < 7) return `il y a ${days} jour${days === 1 ? '' : 's'}`
  return fmtDateTime(value)
}

export default function Dashboard() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [searches, setSearches] = useState([])
  const [orders, setOrders] = useState([])
  const [groups, setGroups] = useState([])
  const [opened, setOpened] = useState({ searches: true, orders: false, groups: false })

  useEffect(() => {
    let alive = true
    Promise.all([
      api('/api/dashboard').then((d) => d.recentSearches || []).catch(() => []),
      api('/api/affiliate/orders').then((d) => d.rows || []).catch(() => []),
      api('/api/marche/groups?perPage=10').then((d) => d.rows || []).catch(() => []),
    ])
      .then(([s, o, g]) => {
        if (!alive) return
        setSearches(s)
        setOrders(o)
        setGroups(g)
      })
      .catch((err) => alive && setError(err.message))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [])

  if (error) return <div className="alert alert-error">{error}</div>
  if (loading) return <Spinner label="Chargement du tableau de bord…" />

  const toggle = (key) => setOpened((prev) => ({ ...prev, [key]: !prev[key] }))

  return (
    <div className="page stack gap-20">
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
        </div>
        <img className="dash-hero-art" src={fox} alt="" aria-hidden="true" />
      </section>

      <div className="row gap-8 wrap" style={{ justifyContent: 'center' }}>
        <button type="button" className="btn" style={{ padding: '14px 28px', fontSize: '16px', background: opened.searches ? 'linear-gradient(100deg, #ff5c16 0%, #ff8a3d 100%)' : '#2563eb', color: '#fff', border: 'none' }} onClick={() => toggle('searches')}>
          <Icon name="search" size={16} /> Trouver des clients pour mon service
        </button>
        <button type="button" className="btn" style={{ padding: '14px 28px', fontSize: '16px', background: opened.orders ? 'linear-gradient(100deg, #ff5c16 0%, #ff8a3d 100%)' : '#fff', color: opened.orders ? '#fff' : '#374151', border: opened.orders ? 'none' : '1px solid #d1d5db' }} onClick={() => toggle('orders')}>
          <Icon name="spark" size={16} /> Marketing d'affiliation
        </button>
        <button type="button" className="btn" style={{ padding: '14px 28px', fontSize: '16px', background: opened.groups ? 'linear-gradient(100deg, #ff5c16 0%, #ff8a3d 100%)' : '#fff', color: opened.groups ? '#fff' : '#374151', border: opened.groups ? 'none' : '1px solid #d1d5db' }} onClick={() => toggle('groups')}>
          <Icon name="building" size={16} /> Marché du gros
        </button>
      </div>

      <Card>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <strong>Mes recherches</strong>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggle('searches')}>
            {opened.searches ? 'Masquer' : 'Cliquer pour voir'}
          </button>
        </div>
        {opened.searches ? (
          searches.length === 0 ? (
            <EmptyState icon="search" title="Aucune recherche" body="Lancez votre première recherche pour découvrir des entreprises." />
          ) : (
            <ul className="stack gap-8" style={{ margin: '12px 0 0', padding: 0, listStyle: 'none' }}>
              {searches.map((s) => (
                <li key={s.id} className="row between" style={{ gap: 12 }}>
                  <Link to={`/app/searches/${s.id}`}>{s.label}</Link>
                  <small className="muted">{numberFmt(s.resultsCount)} entreprises · {ago(s.createdAt)}</small>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </Card>

      <Card>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <strong>Mes commandes</strong>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggle('orders')}>
            {opened.orders ? 'Masquer' : 'Cliquer pour voir'}
          </button>
        </div>
        {opened.orders ? (
          orders.length === 0 ? (
            <EmptyState icon="list" title="Aucune commande" body="Créez votre première commande d'affiliation." />
          ) : (
            <ul className="stack gap-8" style={{ margin: '12px 0 0', padding: 0, listStyle: 'none' }}>
              {orders.map((o) => (
                <li key={o.id} className="row between" style={{ gap: 12 }}>
                  <span>
                    <strong>{o.number}</strong> — {o.productName}
                    <small className="muted" style={{ display: 'block' }}>{o.status} · {fmtDateTime(o.createdAt)}</small>
                  </span>
                  <Link to="/app/affiliate/orders" className="btn btn-ghost btn-sm">Ouvrir</Link>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </Card>

      <Card>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <strong>Groupes du marché du gros</strong>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggle('groups')}>
            {opened.groups ? 'Masquer' : 'Cliquer pour voir'}
          </button>
        </div>
        {opened.groups ? (
          groups.length === 0 ? (
            <EmptyState icon="building" title="Aucun groupe" body="Les groupes de gros apparaîtront ici." />
          ) : (
            <ul className="stack gap-8" style={{ margin: '12px 0 0', padding: 0, listStyle: 'none' }}>
              {groups.map((g) => (
                <li key={g.id} className="row between" style={{ gap: 12 }}>
                  <span className="row" style={{ gap: 10, minWidth: 0 }}>
                    <img
                      className="row-thumb"
                      src={g.image || marcheCategoryImage(g.category)}
                      alt=""
                      loading="lazy"
                    />
                    <span>
                      <strong>{g.name}</strong>
                      <small className="muted" style={{ display: 'block' }}>
                        {g.supplier ? `${g.supplier} · ` : ''}
                        {g.wilaya ? `${g.wilaya} · ` : ''}
                        {g.price != null ? fmtDA(g.price) : 'Prix sur demande'}
                      </small>
                    </span>
                  </span>
                  <Link to="/app/marche-dz" className="btn btn-ghost btn-sm">Ouvrir</Link>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </Card>
    </div>
  )
}
