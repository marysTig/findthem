import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDA, numberFmt } from '../../api.js'
import { useCart } from '../../cart.jsx'
import { Card, EmptyState, Icon, Pagination, Spinner, useToast } from '../../components.jsx'

function ProductThumb({ product }) {
  if (product.image) {
    return <img className="product-thumb" src={product.image} alt={product.name} loading="lazy" />
  }
  return (
    <div className="product-thumb product-thumb-empty">
      <Icon name="globe" size={22} />
    </div>
  )
}

export default function AffiliateCatalog() {
  const toast = useToast()
  const cart = useCart()
  const [data, setData] = useState(null)
  const [categories, setCategories] = useState([])
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (overrides = {}) => {
    const params = new URLSearchParams({ page: String(overrides.page || page), perPage: '24' })
    const q = overrides.query ?? query
    const cat = overrides.category ?? category
    if (q) params.set('q', q)
    if (cat) params.set('category', cat)
    setLoading(true)
    try {
      const res = await api(`/api/affiliate/catalog?${params.toString()}`)
      setData(res)
      if (res.categories?.length) setCategories(res.categories)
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

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Affiliate marketing</span>
          <h1>Catalogue produits</h1>
          <p className="muted">
            Choisissez un produit, fixez votre prix de vente et commandez pour un client.
            Le prix affiché est le prix de base : aucune marge n'est ajoutée.
          </p>
        </div>
        <div className="row gap-8 wrap">
          <Link to="/app/affiliate/cart" className="btn btn-primary">
            <Icon name="billing" size={16} /> Panier ({cart.count})
          </Link>
          <Link to="/app/affiliate/orders" className="btn btn-secondary">
            <Icon name="list" size={16} /> Mes commandes
          </Link>
        </div>
      </header>

      <Card>
        <div className="result-filters">
          <input
            className="input grow"
            placeholder="Rechercher un produit (nom, catégorie)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') search() }}
          />
          <select
            className="input"
            value={category}
            onChange={(e) => { setCategory(e.target.value); setPage(1); load({ category: e.target.value, page: 1 }) }}
            style={{ maxWidth: 240 }}
          >
            <option value="">Toutes les catégories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <button className="btn btn-primary" onClick={search}>
            <Icon name="search" size={16} /> Rechercher
          </button>
        </div>
        {data ? (
          <p className="small muted mt-12">
            {numberFmt(data.total)} produit(s) actif(s)
            {data.total === 0 ? ' — importez le catalogue depuis l’admin.' : ''}
          </p>
        ) : null}
      </Card>

      {loading && !data ? <Spinner label="Chargement du catalogue…" /> : null}

      {data && data.rows.length === 0 ? (
        <EmptyState
          icon="globe"
          title="Aucun produit disponible"
          body="Le catalogue est vide pour cette recherche. Un produit désactivé par l'admin n'est pas visible ici."
        />
      ) : null}

      {data && data.rows.length ? (
        <>
          <div className="product-grid">
            {data.rows.map((p) => (
              <Card key={p.id} className="product-card">
                <Link to={`/app/affiliate/p/${p.id}`} className="product-media">
                  <ProductThumb product={p} />
                </Link>
                <div className="product-body">
                  <span className="small muted">{p.category || 'Sans catégorie'}</span>
                  <Link to={`/app/affiliate/p/${p.id}`} className="product-name">{p.name}</Link>
                  <div className="row between wrap gap-8">
                    <span className="small muted">Prix de base</span>
                    <strong>{fmtDA(p.basePrice)}</strong>
                  </div>
                  <div className="row gap-8 wrap">
                    <Link to={`/app/affiliate/p/${p.id}`} className="btn btn-ghost btn-sm">
                      Voir la fiche
                    </Link>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        const res = cart.add(p, 1)
                        if (res.ok) toast.push(`${p.name} ajouté au panier`, 'success')
                        else toast.push(res.message, 'error')
                      }}
                    >
                      <Icon name="plus" size={14} /> Au panier
                    </button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
          <Pagination
            page={data.page}
            pages={data.pages}
            total={data.total}
            onChange={(p) => { setPage(p); load({ page: p }) }}
          />
        </>
      ) : null}
    </div>
  )
}
