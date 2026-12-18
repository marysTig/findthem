import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDA, numberFmt } from '../../api.js'
import { Card, CardHeader, EmptyState, Icon, Pagination, Spinner, useToast } from '../../components.jsx'

export default function AffiliateCatalogue() {
  const toast = useToast()
  const [data, setData] = useState(null)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState('')
  const [page, setPage] = useState(1)
  const [selection, setSelection] = useState(() => new Set())
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (overrides = {}) => {
    const params = new URLSearchParams({
      page: String(overrides.page || page),
      q: overrides.query ?? query,
      active: overrides.active ?? active,
    })
    setLoading(true)
    try {
      setData(await api(`/api/admin/affiliate/products?${params.toString()}`))
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [page, query, active, toast])

  useEffect(() => { load() }, [load])

  const rows = data?.rows || []
  const allOnPage = rows.length > 0 && rows.every((r) => selection.has(r.id))
  const toggleRow = (id) => setSelection((prev) => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const toggleAll = () => setSelection((prev) => {
    const next = new Set(prev)
    if (allOnPage) rows.forEach((r) => next.delete(r.id))
    else rows.forEach((r) => next.add(r.id))
    return next
  })

  const setActiveFor = async (ids, value) => {
    if (!ids.length) return
    setBusy(true)
    try {
      const res = await api('/api/admin/affiliate/products/active', { method: 'POST', body: { ids, active: value } })
      toast.push(`${res.updated} produit(s) ${value ? 'activé(s)' : 'désactivé(s)'}`, 'success')
      setSelection(new Set())
      load()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Catalogue produits"
        subtitle={data ? `${numberFmt(data.total)} produit(s) — les produits inactifs ne sont pas visibles par les affiliés` : 'Chargement…'}
        actions={
          <div className="row gap-8">
            <input
              className="input input-sm"
              placeholder="Nom, catégorie ou sawa9ly_id"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); load({ query, page: 1 }) } }}
              style={{ maxWidth: 240 }}
            />
            <select
              className="input input-sm"
              value={active}
              onChange={(e) => { setActive(e.target.value); setPage(1); load({ active: e.target.value, page: 1 }) }}
            >
              <option value="">Tous</option>
              <option value="1">Actifs</option>
              <option value="0">Inactifs</option>
            </select>
            <button className="btn btn-secondary btn-sm" onClick={() => { setPage(1); load({ page: 1 }) }}>Chercher</button>
          </div>
        }
      />

      <div className="row between wrap gap-8 mb-12">
        <span className="small muted">{selection.size ? `${selection.size} sélectionné(s)` : 'Cochez des produits pour agir en masse'}</span>
        <div className="row gap-8">
          <button className="btn btn-secondary btn-sm" disabled={!selection.size || busy} onClick={() => setActiveFor([...selection], true)}>
            Activer la sélection
          </button>
          <button className="btn btn-ghost btn-sm" disabled={!selection.size || busy} onClick={() => setActiveFor([...selection], false)}>
            Désactiver la sélection
          </button>
        </div>
      </div>

      {loading && !data ? <Spinner label="Chargement du catalogue…" /> : null}
      {data && rows.length === 0 ? (
        <EmptyState icon="globe" title="Aucun produit" body="Importez un fichier CSV dans l'onglet Import." />
      ) : null}

      {rows.length ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th className="check"><input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Tout sélectionner" /></th>
                  <th>Produit</th>
                  <th>Catégorie</th>
                  <th className="num">Prix de base</th>
                  <th>État</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.id} className={selection.has(p.id) ? 'selected' : ''}>
                    <td className="check">
                      <input type="checkbox" checked={selection.has(p.id)} onChange={() => toggleRow(p.id)} aria-label={`Sélectionner ${p.name}`} />
                    </td>
                    <td>
                      <div className="row gap-8">
                        {p.image ? <img className="row-thumb" src={p.image} alt="" loading="lazy" /> : <span className="row-thumb row-thumb-empty" />}
                        <div>
                          <Link className="link" to={`/app/affiliate/p/${p.id}`}><strong>{p.name}</strong></Link>
                          <br /><span className="small muted">#{p.sawa9lyId}{p.subcategory ? ` · ${p.subcategory}` : ''}</span>
                        </div>
                      </div>
                    </td>
                    <td className="muted">{p.category || '—'}</td>
                    <td className="num">{fmtDA(p.basePrice)}</td>
                    <td>{p.isActive ? <span className="pill pill-green">actif</span> : <span className="pill pill-gray">inactif</span>}</td>
                    <td className="right">
                      <button
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => setActiveFor([p.id], !p.isActive)}
                      >
                        {p.isActive ? 'Désactiver' : 'Activer'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={data.page}
            pages={data.pages}
            total={data.total}
            onChange={(p) => { setPage(p); load({ page: p }) }}
          />
        </>
      ) : null}
    </Card>
  )
}
