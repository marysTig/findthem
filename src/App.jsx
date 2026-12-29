import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { api } from './api.js'
import { Icon, Spinner, ToastProvider } from './components.jsx'
import logo from './logo.png'
import { appVersion, isDesktop, checkUpdate, installUpdate, onUpdateProgress, formatUpdateDate } from './desktop.js'
import { AuthContext, useAuth } from './auth.js'
import { supabase } from './supabase.js'
import LoginPage from './pages/Login.jsx'
import SignupPage from './pages/Signup.jsx'
import ForgotPage from './pages/Forgot.jsx'
import ResetPage from './pages/Reset.jsx'
import DashboardPage from './pages/Dashboard.jsx'
import SearchPage from './pages/Search.jsx'
import LeadsPage from './pages/Leads.jsx'
import ExportsPage from './pages/Exports.jsx'
import BillingPage from './pages/Billing.jsx'
import ProfilePage from './pages/Profile.jsx'
import PricingPage from './pages/Pricing.jsx'
import AdminPage from './pages/Admin.jsx'
import AffiliateCatalogPage from './pages/affiliate/Catalog.jsx'
import AffiliateCartPage from './pages/affiliate/Cart.jsx'
import AffiliateFormationPage from './pages/affiliate/Formation.jsx'
import AffiliateProductPage from './pages/affiliate/Product.jsx'
import AffiliateOrdersPage from './pages/affiliate/Orders.jsx'
import ComingSoonPage from './pages/ComingSoon.jsx'
import MarcheDzPage from './pages/MarcheDz.jsx'
import LandingPage from './pages/Landing.jsx'

const NAV = [
  { to: '/app', icon: 'dashboard', label: 'Dashboard', end: true },
  {
    type: 'group', icon: 'search', label: 'Find my leads',
    children: [
      { to: '/app/search', label: 'Find leads' },
      { to: '/app/leads', label: 'My leads' },
      { to: '/app/exports', label: 'Export my list' },
    ],
  },
  {
    type: 'group', icon: 'spark', label: 'Affiliate marketing', open: true,
    children: [
      { to: '/app/affiliate', label: 'Catalogue produits' },
      { to: '/app/affiliate/cart', label: 'Panier' },
      { to: '/app/affiliate/orders', label: 'Mes commandes' },
      { to: '/app/affiliate/formation', label: 'Formation affiliate' },
    ],
  },
  {
    type: 'group', icon: 'building', label: 'Marché du gros',
    children: [
      { to: '/app/marche-dz', label: 'Marché algérien' },
    ],
  },
  { to: '/app/billing', icon: 'billing', label: 'Billing' },
  { to: '/app/profile', icon: 'profile', label: 'Profile' },
]

const ADMIN_NAV = [
  {
    type: 'group', icon: 'shield', label: 'Admin', open: true,
    children: [
      { to: '/app/admin', label: 'Leads' },
      { to: '/app/admin?section=affiliate', label: 'Affiliate marketing' },
      { to: '/app/admin?section=gros', label: 'Marché du gros' },
    ],
  },
  { to: '/app/profile', icon: 'profile', label: 'Profile' },
]
const COUNTRY_KEY = 'agentfox.country'

function Brand({ compact = false }) {
  return (
    <Link to="/app" className="brand">
      <span className="brand-mark"><img src={logo} alt="AGENT FOX" /></span>
      {!compact ? (
        <span className="brand-text">
          <strong>AGENT FOX</strong>
          <small>Find smarter. Grow faster.</small>
        </span>
      ) : null}
    </Link>
  )
}

function GlobalSearch() {
  const navigate = useNavigate()
  const [value, setValue] = useState('')

  const submit = (event) => {
    event.preventDefault()
    const q = value.trim()
    navigate(q ? `/app/search?q=${encodeURIComponent(q)}` : '/app/search')
  }

  return (
    <form className="topbar-search" role="search" onSubmit={submit}>
      <Icon name="search" size={16} />
      <input
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Search for businesses, industries…"
        aria-label="Search for businesses"
      />
    </form>
  )
}

