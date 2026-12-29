import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, downloadCsv, fmtDate, fmtDA, fmtDateTime, numberFmt } from '../../api.js'
import { Card, CardHeader, EmptyState, Icon, Modal, Pagination, Spinner, useToast } from '../../components.jsx'

export const STATUS_LABELS = {
  new: 'Nouvelle',
  confirmed: 'Confirmée',
  shipped: 'Expédiée',
  delivered: 'Livrée',
  cancelled: 'Annulée',
  returned: 'Retournée',
}

export const STATUS_TONES = {
  new: 'blue',
  confirmed: 'amber',
  shipped: 'purple',
  delivered: 'green',
  cancelled: 'gray',
  returned: 'red',
}

export const COMMISSION_LABELS = {
  pending: 'En attente',
  approved: 'Validée',
  cancelled: 'Annulée',
}

const COMMISSION_TONES = { pending: 'amber', approved: 'green', cancelled: 'gray' }

const TABS = [
  { key: '', label: 'Toutes' },
  { key: 'new', label: 'Nouvelles' },
  { key: 'confirmed', label: 'Confirmées' },
  { key: 'shipped', label: 'Expédiées' },
  { key: 'delivered', label: 'Livrées' },
  { key: 'cancelled', label: 'Annulées' },
  { key: 'returned', label: 'Retournées' },
]

export function OrderStatusPill({ status }) {
  return (
    <span className={`pill pill-${STATUS_TONES[status] || 'gray'}`}>
      {STATUS_LABELS[status] || status}
    </span>
  )
}

export function CommissionPill({ status }) {
  return (
    <span className={`pill pill-${COMMISSION_TONES[status] || 'gray'}`}>
      {COMMISSION_LABELS[status] || status}
    </span>
  )
}

