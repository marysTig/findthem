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
      toast.push(`Exported ${res.count} lead(s)`, 'success')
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
          <span className="eyebrow">Workspace</span>
          <h1>Exports</h1>
          <p className="muted">Every file you generated, plus on-demand CSV and Excel exports.</p>
        </div>
      </header>

      <Card>
        <CardHeader title="Export your saved leads" subtitle="Files are generated from your current saved leads." />
        <div className="row gap-8 wrap">
          <select className="input" value={format} onChange={(e) => setFormat(e.target.value)} style={{ maxWidth: 220 }}>
            <option value="csv">CSV (.csv)</option>
            <option value="xlsx" disabled={limits.xlsx === false}>Excel (.xlsx){limits.xlsx === false ? ' — Growth' : ''}</option>
          </select>
          <button className="btn btn-primary" onClick={exportAllSaved} disabled={busy}>
            <Icon name="download" size={16} /> {busy ? 'Preparing…' : 'Export saved leads'}
          </button>
          <Link to="/app/leads" className="btn btn-ghost">Choose specific leads</Link>
        </div>
        <div className="alert alert-info slim mt-12">
          <Icon name="shield" size={16} />
          <span>
            Records are exported only from providers that permit commercial export. OpenStreetMap data carries the
            required “© OpenStreetMap contributors (ODbL)” attribution column; demo records are written with an
            explicit “DEMO SAMPLE — not a real business” data-type column.
          </span>
        </div>
      </Card>

      <Card>
        <CardHeader title="Export history" subtitle="Audit trail of generated files." />
        {!data ? <Spinner label="Loading history…" /> : data.exports.length === 0 ? (
          <EmptyState icon="export" title="No exports yet" body="Generate a CSV or Excel file to see it here." />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>File</th><th>Scope</th><th>Format</th><th className="num">Leads</th><th>Source</th><th>Created</th></tr>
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
