import { useCallback, useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { api, fmtDate, fmtDateTime, numberFmt, providerLabel } from '../api.js'
import { Card, CardHeader, EmptyState, Icon, Spinner, useToast } from '../components.jsx'
import { useAuth } from '../auth.js'

const TABS = [
  { key: 'overview', label: 'Overview', icon: 'dashboard' },
  { key: 'users', label: 'Users', icon: 'leads' },
  { key: 'searches', label: 'Searches', icon: 'search' },
  { key: 'leads', label: 'Catalogue', icon: 'globe' },
  { key: 'exports', label: 'Exports', icon: 'export' },
]

const PLAN_OPTIONS = [
  { id: 'starter', name: 'Starter' },
  { id: 'growth', name: 'Growth' },
  { id: 'pro', name: 'Pro' },
]

const STATUS_OPTIONS = ['trial', 'active', 'cancelled', 'suspended']

const statusTone = (status) =>
  ({ active: 'green', trial: 'amber', suspended: 'red', cancelled: 'gray' }[status] || 'gray')

const SECTION_TREE = [
  {
    key: 'affiliate',
    label: 'Affiliate marketing',
    icon: 'spark',
    note: 'Produit, formation et paiements.',
    children: [
      { key: 'produit', label: 'Produit', note: 'Offres et fiches produit.' },
      { key: 'formation', label: 'Formation affiliate', note: 'Cours et parcours affiliate.' },
      { key: 'paiements', label: 'Commande et paiements', note: 'Commandes et suivi des paiements.' },
    ],
  },
  {
    key: 'gros',
    label: 'Marché du gros',
    icon: 'building',
    note: 'Fournisseurs et marchés de gros.',
    children: [
      { key: 'marche-dz', label: 'Marché algérien', note: 'Fournisseurs et prix en Algérie.' },
      { key: 'marche-autre', label: 'Autre marché', note: 'Import et autres marchés.' },
    ],
  },
]

function SectionTree({ open, onToggle, active, onPick }) {
  return (
    <div className="section-tree">
      {SECTION_TREE.map((group) => {
        const isOpen = open[group.key] ?? true
        return (
          <div key={group.key} className="tree-group">
            <button
              type="button"
              className="tree-head"
              onClick={() => onToggle(group.key)}
              aria-expanded={isOpen}
            >
              <Icon name={group.icon} size={16} />
              <span className="tree-head-text">
                <strong>{group.label}</strong>
                <small className="muted">{group.note}</small>
              </span>
              <span className="pill pill-gray">{group.children.length}</span>
              <Icon name="chevron" size={14} className={`nav-chevron ${isOpen ? 'open' : ''}`} />
            </button>
            {isOpen ? (
              <ul className="tree-children">
                {group.children.map((child) => {
                  const selected = active === `${group.key}/${child.key}`
                  return (
                    <li key={child.key}>
                      <button
                        type="button"
                        className={`tree-leaf ${selected ? 'active' : ''}`}
                        onClick={() => onPick(group, child)}
                      >
                        <span className="tree-branch" aria-hidden="true" />
                        <span className="tree-leaf-text">
                          <strong>{child.label}</strong>
                          <small className="muted">{child.note}</small>
                        </span>
                        <span className="pill pill-amber">À venir</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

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

  const [tab, setTab] = useState('overview')
  const [openSections, setOpenSections] = useState({ affiliate: true, gros: true })
  const [section, setSection] = useState(null)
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
      toast.push('Account updated', 'success')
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
      toast.push(role === 'admin' ? 'Administrator access granted' : 'Administrator access removed', 'success')
      setSelected(null)
      loadUsers(query)
    } catch (err) {
      fail(err)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (kind, id, label) => {
    if (!window.confirm(`Delete ${label}? This cannot be undone.`)) return
    try {
      await api(`/api/admin/${kind}/${id}`, { method: 'DELETE' })
      toast.push('Deleted', 'success')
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
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Administration</span>
          <h1>Admin console</h1>
          <p className="muted">Every account, search, lead and export across the product.</p>
        </div>
        <span className="pill pill-amber"><Icon name="shield" size={14} /> Admin</span>
      </header>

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

      <Card>
        <CardHeader
          title="Hiérarchie des sections"
          subtitle="Affiliate marketing et Marché du gros, avec leurs sous-sections."
          actions={
            <span className="pill pill-amber"><Icon name="list" size={13} /> {SECTION_TREE.length} groupes</span>
          }
        />
        <SectionTree
          open={openSections}
          onToggle={(key) => setOpenSections((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }))}
          active={section ? `${section.group.key}/${section.child.key}` : null}
          onPick={(group, child) => setSection({ group, child })}
        />
        {section ? (
          <div className="tree-detail">
            <span className="tree-path">
              <Icon name="chevron" size={12} />
              {section.group.label} <span className="muted">/</span> {section.child.label}
            </span>
            <p className="small muted mt-12">
              {section.child.note} Cette sous-section n'est pas encore ouverte pour les comptes.
            </p>
          </div>
        ) : null}
      </Card>

      {error ? <div className="alert alert-error">{error}</div> : null}

      {tab === 'overview' ? (
        !overview ? <Spinner label="Loading admin metrics…" /> : (
          <div className="stack gap-20">
            <div className="stat-grid">
              <Stat icon="leads" tone="blue" label="Accounts" value={stats.users} note={`${numberFmt(stats.admins)} admin`} />
              <Stat icon="spark" tone="green" label="Active plans" value={stats.activeUsers} note={`${numberFmt(stats.newUsers7d)} new / 7d`} />
              <Stat icon="search" tone="slate" label="Searches" value={stats.searches} note={`${numberFmt(stats.searches7d)} / 7d`} />
              <Stat icon="globe" tone="purple" label="Leads in catalogue" value={stats.businesses} note={`${numberFmt(stats.savedLeads)} saved`} />
              <Stat icon="export" tone="slate" label="Exports" value={stats.exports} />
              <Stat icon="billing" tone="amber" label="Credits spent" value={stats.creditsSpent} note={`${numberFmt(stats.creditsRemaining)} remaining`} />
            </div>

            <div className="grid-main">
              <Card>
                <CardHeader title="Latest accounts" subtitle="Newest signups." actions={
                  <button className="btn btn-ghost btn-sm" onClick={() => setTab('users')}>Manage users</button>
                } />
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>User</th><th>Plan</th><th>Status</th><th className="num">Credits</th><th>Joined</th></tr></thead>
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
                      {!users?.users?.length ? <tr><td colSpan={5} className="muted">Open the Users tab to load accounts.</td></tr> : null}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card>
                <CardHeader title="Platform" subtitle="What this console can do." />
                <div className="stack gap-8">
                  <div className="source-row"><div><strong>Users</strong><p className="small muted">Plan, credits, status, admin role.</p></div><Icon name="leads" size={16} /></div>
                  <div className="source-row"><div><strong>Searches</strong><p className="small muted">Every run with its credit usage.</p></div><Icon name="search" size={16} /></div>
                  <div className="source-row"><div><strong>Catalogue</strong><p className="small muted">Shared businesses, deletable.</p></div><Icon name="globe" size={16} /></div>
                  <div className="source-row"><div><strong>Exports</strong><p className="small muted">Files generated by any account.</p></div><Icon name="export" size={16} /></div>
                </div>
                <p className="small muted mt-12">
                  Credit changes are journaled in <strong>credit_ledger</strong>. Accounts with status
                  “suspended” can no longer sign in to the workspace.
                </p>
              </Card>
            </div>
          </div>
        )
      ) : null}

      {tab === 'users' ? (
        <div className="stack gap-20">
          <Card>
            <CardHeader
              title="Accounts"
              subtitle={users ? `${numberFmt(users.total)} account(s)` : 'Loading…'}
              actions={
                <div className="row gap-8">
                  <input
                    className="input"
                    placeholder="Search email, name, company"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    style={{ maxWidth: 260 }}
                  />
                  <button className="btn btn-secondary btn-sm" onClick={() => loadUsers(query)}>Search</button>
                </div>
              }
            />

            {selected ? (
              <div className="alert alert-info slim stack gap-12">
                <div className="row between wrap">
                  <strong>{selected.fullName || selected.email}</strong>
                  <button className="btn btn-ghost btn-sm" onClick={() => setSelected(null)}>Close</button>
                </div>
                <div className="row gap-8 wrap">
                  <label className="stack gap-4 small">
                    Plan
                    <select className="input" value={form.plan} onChange={(e) => setForm({ ...form, plan: e.target.value })}>
                      {PLAN_OPTIONS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <label className="stack gap-4 small">
                    Status
                    <select className="input" value={form.planStatus} onChange={(e) => setForm({ ...form, planStatus: e.target.value })}>
                      {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </label>
                  <label className="stack gap-4 small">
                    Credits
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
                    Internal note
                    <input
                      className="input"
                      value={form.adminNote}
                      onChange={(e) => setForm({ ...form, adminNote: e.target.value })}
                      placeholder="Only admins can read this"
                    />
                  </label>
                </div>
                <div className="row gap-8 wrap">
                  <button className="btn btn-primary btn-sm" onClick={saveUser} disabled={busy}>
                    {busy ? 'Saving…' : 'Save changes'}
                  </button>
                  <button className="btn btn-secondary btn-sm" onClick={toggleRole} disabled={busy}>
                    <Icon name="shield" size={14} /> {selected.role === 'admin' ? 'Remove admin' : 'Make admin'}
                  </button>
                </div>
              </div>
            ) : null}

            {!users ? <Spinner label="Loading accounts…" /> : users.users.length === 0 ? (
              <EmptyState icon="leads" title="No account found" body="Try another email or clear the search." />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>User</th><th>Company</th><th>Plan</th><th>Status</th><th className="num">Credits</th><th>Role</th><th>Joined</th><th /></tr>
                  </thead>
                  <tbody>
                    {users.users.map((u) => (
                      <tr key={u.id}>
                        <td><strong>{u.fullName || '—'}</strong><br /><span className="small muted">{u.email}</span></td>
                        <td className="muted">{u.company || '—'}</td>
                        <td className="muted">{u.plan}</td>
                        <td><span className={`pill pill-${statusTone(u.planStatus)}`}>{u.planStatus}</span></td>
                        <td className="num">{numberFmt(u.creditsRemaining)}</td>
                        <td>{u.role === 'admin' ? <span className="pill pill-amber">admin</span> : <span className="muted small">user</span>}</td>
                        <td className="muted">{fmtDate(u.createdAt)}</td>
                        <td className="right"><button className="link small" onClick={() => pickUser(u)}>Manage</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {tab === 'searches' ? (
        <Card>
          <CardHeader title="All searches" subtitle="Last 200 runs across every account." />
          {!searches ? <Spinner label="Loading searches…" /> : searches.rows.length === 0 ? (
            <EmptyState icon="search" title="No search yet" body="Searches run by any account will appear here." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Search</th><th>User</th><th>Source</th><th className="num">Leads</th><th className="num">Credits</th><th>When</th><th /></tr>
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
                        <button className="btn btn-ghost btn-sm" onClick={() => remove('searches', s.id, `search “${s.label}”`)}>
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

      {tab === 'leads' ? (
        <Card>
          <CardHeader
            title="Business catalogue"
            subtitle={leads ? `${numberFmt(leads.total)} record(s) — shared by every account` : 'Loading…'}
            actions={
              <div className="row gap-8">
                <input
                  className="input"
                  placeholder="Search name, city, category"
                  value={leadQuery}
                  onChange={(e) => setLeadQuery(e.target.value)}
                  style={{ maxWidth: 260 }}
                />
                <button className="btn btn-secondary btn-sm" onClick={() => { setLeadPage(1); loadLeads(leadQuery, 1) }}>Search</button>
              </div>
            }
          />
          {!leads ? <Spinner label="Loading catalogue…" /> : leads.rows.length === 0 ? (
            <EmptyState icon="globe" title="No record found" body="Run a live search in the app to fill the catalogue." />
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr><th>Business</th><th>Category</th><th>City</th><th>Phone</th><th className="num">Score</th><th>Source</th><th /></tr>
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
                <span className="small muted">Page {leads.page} of {leads.pages}</span>
                <div className="row gap-8">
                  <button className="btn btn-ghost btn-sm" disabled={leads.page <= 1} onClick={() => loadLeads(leadQuery, leadPage - 1)}>Previous</button>
                  <button className="btn btn-ghost btn-sm" disabled={leads.page >= leads.pages} onClick={() => loadLeads(leadQuery, leadPage + 1)}>Next</button>
                </div>
              </div>
            </>
          )}
        </Card>
      ) : null}

      {tab === 'exports' ? (
        <Card>
          <CardHeader title="All exports" subtitle="Files generated by any account." />
          {!exportsData ? <Spinner label="Loading exports…" /> : exportsData.rows.length === 0 ? (
            <EmptyState icon="export" title="No export yet" body="Generated CSV/XLSX files will appear here." />
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>File</th><th>User</th><th>Format</th><th className="num">Leads</th><th>When</th><th /></tr></thead>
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
