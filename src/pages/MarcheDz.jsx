import { useCallback, useEffect, useState } from 'react'
import { api, fmtDA, numberFmt } from '../api.js'
import { Card, EmptyState, Icon, Modal, Pagination, Spinner, useToast } from '../components.jsx'

function GroupMedia({ group }) {
  if (group.image) {
    return <img className="marche-media-img" src={group.image} alt={group.name} loading="lazy" />
  }
  const letter = (group.name || '?').trim().slice(0, 1).toUpperCase()
  return (
    <div className="marche-media-fallback" aria-hidden="true">
      <span>{letter}</span>
    </div>
  )
}

function GroupDetail({ group, onClose }) {
  if (!group) return null
  const extras = Object.entries(group.extra || {}).filter(([, value]) => value)
  return (
    <Modal open={Boolean(group)} onClose={onClose} title={group.name} wide footer={<button className="btn btn-primary" onClick={onClose}>Fermer</button>}>
      <div className="marche-detail stack gap-16">
        <div className="marche-detail-media">
          <GroupMedia group={group} />
          {group.category ? <span className="marche-tag">{group.category}</span> : null}
        </div>

        {group.description ? <p dir="auto" className="marche-detail-desc">{group.description}</p> : null}

        <div className="marche-detail-grid">
          {group.supplier ? (
            <div className="marche-detail-item">
              <span className="marche-detail-label"><Icon name="building" size={14} /> Fournisseur</span>
              <strong>{group.supplier}</strong>
            </div>
          ) : null}
          {group.wilaya ? (
            <div className="marche-detail-item">
              <span className="marche-detail-label"><Icon name="pin" size={14} /> Wilaya</span>
              <strong>{group.wilaya}</strong>
            </div>
          ) : null}
          {group.price != null ? (
            <div className="marche-detail-item">
              <span className="marche-detail-label"><Icon name="billing" size={14} /> Prix indicatif</span>
              <strong>{fmtDA(group.price)}</strong>
            </div>
          ) : null}
          {group.phone ? (
            <div className="marche-detail-item">
              <span className="marche-detail-label"><Icon name="phone" size={14} /> Téléphone</span>
              <a href={`tel:${group.phone.replace(/\s+/g, '')}`} className="link"><strong>{group.phone}</strong></a>
            </div>
          ) : null}
        </div>

        {group.items.length ? (
          <div className="stack gap-8">
            <strong>Produits du groupe</strong>
            <div className="marche-items">
              {group.items.map((item, i) => (
                <span key={`${item}-${i}`} className="marche-item" dir="auto">{item}</span>
              ))}
            </div>
          </div>
        ) : null}

        {extras.length ? (
          <dl className="detail-grid">
            {extras.map(([key, value]) => (
              <div key={key}><dt>{key}</dt><dd>{String(value)}</dd></div>
            ))}
          </dl>
        ) : null}

        <div className="row gap-8 wrap">
          {group.link ? (
            <a className="btn btn-primary" href={group.link} target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={16} /> Ouvrir le groupe
            </a>
          ) : null}
          {group.phone ? (
            <a className="btn btn-secondary" href={`tel:${group.phone.replace(/\s+/g, '')}`}>
              <Icon name="phone" size={16} /> Appeler le fournisseur
            </a>
          ) : null}
        </div>
      </div>
    </Modal>
  )
}