export default function AffiliateOrders() {
  const toast = useToast()
  const [data, setData] = useState(null)
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState(null)
  const [detailId, setDetailId] = useState(null)

  const load = useCallback(async (overrides = {}) => {
    const st = overrides.status ?? status
    const p = overrides.page ?? page
    const params = new URLSearchParams({ page: String(p), perPage: '25' })
    if (st) params.set('status', st)
    setLoading(true)
    try {
      setData(await api(`/api/affiliate/orders?${params.toString()}`))
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [status, page, toast])

  useEffect(() => { load() }, [load])

  const openDetail = async (id) => {
    setDetailId(id)
    setDetail(null)
    try {
      setDetail(await api(`/api/affiliate/orders/${id}`))
    } catch (err) {
      toast.push(err.message, 'error')
      setDetailId(null)
    }
  }

  const cancel = async (order) => {
    if (!window.confirm(`Annuler la commande ${order.number} ?`)) return
    setBusy(true)
    try {
      await api(`/api/affiliate/orders/${order.id}/cancel`, { method: 'POST', body: {} })
      toast.push(`Commande ${order.number} annulée`, 'success')
      setDetailId(null)
      load()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const exportAll = async () => {
    setBusy(true)
    try {
      const collected = []
      for (let p = 1; p <= 40; p += 1) {
        const params = new URLSearchParams({ page: String(p), perPage: '100' })
        if (status) params.set('status', status)
        const res = await api(`/api/affiliate/orders?${params.toString()}`)
        collected.push(...res.rows)
        if (p >= res.pages) break
      }
      if (!collected.length) {
        toast.push('Aucune commande à exporter.', 'info')
        return
      }
      downloadCsv(
        `agent-fox-commandes-${new Date().toISOString().slice(0, 10)}.csv`,
        ['Numéro', 'Date', 'Produit', 'Quantité', 'Prix de vente', 'Livraison', 'Total', 'Commission', 'Statut commission', 'Statut', 'Client', 'Téléphone', 'Wilaya', 'Commune', 'Adresse'],
        collected.map((o) => [
          o.number,
          String(o.createdAt || '').slice(0, 10),
          o.productName,
          o.quantity,
          o.sellPrice,
          o.deliveryFee,
          o.total,
          o.commission,
          COMMISSION_LABELS[o.commissionStatus] || o.commissionStatus,
          STATUS_LABELS[o.status] || o.status,
          o.customerName,
          o.customerPhone,
          o.wilayaName || o.wilayaCode,
          o.communeName || '',
          o.address || '',
        ]),
      )
      toast.push(`${collected.length} commande(s) exportée(s)`, 'success')
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const rows = data?.rows || []
  const counts = data?.counts || {}

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Affiliate marketing</span>
          <h1>Mes commandes</h1>
          <p className="muted">
            Suivez chaque commande et sa commission. Une commande est confirmée dès sa création ;
            seul l'admin peut ensuite changer son statut.
          </p>
        </div>
        <div className="row gap-8">
          <Link to="/app/affiliate" className="btn btn-secondary">
            <Icon name="globe" size={16} /> Catalogue
          </Link>
          <button className="btn btn-primary" onClick={exportAll} disabled={busy}>
            <Icon name="download" size={16} /> Exporter en CSV
          </button>
        </div>
      </header>

      <div className="tabs-bar">
        {TABS.map((t) => (
          <button
            key={t.key}
            className={`tab ${status === t.key ? 'active' : ''}`}
            onClick={() => { setStatus(t.key); setPage(1); load({ status: t.key, page: 1 }) }}
          >
            {t.label}
            <span className="tab-count">
              {t.key ? numberFmt(counts[t.key] || 0) : numberFmt(Object.values(counts).reduce((a, b) => a + b, 0))}
            </span>
          </button>
        ))}
      </div>

      <Card>
        <CardHeader
          title="Commandes"
          subtitle={data ? `${numberFmt(data.total)} commande(s)` : 'Chargement…'}
          actions={
            <button className="btn btn-ghost btn-sm" onClick={() => load()}>
              <Icon name="refresh" size={14} /> Actualiser
            </button>
          }
        />
        {loading && !data ? <Spinner label="Chargement des commandes…" /> : null}
        {data && rows.length === 0 ? (
          <EmptyState
            icon="list"
            title="Aucune commande"
            body="Créez une commande depuis la fiche produit pour la voir ici."
            action={<Link to="/app/affiliate" className="btn btn-primary btn-sm">Ouvrir le catalogue</Link>}
          />
        ) : null}
        {rows.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Numéro</th>
                  <th>Produit</th>
                  <th>Client</th>
                  <th>Livraison</th>
                  <th className="num">Total</th>
                  <th className="num">Commission</th>
                  <th>Statut</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o.id}>
                    <td><strong>{o.number}</strong><br /><span className="small muted">{o.items.length ? `${o.quantity} article(s) · panier` : `${o.quantity} × ${fmtDA(o.sellPrice)}`}</span></td>
                    <td>{o.productName}</td>
                    <td>
                      <strong>{o.customerName}</strong>
                      <br /><span className="small muted">{o.customerPhone}</span>
                    </td>
                    <td className="small muted">
                      {o.wilayaName || o.wilayaCode} · {o.deliveryType === 'office' ? 'Bureau' : 'Porte'}
                      <br />{fmtDA(o.deliveryFee)}
                    </td>
                    <td className="num">{fmtDA(o.total)}</td>
                    <td className="num">
                      {fmtDA(o.commission)}
                      <br /><CommissionPill status={o.commissionStatus} />
                    </td>
                    <td><OrderStatusPill status={o.status} /></td>
                    <td className="muted small">{fmtDate(o.createdAt)}</td>
                    <td className="right">
                      <div className="row gap-4">
                        <button className="btn btn-ghost btn-sm" onClick={() => openDetail(o.id)}>Détail</button>
                        {o.status === 'new' ? (
                          <button className="btn btn-danger btn-sm" onClick={() => cancel(o)} disabled={busy}>
                            Annuler
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <Pagination
          page={data?.page || 1}
          pages={data?.pages || 1}
          total={data?.total || 0}
          onChange={(p) => { setPage(p); load({ page: p }) }}
        />
      </Card>

      <Modal open={Boolean(detailId)} onClose={() => setDetailId(null)} title="Détail de la commande" wide>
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
              <div><dt>Total client</dt><dd>{fmtDA(detail.order.total)}</dd></div>
              <div><dt>Commission</dt><dd>{fmtDA(detail.order.commission)}</dd></div>
              <div><dt>Client</dt><dd>{detail.order.customerName}</dd></div>
              <div><dt>Téléphone</dt><dd>{detail.order.customerPhone}</dd></div>
              <div><dt>Wilaya</dt><dd>{detail.order.wilayaName || detail.order.wilayaCode}</dd></div>
              <div><dt>Commune</dt><dd>{detail.order.communeName || '—'}</dd></div>
              <div><dt>Adresse</dt><dd>{detail.order.address || '—'}</dd></div>
              <div><dt>Note</dt><dd>{detail.order.note || '—'}</dd></div>
              <div><dt>Créée le</dt><dd>{fmtDateTime(detail.order.createdAt)}</dd></div>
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

            {detail.order.status === 'new' ? (
              <button className="btn btn-danger" onClick={() => cancel(detail.order)} disabled={busy}>
                Annuler cette commande
              </button>
            ) : null}
          </div>
        )}
      </Modal>
    </div>
  )
}
