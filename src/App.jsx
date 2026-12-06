import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { api } from './api.js'
import { Icon, Spinner, ToastProvider } from './components.jsx'
import logo from './logo.png'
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

const NAV = [
  { to: '/app', icon: 'dashboard', label: 'Dashboard', end: true },
  { to: '/app/search', icon: 'search', label: 'Find leads' },
  { to: '/app/leads', icon: 'leads', label: 'Lead management' },
  { to: '/app/exports', icon: 'export', label: 'Exports' },
  { to: '/app/billing', icon: 'billing', label: 'Plan & billing' },
  { to: '/app/profile', icon: 'profile', label: 'Profile' },
]

function Brand({ compact = false }) {
  return (
    <Link to="/app" className="brand">
      <span className="brand-mark"><img src={logo} alt="FindThem" /></span>
      {!compact ? (
        <span className="brand-text">
          <strong>FindThem</strong>
          <small>B2B prospecting</small>
        </span>
      ) : null}
    </Link>
  )
}

function AppLayout() {
  const { session, logout, refresh } = useAuth()
  const [navOpen, setNavOpen] = useState(false)
  const location = useLocation()
  const user = session?.user
  const plan = session?.plan

  useEffect(() => { setNavOpen(false) }, [location.pathname])
  useEffect(() => { refresh().catch(() => {}) }, [location.pathname, refresh])

  return (
    <div className="shell">
      <aside className={`sidebar ${navOpen ? 'open' : ''}`}>
        <div className="sidebar-top">
          <Brand />
          <button className="icon-btn sidebar-close" onClick={() => setNavOpen(false)} aria-label="Close navigation">
            <Icon name="close" />
          </button>
        </div>

        <nav className="nav">
          <span className="nav-label">Workspace</span>
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}>
              <Icon name={item.icon} size={18} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-card">
          <span className="eyebrow light">Current plan</span>
          <strong>{plan?.name || 'Trial'}</strong>
          <p className="small">{user?.creditsRemaining ?? 0} lead credits left</p>
          <Link className="btn btn-light btn-sm" to="/app/billing">Manage plan</Link>
        </div>

        <div className="sidebar-foot">
          <div className="sidebar-user">
            <span className="avatar">{(user?.fullName || 'U').slice(0, 1).toUpperCase()}</span>
            <span className="sidebar-user-text">
              <strong>{user?.fullName}</strong>
              <small>{user?.email}</small>
            </span>
          </div>
          <button className="nav-item logout" onClick={logout}>
            <Icon name="logout" size={18} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      {navOpen ? <div className="sidebar-scrim" onClick={() => setNavOpen(false)} /> : null}

      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setNavOpen(true)} aria-label="Open navigation">
            <Icon name="menu" />
          </button>
          <div className="topbar-brand"><Brand compact /></div>
          <div className="topbar-spacer" />
          <span className="pill pill-blue credit-pill">
            <Icon name="spark" size={14} /> {user?.creditsRemaining ?? 0} credits
          </span>
          <Link to="/app/search" className="btn btn-primary btn-sm">
            <Icon name="search" size={15} /> Find new leads
          </Link>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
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
      email: payload.email,
      password: payload.password,
      options: {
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
          <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
          <Route path="/signup" element={<PublicOnly><SignupPage /></PublicOnly>} />
          <Route path="/forgot" element={<PublicOnly><ForgotPage /></PublicOnly>} />
          <Route path="/reset" element={<PublicOnly><ResetPage /></PublicOnly>} />
          <Route path="/pricing" element={<PricingPage publicPage />} />
          <Route path="/app" element={<Protected />}>
            <Route index element={<DashboardPage />} />
            <Route path="search" element={<SearchPage />} />
            <Route path="searches/:searchId" element={<SearchPage />} />
            <Route path="leads" element={<LeadsPage />} />
            <Route path="exports" element={<ExportsPage />} />
            <Route path="billing" element={<BillingPage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Routes>
      </ToastProvider>
    </AuthContext.Provider>
  )
}