export default function MarcheDzPage() {
  const toast = useToast()
  const [data, setData] = useState(null)
  const [categories, setCategories] = useState([])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [active, setActive] = useState(null)

  const load = useCallback(async (overrides = {}) => {
    const p = overrides.page ?? page
    const q = overrides.query ?? query
    const cat = overrides.category ?? category
    const params = new URLSearchParams({ page: String(p), perPage: '24' })
    if (q.trim()) params.set('q', q.trim())
    if (cat) params.set('category', cat)
    setLoading(true)
    try {
      const res = await api(`/api/marche/groups?${params.toString()}`)
      setData(res)
      setCategories(res.categories || [])
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [page, query, category, toast])

  useEffect(() => { load() }, [load])

  const search = () => {
    setPage(1)
    load({ page: 1 })
  }

  const pickCategory = (value) => {
    setCategory(value)
    setPage(1)
    load({ category: value, page: 1 })
  }

  const rows = data?.rows || []

  return (
    <div className="page stack gap-20 marche-page">
      <section className="marche-hero">
        <div className="marche-hero-glow" aria-hidden="true" />
        <div className="marche-hero-body">
          <span className="eyebrow light">Marché du gros · Algérie</span>
          <h1>Marché algérien</h1>
          <p>
            Découvrez les groupes de produits en gros disponibles en Algérie : fournisseurs,
            prix indicatifs et contacts, mis à jour par l'équipe AGENT FOX.
          </p>
          <div className="marche-hero-stats">
            <span className="marche-hero-stat">
              <strong>{data ? numberFmt(data.total) : '—'}</strong>
              <small>groupe(s)</small>
            </span>
            <span className="marche-hero-stat">
              <strong>{numberFmt(categories.length)}</strong>
              <small>catégorie(s)</small>
            </span>
          </div>
        </div>
        <span className="marche-hero-mark" aria-hidden="true"><Icon name="building" size={34} /></span>
      </section>

      <Card className="marche-controls">
        <div className="result-filters">
          <input
            className="input grow"
            placeholder="Rechercher un groupe, un fournisseur, une wilaya…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') search() }}
          />
          <button className="btn btn-primary" onClick={search}>
            <Icon name="search" size={16} /> Rechercher
          </button>
        </div>
        {categories.length ? (
          <div className="marche-chips" role="tablist" aria-label="Catégories">
            <button
              type="button"
              className={`marche-chip ${category === '' ? 'active' : ''}`}
              onClick={() => pickCategory('')}
            >
              Tous
            </button>
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                className={`marche-chip ${category === c ? 'active' : ''}`}
                onClick={() => pickCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
        ) : null}
      </Card>

      {loading && !data ? <Spinner label="Chargement du marché…" /> : null}

      {data && rows.length === 0 ? (
        <EmptyState
          icon="building"
          title="Aucun groupe disponible"
          body={query.trim() || category
            ? 'Aucun groupe ne correspond à ce filtre. Essayez une autre recherche.'
            : 'Les groupes du marché algérien apparaîtront ici dès leur import par l’admin.'}
        />
      ) : null}

      {rows.length ? (
        <>
          <div className="marche-grid">
            {rows.map((g) => {
              const cardBody = (
                <>
                  <div className="marche-media">
                    <GroupMedia group={g} />
                    {g.category ? <span className="marche-tag">{g.category}</span> : null}
                  </div>
                  <div className="marche-card-body">
                    <h3 className="marche-card-title" dir="auto">{g.name}</h3>
                    {g.description ? <p className="marche-card-desc" dir="auto">{g.description}</p> : null}
                    <div className="marche-meta">
                      {g.supplier ? <span><Icon name="building" size={13} /> {g.supplier}</span> : null}
                      {g.wilaya ? <span><Icon name="pin" size={13} /> {g.wilaya}</span> : null}
                      {g.phone ? <span><Icon name="phone" size={13} /> {g.phone}</span> : null}
                    </div>
                    {g.items.length ? (
                      <div className="marche-items-preview">
                        {g.items.slice(0, 3).map((item, i) => (
                          <span key={`${item}-${i}`} className="marche-item small" dir="auto">{item}</span>
                        ))}
                        {g.items.length > 3 ? <span className="marche-item-more">+{g.items.length - 3}</span> : null}
                      </div>
                    ) : null}
                    <div className="marche-card-foot">
                      {g.price != null ? <strong className="marche-price">{fmtDA(g.price)}</strong> : <span className="small muted">Prix sur demande</span>}
                      {g.link ? (
                        <span className="marche-open">Ouvrir le groupe <Icon name="external" size={14} /></span>
                      ) : (
                        <span className="marche-open">Voir le groupe <Icon name="chevron" size={14} /></span>
                      )}
                    </div>
                  </div>
                </>
              )
              return g.link ? (
                <a
                  key={g.id}
                  className="marche-card"
                  href={g.link}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {cardBody}
                </a>
              ) : (
                <button key={g.id} type="button" className="marche-card" onClick={() => setActive(g)}>
                  {cardBody}
                </button>
              )
            })}
          </div>
          <Pagination
            page={data.page}
            pages={data.pages}
            total={data.total}
            onChange={(p) => { setPage(p); load({ page: p }) }}
          />
        </>
      ) : null}

      <GroupDetail group={active} onClose={() => setActive(null)} />
    </div>
  )
}
