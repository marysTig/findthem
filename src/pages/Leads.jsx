import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, downloadExport, fmtDate, numberFmt } from '../api.js'
import { useAuth } from '../auth.js'
import {
  Card, CardHeader, EmptyState, Icon, LeadDrawer, Modal, Pagination, ScorePill, Spinner, StatusPill, useToast,
} from '../components.jsx'

const STATUSES = [
  { key: '', label: 'Tous les prospects' },
  { key: 'new', label: 'Nouveaux' },
  { key: 'contacted', label: 'Contactés' },
  { key: 'interested', label: 'Intéressés' },
  { key: 'converted', label: 'Convertis' },
]

export default function Leads() {
  const { session } = useAuth()
  const toast = useToast()
  const limits = session?.plan?.limits || {}

  const [data, setData] = useState(null)
  const [lists, setLists] = useState([])
  const [status, setStatus] = useState('')
  const [statusFilter] = useState('')
  const [query, setQuery] = useState('')
  const [listId, setListId] = useState(0)
  const [page, setPage] = useState(1)
  const [selection, setSelection] = useState(() => new Set())
  const [detailId, setDetailId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [listModal, setListModal] = useState(false)
  const [listName, setListName] = useState('')
  const [format, setFormat] = useState('csv')
  const [busy, setBusy] = useState('')

  const load = useCallback(async (overrides = {}) => {
    const params = new URLSearchParams({
      page: String(overrides.page || page),
      perPage: '25',
    })
    const q = overrides.query ?? query
    const st = overrides.status ?? status
    const list = overrides.listId ?? listId
    if (q) params.set('q', q)
    if (st) params.set('status', st)
    if (list) params.set('listId', String(list))

    setLoading(true)
    try {
      const [saved, listData] = await Promise.all([api(`/api/saved?${params.toString()}`), api('/api/lists')])
      setData(saved)
      setLists(listData.lists)
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setLoading(false)
    }
  }, [page, query, status, listId, toast])

  useEffect(() => { load() }, [load])
  useEffect(() => { setStatus(statusFilter) }, [statusFilter])

  const changeStatus = (key) => {
    setStatus(key)
    setPage(1)
    setSelection(new Set())
    load({ status: key, page: 1 })
  }

  const changeList = (id) => {
    setListId(id)
    setPage(1)
    setSelection(new Set())
    load({ listId: id, page: 1 })
  }

  const toggleRow = (id) => {
    setSelection((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const rows = data?.rows || []
  const allOnPage = rows.length > 0 && rows.every((r) => selection.has(r.savedId))
  const toggleAll = () => {
    setSelection((prev) => {
      const next = new Set(prev)
      if (allOnPage) rows.forEach((r) => next.delete(r.savedId))
      else rows.forEach((r) => next.add(r.savedId))
      return next
    })
  }

  const updateStatus = async (savedId, value) => {
    try {
      await api(`/api/saved/${savedId}`, { method: 'PATCH', body: { status: value } })
      toast.push('Statut mis à jour', 'success')
      load()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  const removeSelected = async () => {
    if (!selection.size) return
    setBusy('delete')
    try {
      const res = await api('/api/saved/bulk-delete', { method: 'POST', body: { ids: [...selection] } })
      toast.push(`${res.removed} prospect(s) retiré(s) de votre espace de travail`, 'success')
      setSelection(new Set())
      load()
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  const createList = async () => {
    if (!listName.trim()) return
    try {
      await api('/api/lists', { method: 'POST', body: { name: listName } })
      setListName('')
      setListModal(false)
      toast.push('Liste créée', 'success')
      load()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  const deleteList = async (id) => {
    try {
      await api(`/api/lists/${id}`, { method: 'DELETE' })
      toast.push('Liste supprimée', 'success')
      if (listId === id) changeList(0)
      else load()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  const addToList = async (targetListId) => {
    if (!selection.size) return
    try {
      const res = await api(`/api/lists/${targetListId}/items`, { method: 'POST', body: { savedIds: [...selection] } })
      toast.push(`${res.added} prospect(s) ajouté(s) à la liste`, 'success')
      load()
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  const exportSelection = async () => {
    setBusy('export')
    try {
      const scope = listId ? 'list' : 'saved'
      const res = await downloadExport({
        format,
        scope,
        listId: listId || undefined,
        savedIds: selection.size ? [...selection] : undefined,
      })
      toast.push(`${res.count} prospect(s) exporté(s)${res.skipped ? ` — ${res.skipped} fiche(s) ignorée(s)` : ''}`, 'success')
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Espace de travail</span>
          <h1>Gestion des prospects</h1>
          <p className="muted">Tous les prospects que vous avez enregistrés, avec statuts, notes privées et listes personnalisées.</p>
        </div>
        <div className="row gap-8">
          <Link to="/app/search" className="btn btn-primary"><Icon name="search" size={16} /> Trouver de nouveaux prospects</Link>
        </div>
      </header>

      <div className="tabs-bar">
        {STATUSES.map((s) => (
          <button
            key={s.key}
            className={`tab ${status === s.key ? 'active' : ''}`}
            onClick={() => changeStatus(s.key)}
          >
            {s.label}
            <span className="tab-count">
              {s.key ? numberFmt(data?.counts?.[s.key] || 0) : numberFmt(data?.total || 0)}
            </span>
          </button>
        ))}
      </div>

      <div className="grid-leads">
        <Card className="lists-card">
          <CardHeader
            title="Listes de prospects"
            actions={
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setListModal(true)}
                disabled={limits.lists === false}
                title={limits.lists === false ? 'Les listes enregistrées font partie du plan Growth' : ''}
              >
                <Icon name="plus" size={15} /> Nouvelle
              </button>
            }
          />
          {limits.lists === false ? (
            <div className="alert alert-warn slim">
              <Icon name="alert" size={15} /> Les listes font partie du plan Growth. <Link className="link" to="/app/billing">Comparer les plans</Link>
            </div>
          ) : null}
          <button className={`list-item ${!listId ? 'active' : ''}`} onClick={() => changeList(0)}>
            <Icon name="leads" size={16} /> Tous les prospects enregistrés
          </button>
          {lists.map((l) => (
            <div key={l.id} className={`list-item ${listId === l.id ? 'active' : ''}`}>
              <button className="list-select" onClick={() => changeList(l.id)}>
                <Icon name="list" size={16} /> <span>{l.name}</span>
                <span className="muted small">{l.itemCount}</span>
              </button>
              <button className="icon-btn small" aria-label={`Supprimer ${l.name}`} onClick={() => deleteList(l.id)}>
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
          {!lists.length && limits.lists !== false ? <p className="small muted">Aucune liste. Créez-en une pour regrouper les prospects par campagne.</p> : null}
        </Card>

        <Card>
          <CardHeader
            title={listId ? lists.find((l) => l.id === listId)?.name || 'Liste' : 'Prospects enregistrés'}
            subtitle={`${numberFmt(data?.total || 0)} prospect(s) dans cette vue`}
            actions={
              <>
                <select className="input input-sm" value={format} onChange={(e) => setFormat(e.target.value)}>
                  <option value="csv">CSV</option>
                  <option value="xlsx" disabled={limits.xlsx === false}>Excel</option>
                </select>
                <button className="btn btn-secondary btn-sm" onClick={exportSelection} disabled={busy === 'export'}>
                  <Icon name="download" size={15} /> {selection.size ? `Exporter ${selection.size}` : 'Exporter'}
                </button>
                <button className="btn btn-danger btn-sm" onClick={removeSelected} disabled={!selection.size || busy === 'delete'}>
                  <Icon name="trash" size={15} /> Retirer
                </button>
              </>
            }
          />

          <div className="result-filters">
            <input
              className="input input-sm grow"
              placeholder="Rechercher dans les prospects enregistrés…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { setPage(1); load({ query, page: 1 }) } }}
            />
            <button className="btn btn-ghost btn-sm" onClick={() => { setPage(1); load({ query, page: 1 }) }}>Rechercher</button>
            {limits.lists !== false && lists.length ? (
              <select
                className="input input-sm"
                value=""
                onChange={(e) => { if (e.target.value) addToList(Number(e.target.value)) }}
                disabled={!selection.size}
                title={!selection.size ? 'Sélectionnez d’abord des prospects' : 'Ajouter la sélection à une liste'}
              >
                <option value="">Ajouter la sélection à…</option>
                {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            ) : null}
          </div>

          {loading ? <Spinner label="Chargement des prospects enregistrés…" /> : rows.length === 0 ? (
            <EmptyState
              icon="leads"
              title="Aucun prospect enregistré ici"
              body="Enregistrez des prospects depuis une recherche pour construire votre pipeline."
              action={<Link to="/app/search" className="btn btn-primary btn-sm">Trouver de nouveaux prospects</Link>}
            />
          ) : (
            <div className="table-wrap">
              <table className="table table-leads">
                <thead>
                  <tr>
                    <th className="check"><input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Tout sélectionner" /></th>
                    <th>Entreprise</th>
                    <th>Catégorie</th>
                    <th>Lieu</th>
                    <th>Contact</th>
                    <th>Score</th>
                    <th>Statut</th>
                    <th>Enregistré le</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.savedId} className={selection.has(row.savedId) ? 'selected' : ''}>
                      <td className="check">
                        <input
                          type="checkbox"
                          checked={selection.has(row.savedId)}
                          onChange={() => toggleRow(row.savedId)}
                          aria-label={`Sélectionner ${row.lead.name}`}
                        />
                      </td>
                      <td>
                        <button className="link-btn" onClick={() => setDetailId(row.lead.id)}>
                          <strong>{row.lead.name}</strong>
                        </button>
                      </td>
                      <td className="muted">{row.lead.categoryLabel}</td>
                      <td className="muted">{[row.lead.city, row.lead.country].filter(Boolean).join(', ') || '—'}</td>
                      <td className="small">
                        <div>{row.lead.phone || <span className="muted">Sans téléphone</span>}</div>
                        <div className="muted">{row.lead.email || 'Sans email'}</div>
                      </td>
                      <td><ScorePill score={row.lead.qualityScore} showBand={false} /></td>
                      <td>
                        {limits.crm === false ? (
                          <StatusPill status={row.status} />
                        ) : (
                          <select
                            className="input input-sm"
                            value={row.status}
                            onChange={(e) => updateStatus(row.savedId, e.target.value)}
                            aria-label="Statut du prospect"
                          >
                            <option value="new">Nouveau</option>
                            <option value="contacted">Contacté</option>
                            <option value="interested">Intéressé</option>
                            <option value="converted">Converti</option>
                          </select>
                        )}
                      </td>
                      <td className="muted">{fmtDate(row.savedAt)}</td>
                      <td className="right">
                        <button className="icon-btn small" onClick={() => setDetailId(row.lead.id)} aria-label="Ouvrir le prospect">
                          <Icon name="chevron" size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {limits.crm === false ? (
            <div className="alert alert-warn slim">
              <Icon name="alert" size={15} /> Mettre à jour les statuts et ajouter des notes privées fait partie du plan Pro.{' '}
              <Link className="link" to="/app/billing">Comparer les plans</Link>
            </div>
          ) : null}

          <Pagination
            page={data?.page || 1}
            pages={data?.pages || 1}
            total={data?.total || 0}
            onChange={(p) => { setPage(p); load({ page: p }) }}
          />
        </Card>
      </div>

      <Modal
        open={listModal}
        onClose={() => setListModal(false)}
        title="Nouvelle liste de prospects"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setListModal(false)}>Annuler</button>
            <button className="btn btn-primary" onClick={createList} disabled={!listName.trim()}>Créer la liste</button>
          </>
        }
      >
        <label className="field">
          <span className="field-label">Nom de la liste</span>
          <input
            className="input"
            value={listName}
            onChange={(e) => setListName(e.target.value)}
            placeholder="ex. Restaurants T1 — Alger"
            autoFocus
          />
        </label>
      </Modal>

      <LeadDrawer leadId={detailId} onClose={() => setDetailId(null)} onChanged={() => load()} />
    </div>
  )
}
