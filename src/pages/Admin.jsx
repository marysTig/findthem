import { useCallback, useEffect, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { api, fmtDate, fmtDateTime, numberFmt, providerLabel } from '../api.js'
import { Card, CardHeader, EmptyState, Icon, Spinner, useToast } from '../components.jsx'
import { useAuth } from '../auth.js'
import AffiliateAdmin from './admin/AffiliateAdmin.jsx'
import MarcheDzAdmin from './admin/MarcheDzAdmin.jsx'

const TABS = [
  { key: 'overview', label: 'Vue d’ensemble', icon: 'dashboard' },
  { key: 'users', label: 'Utilisateurs', icon: 'leads' },
  { key: 'searches', label: 'Recherches', icon: 'search' },
  { key: 'leads', label: 'Catalogue', icon: 'globe' },
  { key: 'exports', label: 'Exports', icon: 'export' },
]

const PLAN_OPTIONS = [
  { id: 'basic', name: 'Base' },
  { id: 'starter', name: 'Starter' },
  { id: 'growth', name: 'Growth' },
  { id: 'pro', name: 'Pro' },
]

const STATUS_OPTIONS = ['trial', 'active', 'cancelled', 'suspended']

const statusTone = (status) =>
  ({ active: 'green', trial: 'amber', suspended: 'red', cancelled: 'gray' }[status] || 'gray')

// The Admin menu of the cpanel shows these three sections. The section is kept
// in the URL (?section=...) so the sidebar link and the page stay in sync.
const SECTIONS = [
  {
    key: 'leads',
    label: 'Prospects',
    icon: 'leads',
    note: 'Comptes, recherches, catalogue et exports.',
  },
  {
    key: 'affiliate',
    label: 'Marketing d’affiliation',
    icon: 'spark',
    note: 'Produit, formation et paiements.',
    children: [
      { key: 'produit', label: 'Produit', note: 'Offres et fiches produit.' },
      { key: 'formation', label: 'Formation affiliation', note: 'Cours et parcours affiliation.' },
      { key: 'paiements', label: 'Commande et paiements', note: 'Commandes et suivi des paiements.' },
    ],
  },
  {
    key: 'gros',
    label: 'Marché du gros',
    icon: 'building',
    note: 'Fournisseurs et marchés de gros.',
    children: [
      { key: 'marche-dz', label: 'Marché algérien', note: 'Groupes de gros importés par CSV.' },
    ],
  },
]

const SECTION_KEYS = SECTIONS.map((s) => s.key)

function Stat({ icon, tone, label, value, note }) {
  return (
    <Card className="stat">
      <div className="stat-top">
        <span className={`stat-icon ${tone}`}><Icon name={icon} size={18} /></span>
        {note ? <span className="muted small">{note}</span> : null}
      </div>
      <strong className="stat-value">{numberFmt(value)}</strong>
      <span className="stat-label">{label}</span>
    </Card>
  )
}

export default function Admin() {
  const { session } = useAuth()
  const toast = useToast()

  const [params] = useSearchParams()
  const requested = params.get('section')
  const section = SECTION_KEYS.includes(requested) ? requested : 'leads'
  const [tab, setTab] = useState('overview')
  const [overview, setOverview] = useState(null)
  const [users, setUsers] = useState(null)
  const [searches, setSearches] = useState(null)
  const [leads, setLeads] = useState(null)
  const [exportsData, setExportsData] = useState(null)
  const [error, setError] = useState('')

  const [query, setQuery] = useState('')
  const [leadQuery, setLeadQuery] = useState('')
  const [leadPage, setLeadPage] = useState(1)

  const [selected, setSelected] = useState(null)
  const [form, setForm] = useState({ plan: 'pro', planStatus: 'trial', credits: 0, adminNote: '' })
  const [busy, setBusy] = useState(false)

  const fail = useCallback((err) => {
    setError(err.message)
    toast.push(err.message, 'error')
  }, [toast])

  const loadOverview = useCallback(() => {
    setError('')
    api('/api/admin/overview').then(setOverview).catch(fail)
  }, [fail])

  const loadUsers = useCallback((q = '') => {
    setError('')
    api(`/api/admin/users?q=${encodeURIComponent(q)}`).then(setUsers).catch(fail)
  }, [fail])

  const loadSearches = useCallback(() => {
    setError('')
    api('/api/admin/searches').then(setSearches).catch(fail)
  }, [fail])

  const loadLeads = useCallback((q = '', page = 1) => {
    setError('')
    api(`/api/admin/leads?q=${encodeURIComponent(q)}&page=${page}`).then(setLeads).catch(fail)
  }, [fail])

  const loadExports = useCallback(() => {
    setError('')
    api('/api/admin/exports').then(setExportsData).catch(fail)
  }, [fail])

  useEffect(() => {
    if (tab === 'overview') {
      loadOverview()
      if (!users) loadUsers('')
    }
    if (tab === 'users') loadUsers(query)
    if (tab === 'searches') loadSearches()
    if (tab === 'leads') loadLeads(leadQuery, leadPage)
    if (tab === 'exports') loadExports()
  }, [tab, loadOverview, loadUsers, loadSearches, loadLeads, loadExports, query, leadQuery, leadPage])

  if (!session?.user?.isAdmin) return <Navigate to="/app" replace />

  const pickUser = (user) => {
    setSelected(user)
    setForm({
      plan: user.plan || 'pro',
      planStatus: user.planStatus || 'trial',
      credits: user.creditsRemaining ?? 0,
      adminNote: user.adminNote || '',
    })
  }

  const saveUser = async () => {
    if (!selected) return
    setBusy(true)
    try {
      await api(`/api/admin/users/${selected.id}`, {
        method: 'PATCH',
        body: {
          plan: form.plan,
          planStatus: form.planStatus,
          credits: Number(form.credits),
          adminNote: form.adminNote,
        },
      })
      toast.push('Compte mis à jour', 'success')
      setSelected(null)
      loadUsers(query)
      loadOverview()
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  const toggleRole = async () => {
    if (!selected) return
    const role = selected.role === 'admin' ? 'user' : 'admin'
    setBusy(true)
    try {
      await api(`/api/admin/users/${selected.id}/role`, { method: 'PATCH', body: { role } })
      toast.push(role === 'admin' ? 'Accès administrateur accordé' : 'Accès administrateur retiré', 'success')
      setSelected(null)
      loadUsers(query)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (kind, id, label) => {
    if (!window.confirm(`Supprimer ${label} ? Cette action est irréversible.`)) return
    try {
      await api(`/api/admin/${kind}/${id}`, { method: 'DELETE' })
      toast.push('Supprimé', 'success')
      if (kind === 'searches') loadSearches()
      if (kind === 'leads') loadLeads(leadQuery, leadPage)
      if (kind === 'exports') loadExports()
      loadOverview()
    } catch (err) {
      fail(err)
    }
  }

  const stats = overview?.stats || {}

  return (
    <div className="page stack gap-20 admin-console">
      <header className="page-head">
        <div>
          <span className="eyebrow">Administration</span>
          <h1>{section === 'affiliate' ? 'Marketing d’affiliation' : section === 'gros' ? 'Marché du gros' : 'Console d’administration'}</h1>
          <p className="muted">
            {section === 'affiliate'
              ? 'Import du catalogue, tarifs de livraison, commandes et commissions.'
              : section === 'gros'
                ? 'Import des groupes du marché algérien.'
                : 'Tous les comptes, recherches, prospects et exports de la plateforme.'}
          </p>
        </div>
        <span className="pill pill-amber"><Icon name="shield" size={14} /> Admin</span>
      </header>

      {error ? <div className="alert alert-error">{error}</div> : null}

      {section === 'affiliate' ? (
        <AffiliateAdmin />
      ) : null}

      {section === 'gros' ? (
        <MarcheDzAdmin />
      ) : null}

      {section === 'leads' ? (
        <div className="row gap-8 wrap">
          {TABS.map((t) => (
            <button
              key={t.key}
              className={`btn btn-sm ${tab === t.key ? 'btn-primary' : 'btn-ghost'}`}
              onClick={() => setTab(t.key)}
            >
              <Icon name={t.icon} size={15} /> {t.label}
            </button>
          ))}
        </div>
      ) : null}

      {section === 'leads' && tab === 'overview' ? (
        !overview ? <Spinner label="Chargement des statistiques…" /> : (
          <div className="stack gap-20">
            <div className="stat-grid">
              <Stat icon="leads" tone="blue" label="Comptes" value={stats.users} note={`${numberFmt(stats.admins)} admin`} />
              <Stat icon="spark" tone="green" label="Plans actifs" value={stats.activeUsers} note={`${numberFmt(stats.newUsers7d)} nouveaux / 7 j`} />
              <Stat icon="search" tone="slate" label="Recherches" value={stats.searches} note={`${numberFmt(stats.searches7d)} / 7 j`} />
              <Stat icon="globe" tone="purple" label="Prospects au catalogue" value={stats.businesses} note={`${numberFmt(stats.savedLeads)} enregistrés`} />
              <Stat icon="export" tone="slate" label="Exports" value={stats.exports} />
              <Stat icon="billing" tone="amber" label="Crédits dépensés" value={stats.creditsSpent} note={`${numberFmt(stats.creditsRemaining)} restants`} />
            </div>

            <div className="grid-main">
              <Card>
                <CardHeader title="Derniers comptes" subtitle="Inscriptions les plus récentes." actions={
                  <button className="btn btn-ghost btn-sm" onClick={() => setTab('users')}>Gérer les utilisateurs</button>
                } />
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>Utilisateur</th><th>Plan</th><th>Statut</th><th className="num">Crédits</th><th>Inscrit le</th></tr></thead>
                    <tbody>
                      {(users?.users || []).slice(0, 8).map((u) => (
                        <tr key={u.id}>
                          <td><strong>{u.fullName || '—'}</strong><br /><span className="small muted">{u.email}</span></td>
                          <td className="muted">{u.plan}</td>
                          <td><span className={`pill pill-${statusTone(u.planStatus)}`}>{u.planStatus}</span></td>
                          <td className="num">{numberFmt(u.creditsRemaining)}</td>
                          <td className="muted">{fmtDate(u.createdAt)}</td>
                        </tr>
                      ))}
                      {!users?.users?.length ? <tr><td colSpan={5} className="muted">Ouvrez l’onglet Utilisateurs pour charger les comptes.</td></tr> : null}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card>
                <CardHeader title="Plateforme" subtitle="Ce que cette console permet de faire." />
                <div className="stack gap-8">
                  <div className="source-row"><div><strong>Utilisateurs</strong><p className="small muted">Plan, crédits, statut, rôle admin.</p></div><Icon name="leads" size={16} /></div>
                  <div className="source-row"><div><strong>Recherches</strong><p className="small muted">Chaque recherche et ses crédits utilisés.</p></div><Icon name="search" size={16} /></div>
                  <div className="source-row"><div><strong>Catalogue</strong><p className="small muted">Entreprises partagées, supprimables.</p></div><Icon name="globe" size={16} /></div>
                  <div className="source-row"><div><strong>Exports</strong><p className="small muted">Fichiers générés par tous les comptes.</p></div><Icon name="export" size={16} /></div>
                </div>
                <p className="small muted mt-12">
                  Les changements de crédits sont journalisés dans <strong>credit_ledger</strong>. Les comptes au statut
                  « suspended » ne peuvent plus se connecter à l’espace de travail.
                </p>
              </Card>
            </div>
          </div>
        )
      ) : null}

      {section === 'leads' && tab === 'users' ? (
        <div className="stack gap-20">
          <Card>
            <CardHeader
              title="Comptes"
              subtitle={users ? `${numberFmt(users.total)} compte(s)` : 'Chargement…'}
              actions={
                <div className="row gap-8">
                  <input
                    className="input"
                    placeholder="Rechercher email, nom, entreprise"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    style={{ maxWidth: 260 }}
                  />
                  <button className="btn btn-secondary btn-sm" onClick={() => loadUsers(query)}>Rechercher</button>
                </div>
              }
            />

            {selected ? (
              <div className="alert alert-info slim stack gap-12">
                <div className="row between wrap">
                  <strong>{selected.fullName || selected.email}</strong>
                  <button className="btn btn-ghost btn-sm" onClick={() => setSelected(null)}>Fermer</button>
                </div>
                <div className="row gap-8 wrap">
                  <label className="stack gap-4 small">
                    Plan
                    <select className="input" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })}>
                      {PLAN_OPTIONS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <label className="stack gap-4 small">
                    Statut
                    <select className="input" value={form.planStatus} onChange={(e) => setForm({ ...form, planStatus: e.target.value })}>
                      {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label className="stack gap-4 small">
                    Crédits
                    <input
                      className="input"
                      type="number"
                      min="0"
                      value={form.credits}
                      onChange={(e) => setForm({ ...form, credits: e.target.value })}
                      style={{ maxWidth: 140 }}
                    />
                  </label>
                  <label className="stack gap-4 small" style={{ flex: 1, minWidth: 220 }}>
                    Note interne
                    <input
                      className="input"
                      value={form.adminNote}
                      onChange={(e) => setForm({ ...form, adminNote: e.target.value })}
                      placeholder="Visible uniquement par les admins"
                    />
                  </label>
                </div>
                <div className="row gap-8 wrap">
                  <button className="btn btn-primary btn-sm" onClick={saveUser} disabled={busy}>
                    {busy ? 'Enregistrement…' : 'Enregistrer les modifications'}
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={toggleRole} disabled={busy}>
                    <Icon name="shield" size={14} /> {selected.role === 'admin' ? 'Retirer admin' : 'Rendre admin'}
                  </button>
                </div>
              </div>
            ) : null}

            {!users ? <Spinner label="Chargement des comptes…" /> : users.users.length === 0 ? (
              <EmptyState icon="leads" title="Aucun compte trouvé" body="Essayez un autre email ou effacez la recherche." />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Utilisateur</th><th>Entreprise</th><th>Plan</th><th>Statut</th><th className="num">Crédits</th><th>Rôle</th><th>Inscrit le</th><th /></tr>
                  </thead>
                  <tbody>
                    {users.users.map((u) => (
                      <tr key={u.id}>
                        <td><strong>{u.fullName || '—'}</strong><br /><span className="small muted">{u.email}</span></td>
                        <td className="muted">{u.company || '—'}</td>
                        <td className="muted">{u.plan}</td>
                        <td><span className={`pill pill-${statusTone(u.planStatus)}`}>{u.planStatus}</span></td>
                        <td className="num">{numberFmt(u.creditsRemaining)}</td>
                        <td>{u.role === 'admin' ? <span className="pill pill-amber">admin</span> : <span className="muted small">utilisateur</span>}</td>
                        <td className="muted">{fmtDate(u.createdAt)}</td>
                        <td className="right"><button className="link small" onClick={() => pickUser(u)}>Gérer</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {section === 'leads' && tab === 'searches' ? (
        <Card>
          <CardHeader title="Toutes les recherches" subtitle="Les 200 dernières recherches de tous les comptes." />
          {!searches ? <Spinner label="Chargement des recherches…" /> : searches.rows.length === 0 ? (
            <EmptyState icon="search" title="Aucune recherche" body="Les recherches de tous les comptes apparaîtront ici." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Recherche</th><th>Utilisateur</th><th>Source</th><th className="num">Prospects</th><th className="num">Crédits</th><th>Date</th><th /></tr>
                </thead>
                <tbody>
                  {searches.rows.map((s) => (
                    <tr key={s.id}>
                      <td><strong>{s.label}</strong></td>
                      <td className="muted small">{s.user?.email || '—'}</td>
                      <td className="muted">{providerLabel(s.provider)}</td>
                      <td className="num">{numberFmt(s.resultsCount)}</td>
                      <td className="num">{s.creditsSpent || '—'}</td>
                      <td className="muted">{fmtDateTime(s.createdAt)}</td>
                      <td className="right">
                        <button className="btn btn-ghost btn-sm" onClick={() => remove('searches', s.id, `la recherche “${s.label}”`)}>
                          <Icon name="trash" size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {section === 'leads' && tab === 'leads' ? (
        <Card>
          <CardHeader
            title="Catalogue d’entreprises"
            subtitle={leads ? `${numberFmt(leads.total)} fiche(s) — partagées par tous les comptes` : 'Chargement…'}
            actions={
              <div className="row gap-8">
                <input
                  className="input"
                  placeholder="Rechercher nom, ville, catégorie"
                  value={leadQuery}
                  onChange={(e) => setLeadQuery(e.target.value)}
                  style={{ maxWidth: 260 }}
                />
                <button className="btn btn-secondary btn-sm" onClick={() => { setLeadPage(1); loadLeads(leadQuery, 1) }}>Rechercher</button>
              </div>
            }
          />
          {!leads ? <Spinner label="Chargement du catalogue…" /> : leads.rows.length === 0 ? (
            <EmptyState icon="globe" title="Aucune fiche trouvée" body="Lancez une recherche réelle dans l’application pour remplir le catalogue." />
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Entreprise</th><th>Catégorie</th><th>Ville</th><th>Téléphone</th><th className="num">Score</th><th>Source</th><th /></tr>
                  </thead>
                  <tbody>
                    {leads.rows.map((b) => (
                      <tr key={b.id}>
                        <td><strong>{b.name}</strong><br /><span className="small muted">{b.website || b.country || '—'}</span></td>
                        <td className="muted">{b.categoryLabel || '—'}</td>
                        <td className="muted">{b.city || '—'}</td>
                        <td className="muted">{b.phone || '—'}</td>
                        <td className="num">{b.qualityScore}</td>
                        <td className="muted small">{b.sourceLabel}</td>
                        <td className="right">
                          <button className="btn btn-ghost btn-sm" onClick={() => remove('leads', b.id, `“${b.name}”`)}>
                            <Icon name="trash" size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="row between mt-12">
                <span className="small muted">Page {leads.page} sur {leads.pages}</span>
                <div className="row gap-8">
                  <button className="btn btn-ghost btn-sm" disabled={leads.page <= 1} onClick={() => loadLeads(leadQuery, leadPage - 1)}>Précédent</button>
                  <button className="btn btn-ghost btn-sm" disabled={leads.page >= leads.pages} onClick={() => loadLeads(leadQuery, leadPage + 1)}>Suivant</button>
                </div>
              </div>
            </>
          )}
        </Card>
      ) : null}

      {section === 'leads' && tab === 'exports' ? (
        <Card>
          <CardHeader title="Tous les exports" subtitle="Fichiers générés par tous les comptes." />
          {!exportsData ? <Spinner label="Chargement des exports…" /> : exportsData.rows.length === 0 ? (
            <EmptyState icon="export" title="Aucun export" body="Les fichiers CSV/XLSX générés apparaîtront ici." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Fichier</th><th>Utilisateur</th><th>Format</th><th className="num">Prospects</th><th>Date</th><th /></tr></thead>
                <tbody>
                  {exportsData.rows.map((e) => (
                    <tr key={e.id}>
                      <td><strong>{e.filename}</strong><br /><span className="small muted">{e.scopeLabel || e.scope}</span></td>
                      <td className="muted small">{e.user?.email || '—'}</td>
                      <td><span className="pill pill-gray">{e.format.toUpperCase()}</span></td>
                      <td className="num">{numberFmt(e.leadsCount)}</td>
                      <td className="muted">{fmtDateTime(e.createdAt)}</td>
                      <td className="right">
                        <button className="btn btn-ghost btn-sm" onClick={() => remove('exports', e.id, `“${e.filename}”`)}>
                          <Icon name="trash" size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}
    </div>
  )
}
