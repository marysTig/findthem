import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, numberFmt } from '../../api.js'
import { Card, CardHeader, EmptyState, Icon, Spinner, useToast } from '../../components.jsx'

const asText = (value) => (value == null ? '' : String(value))

export default function AffiliateRates() {
  const toast = useToast()
  const [rows, setRows] = useState([])
  const [configured, setConfigured] = useState(0)
  const [edits, setEdits] = useState({})
  const [selection, setSelection] = useState(() => new Set())
  const [bulkOffice, setBulkOffice] = useState('')
  const [bulkHome, setBulkHome] = useState('')
  const [query, setQuery] = useState('')
  const [onlyMissing, setOnlyMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api('/api/admin/affiliate/rates')
      setRows(res.rows)
      setConfigured(res.configured)
      setEdits({})
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => { load() }, [load])

  const office = (row) => (edits[row.code] ? edits[row.code].office : asText(row.priceOffice))
  const home = (row) => (edits[row.code] ? edits[row.code].home : asText(row.priceHome))

  const edit = (row, key, value) => {
    setEdits((prev) => {
      const current = prev[row.code] || { office: asText(row.priceOffice), home: asText(row.priceHome) }
      return { ...prev, [row.code]: { ...current, [key]: value } }
    })
  }

  const applyBulk = (targets) => {
    if (!targets.length) return
    if (!bulkOffice && !bulkHome) {
      toast.push('Saisissez au moins un prix à appliquer.', 'info')
      return
    }
    setEdits((prev) => {
      const next = { ...prev }
      for (const row of targets) {
        const current = next[row.code] || { office: asText(row.priceOffice), home: asText(row.priceHome) }
        next[row.code] = {
          office: bulkOffice === '' ? current.office : bulkOffice,
          home: bulkHome === '' ? current.home : bulkHome,
        }
      }
      return next
    })
    toast.push(`Prix appliqués à ${targets.length} wilaya(s). Pensez à enregistrer.`, 'success')
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((r) => {
      if (onlyMissing && (r.priceOffice != null || r.priceHome != null)) return false
      if (!q) return true
      return String(r.code).includes(q) || r.name.toLowerCase().includes(q) || String(r.nameAr || '').includes(query.trim())
    })
  }, [rows, query, onlyMissing])

  const toggleAll = () => {
    setSelection((prev) => {
      const next = new Set(prev)
      const all = filtered.length > 0 && filtered.every((r) => next.has(r.code))
      if (all) filtered.forEach((r) => next.delete(r.code))
      else filtered.forEach((r) => next.add(r.code))
      return next
    })
  }

  const save = async () => {
    const payload = Object.entries(edits).map(([code, value]) => ({
      wilaya_code: Number(code),
      price_office: value.office === '' ? null : Number(value.office),
      price_home: value.home === '' ? null : Number(value.home),
    }))
    if (!payload.length) return
    const bad = payload.find((r) =>
      (r.price_office != null && (!Number.isFinite(r.price_office) || r.price_office < 0)) ||
      (r.price_home != null && (!Number.isFinite(r.price_home) || r.price_home < 0)),
    )
    if (bad) {
      toast.push('Un prix saisi est invalide. Utilisez un nombre positif ou laissez vide.', 'error')
      return
    }
    setBusy(true)
    try {
      const res = await api('/api/admin/affiliate/rates', { method: 'POST', body: { rows: payload } })
      toast.push(`${res.saved} tarif(s) enregistré(s)`, 'success')
      await load()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const editedCount = Object.keys(edits).length
  const selectedRows = filtered.filter((r) => selection.has(r.code))

  return (
    <Card>
      <CardHeader
        title="Tarifs de livraison"
        subtitle={`Prix en DA. Un prix vide = livraison indisponible. ${numberFmt(configured)} wilaya(s) configurée(s) sur ${rows.length || 69}.`}
        actions={
          <div className="row gap-8">
            <button className="btn btn-ghost btn-sm" onClick={load} disabled={busy}>
              <Icon name="refresh" size={14} /> Recharger
            </button>
            <button className="btn btn-primary btn-sm" onClick={save} disabled={!editedCount || busy}>
              {busy ? 'Enregistrement…' : `Enregistrer${editedCount ? ` (${editedCount})` : ''}`}
            </button>
          </div>
        }
      />

      <div className="alert alert-info slim">
        <Icon name="alert" size={15} />
        58 wilayas au découpage de 2019, 69 au découpage de 2026. Les deux sont acceptés ; la validation bloque un code hors 1–69.
      </div>

      <div className="row gap-8 wrap mt-12">
        <input className="input input-sm" placeholder="Filtrer par code ou nom" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 240 }} />
        <label className="row gap-4 small">
          <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> Sans prix seulement
        </label>
        <span className="topbar-spacer" />
        <input className="input input-sm" type="number" min="0" placeholder="Bureau (DA)" value={bulkOffice} onChange={(e) => setBulkOffice(e.target.value)} style={{ maxWidth: 140 }} />
        <input className="input input-sm" type="number" min="0" placeholder="Porte (DA)" value={bulkHome} onChange={(e) => setBulkHome(e.target.value)} style={{ maxWidth: 140 }} />
        <button className="btn btn-secondary btn-sm" onClick={() => applyBulk(selectedRows.length ? selectedRows : filtered)}>
          {selectedRows.length ? `Appliquer à ${selectedRows.length} sélectionnée(s)` : 'Appliquer à toutes'}
        </button>
      </div>

      {loading ? <Spinner label="Chargement des tarifs…" /> : null}
      {!loading && filtered.length === 0 ? (
        <EmptyState icon="building" title="Aucune wilaya" body="Modifiez le filtre pour afficher les wilayas." />
      ) : null}

      {!loading && filtered.length ? (
        <div className="table-wrap mt-12">
          <table className="table">
            <thead>
              <tr>
                <th className="check"><input type="checkbox" onChange={toggleAll} checked={filtered.length > 0 && filtered.every((r) => selection.has(r.code))} aria-label="Tout sélectionner" /></th>
                <th>Code</th>
                <th>Wilaya</th>
                <th>Bureau (DA)</th>
                <th>Porte (DA)</th>
                <th>État</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const changed = Boolean(edits[r.code])
                return (
                  <tr key={r.code} className={changed ? 'selected' : ''}>
                    <td className="check">
                      <input
                        type="checkbox"
                        checked={selection.has(r.code)}
                        onChange={() => setSelection((prev) => {
                          const next = new Set(prev)
                          if (next.has(r.code)) next.delete(r.code)
                          else next.add(r.code)
                          return next
                        })}
                        aria-label={`Sélectionner ${r.name}`}
                      />
                    </td>
                    <td className="muted">{String(r.code).padStart(2, '0')}</td>
                    <td><strong>{r.name}</strong>{r.nameAr ? <span className="small muted"> · {r.nameAr}</span> : null}</td>
                    <td>
                      <input
                        className="input input-sm"
                        type="number"
                        min="0"
                        step="10"
                        value={office(r)}
                        placeholder="—"
                        onChange={(e) => edit(r, 'office', e.target.value)}
                        style={{ maxWidth: 130 }}
                      />
                    </td>
                    <td>
                      <input
                        className="input input-sm"
                        type="number"
                        min="0"
                        step="10"
                        value={home(r)}
                        placeholder="—"
                        onChange={(e) => edit(r, 'home', e.target.value)}
                        style={{ maxWidth: 130 }}
                      />
                    </td>
                    <td>
                      {office(r) === '' && home(r) === '' ? (
                        <span className="pill pill-gray">indisponible</span>
                      ) : (
                        <span className="pill pill-green">disponible</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </Card>
  )
}
