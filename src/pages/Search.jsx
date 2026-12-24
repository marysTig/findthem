import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api, downloadExport, fmtDate, numberFmt } from '../api.js'
import { useAuth } from '../auth.js'
import { ALL_CATEGORIES_TERM, CATEGORY_GROUPS, categoryLabel } from '../../shared/categories.js'
import {
  Card, CardHeader, EmptyState, Icon, LeadDrawer, Pagination, ScorePill, Spinner, VerificationPill, useToast,
} from '../components.jsx'

const blankFilters = {
  q: '', hasWebsite: 'any', hasPhone: 'any', hasEmail: 'any', minScore: 0, dedupe: false,
}

function FilterSelect({ label, value, onChange, options }) {
  return (
    <label className="mini-field">
      <span>{label}</span>
      <select className="input input-sm" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  )
}

export default function SearchPage() {
  const { session, refresh } = useAuth()
  const toast = useToast()
  const { searchId: routeSearchId } = useParams()
  const [urlParams] = useSearchParams()
  const limits = session?.plan?.limits || {}

  const [meta, setMeta] = useState(null)
  const [countries, setCountries] = useState([])
  const [country, setCountry] = useState(() => {
    const fromUrl = urlParams.get('country')
    if (fromUrl) return fromUrl
    try {
      return localStorage.getItem('agentfox.country') || ''
    } catch {
      return ''
    }
  })
  const [region, setRegion] = useState('')
  const [cities, setCities] = useState([])
  const [categories, setCategories] = useState([])
  const [customCategory, setCustomCategory] = useState(() => urlParams.get('q') || '')
  const [allCategories, setAllCategories] = useState(false)
  const [catFilter, setCatFilter] = useState('')
  const [openGroups, setOpenGroups] = useState([])
  const [limit, setLimit] = useState(25)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [advanced, setAdvanced] = useState({ hasWebsite: 'any', hasPhone: 'any', hasEmail: 'any', minScore: 0 })

  const [running, setRunning] = useState(false)
  const [searchInfo, setSearchInfo] = useState(null)
  const [rows, setRows] = useState([])
  const [paging, setPaging] = useState({ page: 1, pages: 1, total: 0, perPage: 25 })
  const [filters, setFilters] = useState(blankFilters)
  const [sort, setSort] = useState({ sort: 'score', dir: 'desc' })
  const [selection, setSelection] = useState(() => new Set())
  const [detailId, setDetailId] = useState(null)
  const [loadingRows, setLoadingRows] = useState(false)
  const [blocked, setBlocked] = useState(null)
  const [format, setFormat] = useState('csv')
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    Promise.all([api('/api/meta'), api('/api/geo/countries')])
      .then(([metaData, geo]) => {
        setMeta(metaData)
        setCountries(geo.countries)
      })
      .catch((err) => toast.push(err.message, 'error'))
  }, [toast])

  const activeCountry = useMemo(() => countries.find((c) => c.name === country) || null, [countries, country])
  const cityOptions = useMemo(() => {
    if (!activeCountry) return []
    return activeCountry.cities.filter((c) => !region || c.region === region)
  }, [activeCountry, region])

  const loadResults = useCallback(async (searchId, overrides = {}) => {
    if (!searchId) return
    setLoadingRows(true)
    try {
      const f = { ...filters, ...overrides.filters }
      const s = { ...sort, ...overrides.sort }
      const page = overrides.page || 1
      const params = new URLSearchParams({
        page: String(page),
        perPage: '25',
        sort: s.sort,
        dir: s.dir,
        hasWebsite: f.hasWebsite,
        hasPhone: f.hasPhone,
        hasEmail: f.hasEmail,
        minScore: String(f.minScore || 0),
      })
      if (f.q) params.set('q', f.q)
      if (f.dedupe) params.set('dedupe', '1')
      const data = await api(`/api/searches/${searchId}/results?${params.toString()}`)
      setRows(data.rows)
      setPaging({ page: data.page, pages: data.pages, total: data.total, perPage: data.perPage })
      setSearchInfo((prev) => ({
        ...(prev || {}),
        searchId: data.search.id,
        label: data.search.label,
        provider: data.search.provider,
        mode: data.search.mode,
        note: data.search.note,
        creditsSpent: data.search.creditsSpent,
        resultsCount: data.search.resultsCount,
      }))
      setSelection(new Set())
    } catch (err) {
      if (err.code === 'plan_required') setBlocked({ feature: err.code, message: err.message })
      else toast.push(err.message, 'error')
    } finally {
      setLoadingRows(false)
    }
  }, [filters, sort, toast])

  // A topbar search lands on /app/search?q=… — keep the form in sync when the
  // query changes without remounting the page.
  useEffect(() => {
    const q = urlParams.get('q')
    if (q !== null) setCustomCategory(q)
  }, [urlParams])

  useEffect(() => {
    if (routeSearchId) loadResults(Number(routeSearchId))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSearchId])

  const runSearch = async (event) => {
    event?.preventDefault()
    setBlocked(null)
    if (!country && !region && cities.length === 0) {
      toast.push('Choose a location first.', 'error')
      return
    }
    if (categories.length === 0 && !customCategory && !allCategories) {
      toast.push('Select at least one business category.', 'error')
      return
    }
    setRunning(true)
    try {
      const result = await api('/api/search', {
        method: 'POST',
        body: {
          country, region, cities, categories, customCategory,
          keyword: allCategories ? ALL_CATEGORIES_TERM : '', limit,
          filters: { ...advanced },
        },
      })
      setSearchInfo(result)
                    toast.push(`${result.resultsCount} lead(s) found · ${result.creditsSpent} credit(s) used · added to My leads`, 'success')
      await refresh()
      await loadResults(result.searchId, { page: 1, filters: blankFilters })
    } catch (err) {
      if (err.code === 'plan_required') setBlocked({ feature: err.code, message: err.message })
      else if (err.code === 'no_credits') setBlocked({ feature: 'credits', message: err.message })
      else toast.push(err.message, 'error')
    } finally {
      setRunning(false)
    }
  }

  const toggleCity = (city) => setCities((prev) => (prev.includes(city) ? prev.filter((c) => c !== city) : [...prev, city]))
  const toggleCategory = (key) => {
    setAllCategories(false)
    setCategories((prev) => (prev.includes(key) ? prev.filter((c) => c !== key) : [...prev, key]))
  }

  const chooseAllCategories = () => {
    setAllCategories((prev) => !prev)
    setCategories([])
    setCustomCategory('')
  }

  const toggleGroupKeys = (keys) => {
    setAllCategories(false)
    setCategories((prev) => {
      const allOn = keys.every((k) => prev.includes(k))
      if (allOn) return prev.filter((k) => !keys.includes(k))
      return [...new Set([...prev, ...keys])]
    })
  }

  const toggleGroup = (id) => setOpenGroups((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]))

  const filterText = catFilter.trim().toLowerCase()
  const visibleGroups = useMemo(() => {
    if (!filterText) return CATEGORY_GROUPS
    return CATEGORY_GROUPS.map((group) => ({
      ...group,
      subcategories: group.subcategories.filter((sub) => sub.name.toLowerCase().includes(filterText)),
    })).filter((group) => group.subcategories.length > 0)
  }, [filterText])

  const toggleRow = (id) => {
    setSelection((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const allOnPage = rows.length > 0 && rows.every((r) => selection.has(r.id))
  const toggleAll = () => {
    setSelection((prev) => {
      const next = new Set(prev)
      if (allOnPage) rows.forEach((r) => next.delete(r.id))
      else rows.forEach((r) => next.add(r.id))
      return next
    })
  }

  const saveSelected = async () => {
    if (!selection.size) return
    try {
      const res = await api('/api/saved', { method: 'POST', body: { businessIds: [...selection] } })
      toast.push(`${res.added} lead(s) saved${res.added < selection.size ? ' — the rest were already saved' : ''}`, 'success')
      setRows((prev) => prev.map((r) => (selection.has(r.id) ? { ...r, savedId: r.savedId || 'saved' } : r)))
      setSelection(new Set())
    } catch (err) {
      toast.push(err.message, 'error')
    }
  }

  const exportLeads = async () => {
    if (!searchInfo?.searchId) return
    setExporting(true)
    try {
      const res = await downloadExport({
        format,
        scope: 'search',
        searchId: searchInfo.searchId,
        filters,
        businessIds: selection.size ? [...selection] : [],
      })
      toast.push(`Exported ${res.count} lead(s)${res.skipped ? ` — ${res.skipped} record(s) skipped` : ''}`, 'success')
    } catch (err) {
      toast.push(err.message, 'error')
    } finally {
      setExporting(false)
    }
  }

  const changeSort = (field) => {
    const dir = sort.sort === field && sort.dir === 'desc' ? 'asc' : 'desc'
    const next = { sort: field, dir }
    setSort(next)
    loadResults(routeSearchId || searchInfo?.searchId, { sort: next, page: 1 })
  }

  const applyFilters = (patch) => {
    const next = { ...filters, ...patch }
    setFilters(next)
    loadResults(routeSearchId || searchInfo?.searchId, { filters: next, page: 1 })
  }

  const advancedLocked = limits.advancedFilters === false

  if (!meta) return <Spinner label="Loading discovery tools…" />

  return (
    <div className="page stack gap-20">
      <header className="page-head">
        <div>
          <span className="eyebrow">Discovery</span>
          <h1>Find new leads</h1>
          <p className="muted">Pick a market, choose categories, and run a compliant data search.</p>
        </div>
        <div className="row gap-8">
          <span className="pill pill-blue"><Icon name="spark" size={14} /> {session?.user?.creditsRemaining ?? 0} credits</span>
          <Link to="/app/billing" className="btn btn-primary btn-sm">Get more credits</Link>
        </div>
      </header>

      <Card className="search-card">
        <form onSubmit={runSearch} className="stack gap-16">
          <div className="grid-3">
            <label className="field">
              <span className="field-label">Country</span>
              <select
                className="input"
                value={country}
                onChange={(e) => { setCountry(e.target.value); setRegion(''); setCities([]) }}
              >
                <option value="">All countries</option>
                {countries.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
            </label>

            <label className="field">
              <span className="field-label">State / region</span>
              <select
                className="input"
                value={region}
                onChange={(e) => { setRegion(e.target.value); setCities([]) }}
                disabled={!activeCountry}
              >
                <option value="">{activeCountry ? 'All regions' : 'Choose a country first'}</option>
                {(activeCountry?.regions || []).map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </label>

            <label className="field">
              <span className="field-label">Number of results</span>
              <select className="input" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                {[10, 25, 50, 100, 200].filter((n) => n <= (limits.maxResults || 100)).map((n) => (
                  <option key={n} value={n}>{n} results</option>
                ))}
              </select>
            </label>
          </div>

          <div className="field">
            <span className="field-label">Cities <span className="muted">(select one or more{activeCountry ? ` — ${activeCountry.name}` : ''})</span></span>
            <div className="chips">
              {!activeCountry ? <p className="small muted">Choose a country to see its cities.</p> : null}
              {cityOptions.map((c) => (
                <button
                  type="button"
                  key={`${c.city}-${c.region}`}
                  className={`chip ${cities.includes(c.city) ? 'active' : ''}`}
                  onClick={() => toggleCity(c.city)}
                >
                  {c.city}
                </button>
              ))}
              {activeCountry && cityOptions.length === 0 ? <p className="small muted">No city in this region — clear the region filter.</p> : null}
            </div>
          </div>

          <div className="field">
            <span className="field-label">
              Business categories <span className="muted">(multi-select)</span>
            </span>
            <div className="row gap-8 wrap">
              <button
                type="button"
                className={`chip ${allCategories ? 'active' : ''}`}
                onClick={chooseAllCategories}
              >
                Toutes les catégories
              </button>
              {categories.length ? (
                <button type="button" className="chip" onClick={() => setCategories([])}>
                  Clear selection ({categories.length})
                </button>
              ) : null}
            </div>

            {allCategories ? (
              <p className="small muted">
                No category filter: the search uses the broad term “entreprises”. Add a category or an “Autre catégorie” text to narrow it.
              </p>
            ) : null}

            {categories.length ? (
              <div className="chips mt-8">
                {categories.map((key) => (
                  <button type="button" key={key} className="chip active" onClick={() => toggleCategory(key)}>
                    {categoryLabel(key)} ×
                  </button>
                ))}
              </div>
            ) : null}

            <input
              className="input input-sm mt-8"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              placeholder="Filter categories…"
            />

            <div className="category-tree">
              {visibleGroups.map((group) => {
                const keys = group.subcategories.map((sub) => sub.key)
                const chosen = keys.filter((key) => categories.includes(key)).length
                const open = Boolean(filterText) || openGroups.includes(group.id)
                const allOn = keys.length > 0 && chosen === keys.length
                return (
                  <div className="category-group" key={group.id}>
                    <button
                      type="button"
                      className="category-group-head"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={open}
                    >
                      <span>{group.name}</span>
                      <span className="category-group-meta">
                        {chosen ? <span className="pill pill-blue">{chosen}</span> : null}
                        <span className="muted small">{keys.length}</span>
                        <Icon name="chevron" size={14} className={`nav-chevron ${open ? 'open' : ''}`} />
                      </span>
                    </button>
                    {open ? (
                      <div className="chips category-group-body">
                        <button
                          type="button"
                          className={`chip ${allOn ? 'active' : ''}`}
                          onClick={() => toggleGroupKeys(keys)}
                        >
                          {allOn ? 'Clear group' : 'Select all'}
                        </button>
                        {group.subcategories.map((sub) => (
                          <button
                            type="button"
                            key={sub.key}
                            className={`chip ${categories.includes(sub.key) ? 'active' : ''}`}
                            onClick={() => toggleCategory(sub.key)}
                          >
                            {sub.name}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              })}
              {visibleGroups.length === 0 ? <p className="small muted">No category matches this text.</p> : null}
            </div>
          </div>

          <div className="grid-3">
            <label className="field">
              <span className="field-label">Autre catégorie <span className="muted">(free text)</span></span>
              <input
                className="input"
                value={customCategory}
                onChange={(e) => setCustomCategory(e.target.value)}
                placeholder="e.g. coworking spaces"
              />
            </label>
            <div className="field">
              <span className="field-label">Advanced filters</span>
              <button type="button" className="btn btn-secondary" onClick={() => setAdvancedOpen((v) => !v)}>
                <Icon name="filter" size={15} /> {advancedOpen ? 'Hide filters' : 'Show filters'}
                {advancedLocked ? <span className="pill pill-amber">Growth</span> : null}
              </button>
            </div>
          </div>

          {advancedOpen ? (
            <div className="filter-panel">
              {advancedLocked ? (
                <div className="alert alert-warn">
                  <div>
                    <strong>Advanced filters are part of Growth.</strong>
                    <p className="small">Your {session?.plan?.name} plan includes basic filters only.</p>
                    <Link className="link small" to="/app/billing">Compare plans</Link>
                  </div>
                </div>
              ) : null}
              <div className="grid-4">
                <FilterSelect
                  label="Website"
                  value={advanced.hasWebsite}
                  onChange={(v) => setAdvanced({ ...advanced, hasWebsite: v })}
                  options={[{ value: 'any', label: 'Any' }, { value: 'yes', label: 'Has website' }, { value: 'no', label: 'No website' }]}
                />
                <FilterSelect
                  label="Phone"
                  value={advanced.hasPhone}
                  onChange={(v) => setAdvanced({ ...advanced, hasPhone: v })}
                  options={[{ value: 'any', label: 'Any' }, { value: 'yes', label: 'Has public phone' }, { value: 'no', label: 'No phone' }]}
                />
                <FilterSelect
                  label="Email"
                  value={advanced.hasEmail}
                  onChange={(v) => setAdvanced({ ...advanced, hasEmail: v })}
                  options={[{ value: 'any', label: 'Any' }, { value: 'yes', label: 'Has public email' }, { value: 'no', label: 'No email' }]}
                />
                <FilterSelect
                  label="Minimum lead quality"
                  value={String(advanced.minScore)}
                  onChange={(v) => setAdvanced({ ...advanced, minScore: Number(v) })}
                  options={[0, 40, 60, 80].map((n) => ({ value: String(n), label: n ? `${n}+ score` : 'Any score' }))}
                />
              </div>
            </div>
          ) : null}

          <div className="row between wrap gap-12">
            <p className="small muted">
              {meta.providers.some((p) => p.configured) ? 'Live business data.' : 'Live search is not available right now.'}
            </p>
            <button className="btn btn-primary" disabled={running}>
              <Icon name="search" size={16} /> {running ? 'Searching…' : 'Search businesses'}
            </button>
          </div>
        </form>
      </Card>

      {blocked ? (
        <Card className="upgrade-card">
          <div className="row between wrap gap-12">
            <div>
              <h3>{blocked.feature === 'credits' ? 'You are out of lead credits' : 'This feature needs a higher plan'}</h3>
              <p className="muted small">{blocked.message}</p>
            </div>
            <div className="row gap-8">
              <Link className="btn btn-primary" to="/app/billing">Get more credits</Link>
              <button className="btn btn-ghost" onClick={() => setBlocked(null)}>Dismiss</button>
            </div>
          </div>
        </Card>
      ) : null}

      {searchInfo?.searchId ? (
        <Card>
          <CardHeader
            title={searchInfo.label || 'Search results'}
            subtitle={
              <>
                {numberFmt(paging.total)} result(s) · live records
              </>
            }
            actions={
              <>
                <select className="input input-sm" value={format} onChange={(e) => setFormat(e.target.value)}>
                  <option value="csv">CSV</option>
                  <option value="xlsx" disabled={limits.xlsx === false}>Excel (XLSX)</option>
                </select>
                <button className="btn btn-secondary btn-sm" onClick={exportLeads} disabled={exporting}>
                  <Icon name="download" size={15} /> {exporting ? 'Exporting…' : selection.size ? `Export ${selection.size}` : 'Export all'}
                </button>
                <button className="btn btn-primary btn-sm" onClick={saveSelected} disabled={!selection.size}>
                  <Icon name="plus" size={15} /> Save {selection.size || ''}
                </button>
              </>
            }
          />

          {searchInfo.note ? (
            <div className="alert alert-info slim">
              <Icon name="alert" size={16} /> <span>{searchInfo.note}</span>
            </div>
          ) : null}

          <div className="result-filters">
            <input
              className="input input-sm grow"
              placeholder="Search inside results…"
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
              onKeyDown={(e) => { if (e.key === 'Enter') applyFilters({ q: filters.q }) }}
            />
            <FilterSelect
              label="Website"
              value={filters.hasWebsite}
              onChange={(v) => applyFilters({ hasWebsite: v })}
              options={[{ value: 'any', label: 'Any' }, { value: 'yes', label: 'Has website' }, { value: 'no', label: 'No website' }]}
            />
            <FilterSelect
              label="Email"
              value={filters.hasEmail}
              onChange={(v) => applyFilters({ hasEmail: v })}
              options={[{ value: 'any', label: 'Any' }, { value: 'yes', label: 'Has email' }, { value: 'no', label: 'No email' }]}
            />
            <label className="mini-field checkbox">
              <input
                type="checkbox"
                checked={filters.dedupe}
                onChange={(e) => applyFilters({ dedupe: e.target.checked })}
              />
              <span>Remove duplicates</span>
            </label>
          </div>

          {loadingRows ? <Spinner label="Loading results…" /> : rows.length === 0 ? (
            <EmptyState
              icon="search"
              title="No leads match these filters"
              body="Try widening the location, removing filters, or raising the number of results."
            />
          ) : (
            <div className="table-wrap">
              <table className="table table-leads">
                <thead>
                  <tr>
                    <th className="check"><input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Select all rows" /></th>
                    <th className="sortable" onClick={() => changeSort('name')}>Business</th>
                    <th className="sortable" onClick={() => changeSort('category')}>Category</th>
                    <th className="sortable" onClick={() => changeSort('city')}>Location</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th>Website</th>
                    <th>Source</th>
                    <th className="sortable" onClick={() => changeSort('status')}>Verification</th>
                    <th className="sortable" onClick={() => changeSort('score')}>Score</th>
                    <th className="sortable" onClick={() => changeSort('verified')}>Last verified</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((lead) => (
                    <tr key={lead.id} className={selection.has(lead.id) ? 'selected' : ''}>
                      <td className="check">
                        <input
                          type="checkbox"
                          checked={selection.has(lead.id)}
                          onChange={() => toggleRow(lead.id)}
                          aria-label={`Select ${lead.name}`}
                        />
                      </td>
                      <td>
                        <button className="link-btn" onClick={() => setDetailId(lead.id)}>
                          <strong>{lead.name}</strong>
                        </button>
                        <div className="row gap-4 wrap mt-2">
                          {lead.savedId ? <span className="pill pill-green">Saved</span> : null}
                        </div>
                      </td>
                      <td className="muted">{lead.categoryLabel}</td>
                      <td className="muted">{[lead.city, lead.country].filter(Boolean).join(', ')}</td>
                      <td>{lead.phone || <span className="muted">—</span>}</td>
                      <td className="truncate">{lead.email || <span className="muted">—</span>}</td>
                      <td className="truncate">
                        {lead.website
                          ? <a href={lead.website} target="_blank" rel="noreferrer noopener" className="link">{safeHost(lead.website)}</a>
                          : <span className="muted">—</span>}
                      </td>
                      <td className="muted">{lead.sourceLabel}</td>
                      <td><VerificationPill status={lead.verificationStatus} /></td>
                      <td><ScorePill score={lead.qualityScore} showBand={false} /></td>
                      <td className="muted">{lead.lastVerifiedAt ? fmtDate(lead.lastVerifiedAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <Pagination
            page={paging.page}
            pages={paging.pages}
            total={paging.total}
            onChange={(page) => loadResults(searchInfo.searchId, { page })}
          />
        </Card>
      ) : null}

      <LeadDrawer
        leadId={detailId}
        onClose={() => setDetailId(null)}
        onChanged={() => loadResults(searchInfo?.searchId, { page: paging.page })}
      />
    </div>
  )
}

function safeHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}
