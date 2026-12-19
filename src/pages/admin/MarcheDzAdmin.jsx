import { useCallback, useEffect, useRef, useState } from 'react'
import { api, fmtDate, fmtDA, numberFmt } from '../../api.js'
import { Card, CardHeader, EmptyState, Icon, Pagination, Spinner, useToast } from '../../components.jsx'
import { buildGroupRows, importGroupRows } from '../../lib/marcheCsv.js'

export default function MarcheDzAdmin() {
  const toast = useToast()
  const inputRef = useRef(null)

  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [file, setFile] = useState(null)
  const [parsed, setParsed] = useState(null)
  const [serverSkipped, setServerSkipped] = useState(0)
  const [result, setResult] = useState(null)
  const [progress, setProgress] = useState({ done: 0, total: 0 })

  const [data, setData] = useState(null)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (overrides = {}) => {
    const p = overrides.page ?? page
    const q = overrides.query ?? query
    const params = new URLSearchParams({ page: String(p), perPage: '50' })
    if (q.trim()) params.set('q', q.trim())
    setLoading(true)
    try {
      setData(await api(`/api/admin/marche/groups?${params.toString()}`))
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [page, query, toast])

  useEffect(() => { load() }, [load])

  const readFile = async (picked) => {
    if (!picked) return
    if (!/\.csv$/i.test(picked.name) && picked.type && !/csv|text\/plain/i.test(picked.type)) {
      toast.push('Choisissez un fichier CSV (.csv).', 'error')
      return
    }
    setBusy(true)
    setResult(null)
    setServerSkipped(0)
    try {
      const text = await picked.text()
      const built = buildGroupRows(text)
      setFile({ name: picked.name, size: picked.size })
      setParsed(built)
      if (!built.rows.length) {
        toast.push('Aucune ligne valide dans ce fichier. Vérifiez la colonne « nom ».', 'error')
      } else {
        toast.push(`${numberFmt(built.rows.length)} groupe(s) prêt(s) à importer.`, 'success')
      }
    } catch (err) {
      toast.push(`Lecture impossible : ${err.message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const onDrop = (event) => {
    event.preventDefault()
    setDragging(false)
    if (busy) return
    const picked = event.dataTransfer?.files?.[0]
    readFile(picked)
  }

  const runImport = async () => {
    if (!parsed?.rows.length || busy) return
    setBusy(true)
    setResult(null)
    setServerSkipped(0)
    setProgress({ done: 0, total: parsed.rows.length })
    try {
      const res = await importGroupRows(parsed.rows, (done, total) => setProgress({ done, total }))
      setResult({ created: res.created, updated: res.updated })
      setServerSkipped(res.skipped)
      toast.push(`Import terminé : ${numberFmt(res.created)} créé(s), ${numberFmt(res.updated)} mis à jour.`, 'success')
      setParsed(null)
      setFile(null)
      setPage(1)
      load({ page: 1 })
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy(false)
      setProgress({ done: 0, total: 0 })
    }
  }

  const remove = async (group) => {
    if (!window.confirm(`Supprimer le groupe « ${group.name} » ?`)) return
    try {
      await api(`/api/admin/marche/groups/${group.id}`, { method: 'DELETE' })
      toast.push('Groupe supprimé', 'success')
      load()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  const reset = () => {
    if (busy) return
    setParsed(null)
    setFile(null)
    setResult(null)
    setServerSkipped(0)
    if (inputRef.current) inputRef.current.value = ''
  }

  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0
  const rows = data?.rows || []

  return (
    <div className="stack gap-20">
      <Card>
        <CardHeader
          title="Marché algérien"
          subtitle="Importez un fichier CSV de groupes. Les groupes sont visibles tout de suite par les utilisateurs."
          actions={
            <span className="pill pill-amber"><Icon name="building" size={13} /> {numberFmt(data?.total ?? 0)} groupe(s)</span>
          }
        />

        <div
          className={`marche-drop ${dragging ? 'dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false) }}
          onDrop={onDrop}
          onClick={() => !busy && inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!busy) inputRef.current?.click() } }}
          aria-label="Déposer un fichier CSV de groupes"
        >
          <span className="marche-drop-icon"><Icon name="download" size={26} /></span>
          <strong>{dragging ? 'Relâchez pour charger le fichier' : 'Glissez-déposez votre fichier CSV ici'}</strong>
          <span className="small muted">ou cliquez pour choisir un fichier .csv (UTF-8, virgule ou point-virgule)</span>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            hidden
            disabled={busy}
            onChange={(e) => { const picked = e.target.files?.[0]; e.target.value = ''; readFile(picked) }}
          />
        </div>

        <div className="alert alert-info slim mt-12">
          <Icon name="alert" size={15} />
          <span>
            Colonnes reconnues : <code>nom</code> (ou <code>groupe</code>), <code>categorie</code>, <code>description</code>,{' '}
            <code>image</code>, <code>prix</code>, <code>fournisseur</code>, <code>telephone</code>,{' '}
            <code>lien</code> (lien direct du groupe, ouvert au clic), <code>wilaya</code>,{' '}
            <code>produits</code>. Un réimport met à jour le groupe de même nom.
          </span>
        </div>

        {file ? (
          <div className="stack gap-12 mt-12">
            <div className="row between wrap gap-8">
              <strong>{file.name}</strong>
              <span className="small muted">
                {parsed ? (
                  <>
                    {numberFmt(parsed.total)} ligne(s) · {numberFmt(parsed.rows.length)} valide(s)
                    {parsed.errors.length ? ` · ${numberFmt(parsed.errors.length)} ignorée(s)` : ''}
                    {!parsed.mapped ? ' · en-tête non reconnu : 1re colonne = nom' : ''}
                  </>
                ) : 'Lecture…'}
              </span>
            </div>

            {parsed?.errors?.length ? (
              <div className="stack gap-4">
                {parsed.errors.slice(0, 5).map((e, i) => (
                  <span key={`${e.line}-${i}`} className="small muted">
                    Ligne {e.line} : {e.reason}{e.name ? ` — ${e.name}` : ''}
                  </span>
                ))}
                {parsed.errors.length > 5 ? (
                  <span className="small muted">… et {numberFmt(parsed.errors.length - 5)} autre(s).</span>
                ) : null}
              </div>
            ) : null}

            {parsed?.rows?.length ? (
              <>
                <div className="row gap-8 wrap">
                  <button className="btn btn-primary" onClick={runImport} disabled={busy}>
                    <Icon name="check" size={15} /> {busy ? 'Import en cours…' : `Importer ${numberFmt(parsed.rows.length)} groupe(s)`}
                  </button>
                  <button className="btn btn-ghost" onClick={reset} disabled={busy}>Annuler</button>
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>Groupe</th><th>Catégorie</th><th>Fournisseur</th><th>Wilaya</th><th className="num">Prix</th><th className="num">Produits</th></tr>
                    </thead>
                    <tbody>
                      {parsed.rows.slice(0, 8).map((r) => (
                        <tr key={r.name}>
                          <td><strong>{r.name}</strong></td>
                          <td className="muted">{r.category || '—'}</td>
                          <td className="muted">{r.supplier || '—'}</td>
                          <td className="muted">{r.wilaya || '—'}</td>
                          <td className="num">{r.price == null ? '—' : fmtDA(r.price)}</td>
                          <td className="num">{r.items.length}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {parsed.rows.length > 8 ? (
                  <span className="small muted">Aperçu des 8 premiers groupes sur {numberFmt(parsed.rows.length)}.</span>
                ) : null}
              </>
            ) : null}

            {progress.total ? (
              <div className="stack gap-4">
                <div className="progress"><span style={{ width: `${percent}%` }} /></div>
                <span className="small muted">{numberFmt(progress.done)} / {numberFmt(progress.total)} ({percent}%)</span>
              </div>
            ) : null}
          </div>
        ) : null}

        {result ? (
          <div className="alert alert-success slim mt-12">
            <Icon name="check" size={15} />
            {numberFmt(result.created)} groupe(s) créé(s), {numberFmt(result.updated)} mis à jour
            {serverSkipped ? `, ${numberFmt(serverSkipped)} ligne(s) ignorée(s)` : ''}.
          </div>
        ) : null}
      </Card>

      <Card>
        <CardHeader
          title="Groupes du marché algérien"
          subtitle={data ? `${numberFmt(data.total)} groupe(s) — visibles par les utilisateurs` : 'Chargement…'}
          actions={
            <div className="row gap-8">
              <input
                className="input input-sm"
                placeholder="Rechercher un groupe…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); load({ query, page: 1 }) } }}
                style={{ maxWidth: 240 }}
              />
              <button className="btn btn-secondary btn-sm" onClick={() => { setPage(1); load({ query, page: 1 }) }}>
                <Icon name="search" size={14} /> Chercher
              </button>
            </div>
          }
        />

        {loading && !data ? <Spinner label="Chargement des groupes…" /> : null}
        {data && rows.length === 0 ? (
          <EmptyState
            icon="building"
            title="Aucun groupe"
            body={query.trim() ? 'Aucun groupe ne correspond à cette recherche.' : 'Glissez un fichier CSV ci-dessus pour ajouter les groupes.'}
          />
        ) : null}

        {rows.length ? (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                                        <tr><th>Groupe</th><th>Catégorie</th><th>Fournisseur</th><th>Téléphone</th><th>Lien</th><th>Wilaya</th><th className="num">Produits</th><th>Mis à jour</th><th /></tr>
                </thead>
                <tbody>
                  {rows.map((g) => (
                    <tr key={g.id}>
                      <td>
                        <div className="row gap-8">
                          {g.image ? <img className="row-thumb" src={g.image} alt="" loading="lazy" /> : <span className="row-thumb row-thumb-empty" />}
                          <div>
                            <strong>{g.name}</strong>
                            {g.description ? <><br /><span className="small muted">{g.description.slice(0, 70)}{g.description.length > 70 ? '…' : ''}</span></> : null}
                          </div>
                        </div>
                      </td>
                      <td className="muted">{g.category || '—'}</td>
                      <td className="muted">{g.supplier || '—'}</td>
                      <td className="muted">{g.phone || '—'}</td>
                      <td>
                        {g.link ? (
                          <a className="link small" href={g.link} target="_blank" rel="noopener noreferrer">Ouvrir <Icon name="external" size={12} /></a>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      <td className="muted">{g.wilaya || '—'}</td>
                      <td className="num">{g.items.length}</td>
                      <td className="muted small">{fmtDate(g.updatedAt)}</td>
                      <td className="right">
                        <button className="btn btn-ghost btn-sm" onClick={() => remove(g)} aria-label={`Supprimer ${g.name}`}>
                          <Icon name="trash" size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} pages={data.pages} total={data.total} onChange={(p) => { setPage(p); load({ page: p }) }} />
          </>
        ) : null}
      </Card>
    </div>
  )
}
