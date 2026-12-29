import { useCallback, useEffect, useState } from 'react'
import { api, fmtDA, fmtDateTime, numberFmt } from '../../api.js'
import { Card, CardHeader, EmptyState, Icon, Modal, Pagination, Spinner, useToast } from '../../components.jsx'
import { COMMISSION_LABELS, CommissionPill, OrderStatusPill, STATUS_LABELS } from '../affiliate/Orders.jsx'

const NEXT_STATUS = {
  new: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  shipped: ['delivered', 'returned'],
  delivered: ['returned'],
  cancelled: [],
  returned: [],
}

const FILTERS = [
  { key: '', label: 'Toutes' },
  { key: 'new', label: 'Nouvelles' },
  { key: 'confirmed', label: 'Confirmées' },
  { key: 'shipped', label: 'Expédiées' },
  { key: 'delivered', label: 'Livrées' },
  { key: 'cancelled', label: 'Annulées' },
  { key: 'returned', label: 'Retournées' },
]

export default function AffiliateOrdersAdmin() {
  const toast = useToast()
  const [data, setData] = useState(null)
  const [status, setStatus] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [detailId, setDetailId] = useState(null)
  const [detail, setDetail] = useState(null)
  const [nextStatus, setNextStatus] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async (overrides = {}) => {
    const params = new URLSearchParams({
      page: String(overrides.page || page),
      perPage: '25',
    })
    const st = overrides.status ?? status
    const q = overrides.query ?? query
    if (st) params.set('status', st)
    if (q) params.set('q', q)
    setLoading(true)
    try {
      setData(await api(`/api/admin/affiliate/orders?${params.toString()}`))
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [page, status, query, toast])

  useEffect(() => { load() }, [load])

  const openDetail = async (id) => {
    setDetailId(id)
    setDetail(null)
    setNote('')
    try {
      const res = await api(`/api/affiliate/orders/${id}`)
      setDetail(res)
      setNextStatus(NEXT_STATUS[res.order.status]?.[0] || '')
    } catch (err) {
      toast.push(err.message, 'error')
      setDetailId(null)
    }
  }

  const changeStatus = async () => {
    if (!nextStatus) return
    setBusy(true)
    try {
      await api(`/api/admin/affiliate/orders/${detail.order.id}/status`, {
        method: 'POST',
        body: { status: nextStatus, note },
      })
      toast.push(`Statut : ${STATUS_LABELS[nextStatus]}`, 'success')
      setDetailId(null)
      load()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const rows = data?.rows || []
  const counts = data?.counts || {}
  const options = detail ? NEXT_STATUS[detail.order.status] || [] : []

  return (
    <Card>
      <CardHeader
        title="Suivi des commandes"
        subtitle={data ? `${numberFmt(data.total)} commande(s) — chaque changement de statut est historisé` : 'Chargement…'}
        actions={
          <div className="row gap-8">
            <input
              className="input input-sm"
              placeholder="Numéro, client, téléphone, produit"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); load({ query, page: 1 }) } }}
              style={{ maxWidth: 240 }}
            />
            <button className="btn btn-secondary btn-sm" onClick={() => { setPage(1); load({ query, page: 1 }) }}>Chercher</button>
          </div>
        }
      />

      <div className="row gap-8 wrap mb-12">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            className={`btn btn-sm ${status === f.key ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => { setStatus(f.key); setPage(1); load({ status: f.key, page: 1 }) }}
          >
            {f.label}
            <span className="small muted"> {f.key ? numberFmt(counts[f.key] || 0) : numberFmt(Object.values(counts).reduce((a, b) => a + b, 0))}</span>
          </button>
        ))}
      </div>

      {loading && !data ? <Spinner label="Chargement des commandes…" /> : null}
      {data && rows.length === 0 ? (
        <EmptyState icon="list" title="Aucune commande" body="Les commandes des affiliés apparaîtront ici." />
      ) : null}

      {rows.length ? (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Numéro</th>
                  <th>Affilié</th>
                  <th>Client</th>
                  <th>Produit</th>
                  <th className="num">Total</th>
                  <th className="num">Commission</th>
                  <th>Statut</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((o, i) => (
                  <tr key={o.id}>
                    <td><strong>{o.number}</strong></td>
                    <td className="small muted">{data.affiliates?.[i]?.email || '—'}</td>
                    <td>
                      <strong>{o.customerName}</strong>
                      <br /><span className="small muted">{o.customerPhone}</span>
                    </td>
                    <td className="small">{o.productName}<br /><span className="muted">{o.items.length ? `${o.quantity} article(s) · panier` : `${o.quantity} × ${fmtDA(o.sellPrice)}`}</span></td>
                    <td className="num">{fmtDA(o.total)}</td>
                    <td className="num">
                      {fmtDA(o.commission)}
                      <br /><CommissionPill status={o.commissionStatus} />
                    </td>
                    <td><OrderStatusPill status={o.status} /></td>
                    <td className="muted small">{fmtDateTime(o.createdAt)}</td>
                    <td className="right"><button className="btn btn-ghost btn-sm" onClick={() => openDetail(o.id)}>Gérer</button></td>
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

      <Modal open={Boolean(detailId)} onClose={() => setDetailId(null)} title="Commande" wide>
        {!detail ? <Spinner label="Chargement…" /> : (
          <div className="stack gap-12">
            <div className="row between wrap gap-8">
              <strong>{detail.order.number}</strong>
              <div className="row gap-8">
                <OrderStatusPill status={detail.order.status} />
                <CommissionPill status={detail.order.commissionStatus} />
              </div>
            </div>

            {detail.order.items.length ? (
              <section className="panel">
                <h3>Articles du panier</h3>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>Produit</th><th className="num">Quantité</th><th className="num">Prix de vente</th><th className="num">Sous-total</th></tr>
                    </thead>
                    <tbody>
                      {detail.order.items.map((it) => (
                        <tr key={`${it.productId}-${it.sellPrice}`}>
                          <td>{it.name}</td>
                          <td className="num">{it.quantity}</td>
                          <td className="num">{fmtDA(it.sellPrice)}</td>
                          <td className="num">{fmtDA(it.sellPrice * it.quantity)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}
            <dl className="detail-grid">
              <div><dt>Produit</dt><dd>{detail.order.productName}</dd></div>
              <div><dt>Quantité</dt><dd>{detail.order.quantity}</dd></div>
              <div><dt>Prix de vente</dt><dd>{fmtDA(detail.order.sellPrice)}</dd></div>
              <div><dt>Prix de base</dt><dd>{fmtDA(detail.order.basePrice)}</dd></div>
              <div><dt>Livraison</dt><dd>{detail.order.deliveryType === 'office' ? 'Bureau' : 'Porte'} · {fmtDA(detail.order.deliveryFee)}</dd></div>
              <div><dt>Total</dt><dd>{fmtDA(detail.order.total)}</dd></div>
              <div><dt>Commission</dt><dd>{fmtDA(detail.order.commission)} ({COMMISSION_LABELS[detail.order.commissionStatus]})</dd></div>
              <div><dt>Client</dt><dd>{detail.order.customerName} · {detail.order.customerPhone}</dd></div>
              <div><dt>Wilaya</dt><dd>{detail.order.wilayaName || detail.order.wilayaCode}</dd></div>
              <div><dt>Commune</dt><dd>{detail.order.communeName || '—'}</dd></div>
              <div><dt>Adresse</dt><dd>{detail.order.address || '—'}</dd></div>
              <div><dt>Note client</dt><dd>{detail.order.note || '—'}</dd></div>
            </dl>

            <section className="panel">
              <h3>Historique</h3>
              <ul className="notes">
                {detail.events.map((e) => (
                  <li key={e.id}>
                    <p><strong>{STATUS_LABELS[e.status] || e.status}</strong>{e.note ? ` — ${e.note}` : ''}</p>
                    <span className="small muted">{fmtDateTime(e.changedAt)}</span>
                  </li>
                ))}
                {!detail.events.length ? <li className="small muted">Aucun évènement.</li> : null}
              </ul>
            </section>

            {options.length ? (
              <div className="stack gap-8">
                <label className="field">
                  <span className="field-label">Nouveau statut</span>
                  <select className="input" value={nextStatus} onChange={(e) => setNextStatus(e.target.value)}>
                    <option value="">Choisir</option>
                    {options.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Note (facultative)</span>
                  <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Motif ou précision" />
                </label>
                <button className="btn btn-primary" onClick={changeStatus} disabled={!nextStatus || busy}>
                  {busy ? 'Enregistrement…' : 'Appliquer le statut'}
                </button>
              </div>
            ) : (
              <p className="small muted">Aucun changement de statut possible pour une commande annulée ou retournée.</p>
            )}
          </div>
        )}
      </Modal>
    </Card>
  )
}
