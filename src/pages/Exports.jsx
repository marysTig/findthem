import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, downloadExport, fmtDateTime, numberFmt, providerLabel } from '../api.js'
import { useAuth } from '../auth.js'
import { Card, CardHeader, EmptyState, Icon, Spinner, useToast } from '../components.jsx'

export default function Exports() {
  const { session } = useAuth()
  const toast = useToast()
  const limits = session?.plan?.limits || {}
  const [data, setData] = useState(null)
  const [format, setFormat] = useState('csv')
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    api('/api/exports')
      .then(setData)
      .catch((err) => toast.push(err.message, 'error'))
  }, [toast])

  useEffect(() => { load() }, [load])

  const exportAllSaved = async () => {
    setBusy(true)
    try {
      const res = await downloadExport({ format, scope: 'saved' })
      toast.push(`${res.count} prospect(s) exporté(s)`, 'success')
      load()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Espace de travail</span>
          <h1>Exports</h1>
          <p className="muted">Tous les fichiers que vous avez générés, plus les exports CSV et Excel à la demande.</p>
        </div>
      </header>

      <Card>
        <CardHeader title="Exporter vos prospects enregistrés" subtitle="Les fichiers sont générés à partir de vos prospects enregistrés actuels." />
        <div className="row gap-8 wrap">
          <select className="input" value={format} onChange={(e) => setFormat(e.target.value)} style={{ maxWidth: 220 }}>
            <option value="csv">CSV (.csv)</option>
            <option value="xlsx" disabled={limits.xlsx === false}>Excel (.xlsx){limits.xlsx === false ? ' — Growth' : ''}</option>
          </select>
          <button className="btn btn-primary" onClick={exportAllSaved} disabled={busy}>
            <Icon name="download" size={16} /> {busy ? 'Préparation…' : 'Exporter les prospects enregistrés'}
          </button>
          <Link to="/app/leads" className="btn btn-ghost">Choisir des prospects précis</Link>
        </div>
        <div className="alert alert-info slim mt-12">
          <Icon name="shield" size={16} />
          <span>
            Les fiches ne sont exportées que si les données sont réelles. Aucune fiche n'est inventée et chaque fichier indique sa source.
          </span>
        </div>
      </Card>

      <Card>
        <CardHeader title="Historique des exports" subtitle="Journal des fichiers générés." />
        {!data ? <Spinner label="Chargement de l’historique…" /> : data.exports.length === 0 ? (
          <EmptyState icon="export" title="Aucun export pour l’instant" body="Générez un fichier CSV ou Excel pour le voir ici." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Fichier</th><th>Portée</th><th>Format</th><th className="num">Prospects</th><th>Source</th><th>Créé le</th></tr>
              </thead>
              <tbody>
                {data.exports.map((e) => (
                  <tr key={e.id}>
                    <td><strong>{e.filename}</strong></td>
                    <td className="muted">{e.scopeLabel || e.scope}</td>
                    <td><span className="pill pill-gray">{e.format.toUpperCase()}</span></td>
                    <td className="num">{numberFmt(e.leadsCount)}</td>
                    <td className="muted">{providerLabel(e.provider)}</td>
                    <td className="muted">{fmtDateTime(e.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