function CountrySelect() {
  const [countries, setCountries] = useState([])
  const [value, setValue] = useState(() => {
    try {
      return localStorage.getItem(COUNTRY_KEY) || ''
    } catch {
      return ''
    }
  })

  useEffect(() => {
    let alive = true
    api('/api/geo/countries')
      .then((data) => alive && setCountries(data.countries || []))
      .catch(() => {})
    return () => { alive = false }
  }, [])

  const change = (event) => {
    const next = event.target.value
    setValue(next)
    try {
      if (next) localStorage.setItem(COUNTRY_KEY, next)
      else localStorage.removeItem(COUNTRY_KEY)
    } catch {
      /* storage may be unavailable in private windows */
    }
  }

  return (
    <label className="country-pill">
      <Icon name="globe" size={15} />
      <select value={value} onChange={change} aria-label="Preferred country">
        <option value="">All countries</option>
        {countries.map((country) => (
          <option key={country.name} value={country.name}>{country.name}</option>
        ))}
      </select>
    </label>
  )
}

function AppLayout() {
  const { session, logout, refresh } = useAuth()
  const [navOpen, setNavOpen] = useState(false)
  const [openGroups, setOpenGroups] = useState({})
  const [update, setUpdate] = useState(null)
  const [updating, setUpdating] = useState(null)
  const location = useLocation()
  const user = session?.user
  const plan = session?.plan
  const nav = user?.isAdmin ? ADMIN_NAV : NAV

  useEffect(() => {
    if (!isDesktop) return undefined
    let alive = true
    checkUpdate()
      .then((info) => { if (alive && info?.available) setUpdate(info) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  const startUpdate = async () => {
    if (!update?.url || updating !== null) return
    setUpdating(0)
    const off = onUpdateProgress((percent) => setUpdating(percent))
    const result = await installUpdate(update.url, update.sha256)
    off()
    if (result?.ok) setUpdate(null)
    else setUpdating(null)
  }

  useEffect(() => { setNavOpen(false) }, [location.pathname])
  useEffect(() => { refresh().catch(() => {}) }, [location.pathname, refresh])

  const toggleGroup = (label) => setOpenGroups((prev) => ({ ...prev, [label]: !prev[label] }))

  const bottomNav = user?.isAdmin
    ? [
        { to: '/app/admin', icon: 'shield', label: 'Admin', end: true },
        { to: '/app/admin?section=affiliate', icon: 'spark', label: 'Affiliate' },
        { to: '/app/admin?section=gros', icon: 'building', label: 'Gros' },
        { to: '/app/profile', icon: 'profile', label: 'Profile' },
      ]
    : [
        { to: '/app', icon: 'dashboard', label: 'Accueil', end: true },
        { to: '/app/search', icon: 'search', label: 'Recherche' },
        { to: '/app/leads', icon: 'leads', label: 'Leads' },
        { to: '/app/affiliate', icon: 'spark', label: 'Affiliation' },
      ]

  return (
    <div className="shell has-bottom-nav">
      <aside className={`sidebar ${navOpen ? 'open' : ''}`}>
        <div className="sidebar-top">
          <Brand />
          <button className="icon-btn sidebar-close" onClick={() => setNavOpen(false)} aria-label="Close navigation">
            <Icon name="close" />
          </button>
        </div>

        <nav className="nav">
          <span className="nav-label">{user?.isAdmin ? 'Admin' : 'Workspace'}</span>
          {nav.map((item) => {
            if (item.type === 'group') {
              // Query links (Admin > section) must match exactly, and plain links only
              // match when no other child of the group is selected.
              const href = location.pathname + location.search
              const activeChild =
                item.children.find((c) => c.to === href) ||
                item.children.find((c) => !c.to.includes('?') && c.to === location.pathname)
              const childActive = Boolean(activeChild)
              const open = openGroups[item.label] ?? (childActive || item.open)
              return (
                <div key={item.label} className="nav-group">
                  <button
                    type="button"
                    className={`nav-item nav-group-head ${childActive ? 'active' : ''}`}
                    onClick={() => toggleGroup(item.label)}
                    aria-expanded={open}
                  >
                    <Icon name={item.icon} size={18} />
                    <span>{item.label}</span>
                    {item.dev ? <span className="nav-dev-badge">En développement</span> : null}
                    <Icon name="chevron" size={14} className={`nav-chevron ${open ? 'open' : ''}`} />
                  </button>
                  {open ? (
                    <div className="nav-group-children">
                      {item.children.map((child) => (
                        <NavLink
                          key={child.to}
                          to={child.to}
                          className={`nav-item nav-child ${activeChild === child ? 'active' : ''}`}
                        >
                          <span>{child.label}</span>
                        </NavLink>
                      ))}
                    </div>
                  ) : null}
                </div>
              )
            }
            return (
              <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
                <Icon name={item.icon} size={18} />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>

{!user?.isAdmin ? (
          <div className="sidebar-card">
            <span className="eyebrow light">Current plan</span>
            <strong>{plan?.name || 'Base'}</strong>
            <p className="small">{user?.creditsRemaining ?? 0} lead credits left</p>
            <Link className="btn btn-light btn-sm" to="/app/billing">Manage plan</Link>
          </div>
        ) : null}

        {update?.available ? (
          <div className="sidebar-card update-card">
            <span className="eyebrow light">Update available</span>
            <strong>v{update.latest}</strong>
            <p className="small">You have v{update.current}.</p>
            <button className="btn btn-update btn-sm" onClick={startUpdate} disabled={updating !== null}>
              <span className="update-dot" aria-hidden="true" />
              {updating === null
                ? `Update to v${update.latest}${formatUpdateDate(update.date) ? ` · ${formatUpdateDate(update.date)}` : ''}`
                : `Updating… ${updating}%`}
            </button>
          </div>
        ) : null}

        <div className="sidebar-foot">
          <div className="sidebar-user">
            <span className="avatar">{(user?.fullName || 'A').slice(0, 1).toUpperCase()}</span>
            <span className="sidebar-user-text">
              <strong>{user?.fullName}</strong>
              <small>{user?.email}</small>
            </span>
          </div>
          <button className="nav-item logout" onClick={logout}>
            <Icon name="logout" size={18} />
            <span>Log out</span>
          </button>
          <p className="sidebar-version">AGENT FOX AI v{appVersion}</p>
        </div>
      </aside>

      {navOpen ? <div className="sidebar-scrim" onClick={() => setNavOpen(false)} /> : null}

      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setNavOpen(true)} aria-label="Open navigation">
            <Icon name="menu" />
          </button>
          <div className="topbar-brand"><Brand compact /></div>
          <GlobalSearch />
          <div className="topbar-spacer" />
          <CountrySelect />
          <span className="pill pill-blue credit-pill">
            <Icon name="spark" size={14} /> {user?.creditsRemaining ?? 0} credits
          </span>
          <Link to="/app/profile" className="topbar-avatar" aria-label="Your profile">
            <span>{(user?.fullName || 'A').slice(0, 1).toUpperCase()}</span>
            <i aria-hidden="true" />
          </Link>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        {bottomNav.map((item) => {
          const href = location.pathname + location.search
          const active = item.to.includes('?')
            ? href === item.to
            : location.pathname === item.to || (item.to === '/app/affiliate' && location.pathname.startsWith('/app/affiliate'))
          return (
            <Link key={item.to} to={item.to} className={`bottom-nav-item ${active ? 'active' : ''}`}>
              <Icon name={item.icon} size={20} />
              <span>{item.label}</span>
            </Link>
          )
        })}
        <button type="button" className="bottom-nav-item" onClick={() => setNavOpen(true)}>
          <Icon name="menu" size={20} />
          <span>Menu</span>
        </button>
      </nav>
    </div>
  )
}

function Protected() {
  const { session, loading } = useAuth()
  const location = useLocation()
  if (loading) return <div className="boot"><Spinner label="Loading your workspace…" /></div>
  if (!session?.user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <AppLayout />
}

// Admins land on their own console, not on the lead workspace.
function HomeEntry() {
  const { session } = useAuth()
  return session?.user?.isAdmin ? <Navigate to="/app/admin" replace /> : <DashboardPage />
}

// The site root shows the dashboard. A visitor sees a preview, and any action
// asks to sign in or create an account first.
function RootEntry() {
  const { session, loading } = useAuth()
  if (loading) return <div className="boot"><Spinner label="Loading…" /></div>
  if (!session?.user) return <LandingPage />
  return <Navigate to={session.user.isAdmin ? '/app/admin' : '/app'} replace />
}

function PublicOnly({ children }) {
  const { session, loading } = useAuth()
  if (loading) return <div className="boot"><Spinner label="Loading…" /></div>
  if (session?.user) return <Navigate to="/app" replace />
  return children
}

export default function App() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const { data } = await supabase.auth.getSession()
      if (!data?.session) {
        setSession(null)
        return
      }
      const me = await api('/api/auth/me')
      setSession(me?.user ? me : null)
    } catch {
      setSession(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    refresh()
    const { data } = supabase.auth.onAuthStateChange(() => {
      if (alive) refresh()
    })
    return () => {
      alive = false
      data?.subscription?.unsubscribe?.()
    }
  }, [refresh])

  const login = useCallback(async (payload) => {
    const { error } = await supabase.auth.signInWithPassword({
      email: payload.email,
      password: payload.password,
    })
    if (error) throw new Error(error.message)
    const me = await api('/api/auth/me')
    setSession(me)
    return me
  }, [])

  const signup = useCallback(async (payload) => {
    const { data, error } = await supabase.auth.signUp({
      email: String(payload.email || '').trim(),
      password: payload.password,
      options: {
        ...(/^https?:$/.test(window.location.protocol)
          ? { emailRedirectTo: `${window.location.origin}/login` }
          : {}),
        data: {
          full_name: payload.fullName,
          company: payload.company || null,
          country: payload.country || null,
        },
      },
    })
    if (error) throw new Error(error.message)
    // When email confirmation is enabled Supabase returns no session yet.
    if (!data.session) {
      throw new Error('Account created. Confirm your email address, then sign in.')
    }
    const me = await api('/api/auth/me')
    setSession(me)
    return me
  }, [])

  const logout = useCallback(async () => {
    await supabase.auth.signOut()
    setSession(null)
  }, [])

  const value = { session, loading, refresh, login, signup, logout, setSession }

  return (
    <AuthContext.Provider value={value}>
      <ToastProvider>
        <Routes>
          <Route path="/" element={<RootEntry />} />
          <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
          <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />
          <Route path="/forgot" element={<PublicOnly><ForgotPage /></PublicOnly>} />
          {/* No PublicOnly here: the recovery link opens a short session, and
              redirecting on a session would skip the password form. */}
          <Route path="/reset" element={<ResetPage />} />
          <Route path="/pricing" element={<PricingPage publicPage />} />
          <Route path="/app" element={<Protected />}>
            <Route index element={<HomeEntry />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="searches/:searchId" element={<SearchPage />} />
            <Route path="leads" element={<LeadsPage />} />
            <Route path="exports" element={<ExportsPage />} />
            <Route path="billing" element={<BillingPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="affiliate" element={<AffiliateCatalogPage />} />
            <Route path="affiliate/cart" element={<AffiliateCartPage />} />
            <Route path="affiliate/formation" element={<AffiliateFormationPage />} />
            <Route path="affiliate/orders" element={<AffiliateOrdersPage />} />
            <Route path="affiliate/p/:id" element={<AffiliateProductPage />} />
            <Route path="marche-dz" element={<MarcheDzPage />} />
            <Route path="admin" element={<AdminPage />} />
            <Route path="coming-soon" element={<ComingSoonPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ToastProvider>
    </AuthContext.Provider>
  )
}
