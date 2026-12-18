import { useState } from 'react'
import { api, numberFmt } from '../../api.js'
import { buildProductRows, errorsCsv, downloadText } from '../../lib/affiliateCsv.js'
import { Card, CardHeader, EmptyState, Icon, useToast } from '../../components.jsx'

const BATCH = 500

export default function AffiliateImport({ onImported }) {
  const toast = useToast()
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState(null)
  const [serverErrors, setServerErrors] = useState([])
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })

  const pickFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setBusy(true)
    setResult(null)
    setServerErrors([])
    try {
      const text = await file.text()
      const built = buildProductRows(text)
      setFileName(file.name)
      setParsed(built)
      if (!built.rows.length) {
        toast.push('Aucune ligne valide dans ce fichier.', 'error')
      } else {
        toast.push(`${numberFmt(built.rows.length)} ligne(s) valide(s) sur ${numberFmt(built.total)}.`, 'success')
      }
    } catch (err) {
      toast.push(`Lecture impossible : ${err.message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const run = async () => {
    if (!parsed?.rows.length) return
    setBusy(true)
    setServerErrors([])
    setProgress({ done: 0, total: parsed.rows.length })
    let created = 0
    let updated = 0
    const skipped = []
    try {
      for (let i = 0; i < parsed.rows.length; i += BATCH) {
        const slice = parsed.rows.slice(i, i + BATCH)
        // eslint-disable-next-line no-await-in-loop
        const res = await api('/api/admin/affiliate/products/import', { method: 'POST', body: { rows: slice } })
        created += Number(res.created || 0)
        updated += Number(res.updated || 0)
        for (const s of res.skipped || []) skipped.push({ line: '', sawa9ly_id: s.sawa9ly_id, name: s.name, reason: s.reason })
        setProgress({ done: Math.min(i + slice.length, parsed.rows.length), total: parsed.rows.length })
      }
      setResult({ created, updated })
      setServerErrors(skipped)
      toast.push(`Import terminé : ${numberFmt(created)} créé(s), ${numberFmt(updated)} mis à jour.`, 'success')
      onImported?.()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const report = () => {
    const rows = [...(parsed?.errors || []).filter((e) => !e.ignored), ...serverErrors]
    downloadText(`agent-fox-import-erreurs-${new Date().toISOString().slice(0, 10)}.csv`, errorsCsv(rows))
  }

  const invalidCount = (parsed?.errors || []).filter((e) => !e.ignored).length
  const ignoredImages = (parsed?.errors || []).filter((e) => e.ignored).length
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <div className="stack gap-20">
      <Card>
        <CardHeader
          title="Import du catalogue (CSV)"
          subtitle="UTF-8, séparateur virgule. Upsert sur sawa9ly_id : un produit absent du fichier n'est jamais supprimé."
          actions={
            <label className="btn btn-primary btn-sm" style={{ cursor: 'pointer' }}>
              <Icon name="download" size={15} /> Choisir un fichier
              <input type="file" accept=".csv,text/csv" onChange={pickFile} hidden />
            </label>
          }
        />
        <div className="alert alert-info slim">
          <Icon name="alert" size={15} />
          Colonnes : <code>name, description, image, category, is_active, created_at, price, images, subcategory, sawa9ly_id</code>.
          <code>price</code> = prix de base, aucune marge ajoutée. <code>images</code> = JSON d'URL, la 1re est la photo principale.
          Seules les URL <code>https://</code> sont acceptées.
        </div>

        {!parsed ? (
          <EmptyState
            icon="download"
            title="Aucun fichier chargé"
            body="Choisissez un fichier CSV. L'aperçu s'affiche avant tout envoi en base."
          />
        ) : (
          <div className="stack gap-12 mt-12">
            <div className="row between wrap gap-8">
              <strong>{fileName}</strong>
              <span className="small muted">
                {numberFmt(parsed.total)} ligne(s) · {numberFmt(parsed.rows.length)} valide(s) · {numberFmt(invalidCount)} ignorée(s)
                {ignoredImages ? ` · ${numberFmt(ignoredImages)} image(s) non https` : ''}
              </span>
            </div>

            <div className="row gap-8 wrap">
              <button className="btn btn-primary" onClick={run} disabled={busy || !parsed.rows.length}>
                <Icon name="download" size={15} /> {busy ? 'Import en cours…' : `Importer ${numberFmt(parsed.rows.length)} produit(s)`}
              </button>
              <button className="btn btn-ghost" onClick={report} disabled={!invalidCount && !serverErrors.length}>
                <Icon name="download" size={15} /> Rapport des lignes ignorées
              </button>
            </div>

            {progress.total ? (
              <div className="stack gap-4">
                <div className="progress"><span style={{ width: `${percent}%` }} /></div>
                <span className="small muted">{numberFmt(progress.done)} / {numberFmt(progress.total)} ({percent}%) — lots de {BATCH}</span>
              </div>
            ) : null}

            {result ? (
              <div className="alert alert-success slim">
                <Icon name="check" size={15} />
                {numberFmt(result.created)} produit(s) créé(s), {numberFmt(result.updated)} mis à jour
                {serverErrors.length ? `, ${numberFmt(serverErrors.length)} ligne(s) refusée(s) par la base` : ''}.
              </div>
            ) : null}

            {parsed.rows.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>sawa9ly_id</th><th>Nom</th><th>Catégorie</th><th>Prix de base</th><th>Images</th><th>Actif</th></tr>
                  </thead>
                  <tbody>
                    {parsed.rows.slice(0, 10).map((r) => (
                      <tr key={r.sawa9ly_id}>
                        <td>{r.sawa9ly_id}</td>
                        <td><strong>{r.name}</strong></td>
                        <td className="muted">{r.category || '—'}</td>
                        <td className="num">{r.base_price.toLocaleString('fr-FR')} DA</td>
                        <td className="num">{r.images.length}</td>
                        <td>{r.is_active ? <span className="pill pill-green">actif</span> : <span className="pill pill-gray">inactif</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        )}
      </Card>

      {invalidCount || serverErrors.length ? (
        <Card>
          <CardHeader
            title="Lignes ignorées"
            subtitle="Ces lignes n'ont pas été importées. Le fichier reste inchangé en base."
            actions={<button className="btn btn-secondary btn-sm" onClick={report}><Icon name="download" size={15} /> Télécharger</button>}
          />
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Ligne</th><th>sawa9ly_id</th><th>Nom</th><th>Raison</th></tr></thead>
              <tbody>
                {[...parsed?.errors || [], ...serverErrors].filter((e) => !e.ignored).slice(0, 100).map((e, i) => (
                  <tr key={`${e.line}-${e.sawa9ly_id}-${i}`}>
                    <td className="muted">{e.line || '—'}</td>
                    <td>{e.sawa9ly_id || '—'}</td>
                    <td>{e.name || '—'}</td>
                    <td className="small">{e.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}
    </div>
  )
}
