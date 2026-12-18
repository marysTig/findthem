import { useCallback, useEffect, useState } from 'react'
import { api, downloadCsv, fmtDA, numberFmt } from '../../api.js'
import { Card, CardHeader, EmptyState, Icon, Spinner, useToast } from '../../components.jsx'

export default function AffiliateSummary() {
  const toast = useToast()
  const [rows, setRows] = useState(null)

  const load = useCallback(async () => {
    try {
      const res = await api('/api/admin/affiliate/summary')
      setRows(res.rows)
    } catch (err) {
      toast.push(err.message, 'error')
      setRows([])
    }
  }, [toast])

  useEffect(() => { load() }, [load])

  const exportCsv = () => {
    if (!rows?.length) return
    downloadCsv(
      `agent-fox-affilies-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Affilié', 'Email', 'Commandes', 'Commission en attente', 'Commission validée', 'Montant en attente', 'Montant validé'],
      rows.map((r) => [
        r.fullName || '', r.email || '', r.ordersCount,
        r.pendingCount, r.approvedCount, r.pendingAmount, r.approvedAmount,
      ]),
    )
  }

  const totals = (rows || []).reduce(
    (acc, r) => ({
      orders: acc.orders + r.ordersCount,
      pending: acc.pending + r.pendingAmount,
      approved: acc.approved + r.approvedAmount,
    }),
    { orders: 0, pending: 0, approved: 0 },
  )

  return (
    <Card>
      <CardHeader
        title="Affiliés et commissions"
        subtitle="Commission validée quand la commande est livrée, annulée si elle est annulée ou retournée."
        actions={
          <button className="btn btn-secondary btn-sm" onClick={exportCsv} disabled={!rows?.length}>
            <Icon name="download" size={15} /> Exporter
          </button>
        }
      />
      {!rows ? <Spinner label="Chargement des affiliés…" /> : rows.length === 0 ? (
        <EmptyState icon="leads" title="Aucun affilié avec commande" body="Les affiliés apparaissent dès leur première commande." />
      ) : (
        <>
          <div className="stat-grid mb-12">
            <div className="stat"><span className="stat-label">Commandes</span><strong className="stat-value">{numberFmt(totals.orders)}</strong></div>
            <div className="stat"><span className="stat-label">Commission en attente</span><strong className="stat-value">{fmtDA(totals.pending)}</strong></div>
            <div className="stat"><span className="stat-label">Commission validée</span><strong className="stat-value">{fmtDA(totals.approved)}</strong></div>
            <div className="stat"><span className="stat-label">Affiliés</span><strong className="stat-value">{numberFmt(rows.length)}</strong></div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Affilié</th>
                  <th className="num">Commandes</th>
                  <th className="num">En attente</th>
                  <th className="num">Validées</th>
                  <th className="num">Annulées</th>
                  <th className="num">Montant en attente</th>
                  <th className="num">Montant validé</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.affiliateId}>
                    <td>
                      <strong>{r.fullName || '—'}</strong>
                      <br /><span className="small muted">{r.email || '—'}</span>
                    </td>
                    <td className="num">{numberFmt(r.ordersCount)}</td>
                    <td className="num">{numberFmt(r.pendingCount)}</td>
                    <td className="num">{numberFmt(r.approvedCount)}</td>
                    <td className="num">{numberFmt(r.cancelledCount)}</td>
                    <td className="num">{fmtDA(r.pendingAmount)}</td>
                    <td className="num">{fmtDA(r.approvedAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted mt-12">
            Aucun versement n'est suivi ici : ces montants sont les commissions calculées, pas des paiements.
          </p>
        </>
      )}
    </Card>
  )
}
