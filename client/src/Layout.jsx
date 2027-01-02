import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './auth'
import { Icon, ThemeToggle } from './ui'

const TITLES = { dashboard: 'Dashboard', sale: 'Sale', products: 'Product', purchase: 'Purchase', users: 'Users', reports: 'Reports', profile: 'Profile' }
const NAV = [['dashboard', 'Dashboard', 'dash', true], ['sale', 'Sale', 'sale'], ['products', 'Product', 'box', true], ['purchase', 'Purchase', 'buy', true], ['users', 'Users', 'user', true], ['reports', 'Reports', 'dol', true]]

export default function Layout() {
  const { user, isAdmin, logout } = useAuth()
  const title = TITLES[useLocation().pathname.split('/')[1]] || 'Page'
  const ini = user.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()
  const link = ({ isActive }) => (isActive ? 'on' : '')
  return (
    <div className="app on">
      <aside>
        <div className="brand">
          <img className="logo" src="/favicon.svg" alt="" />
          <div><b>CSMS</b><span>Coffee Shop Management System</span></div>
        </div>
        <nav className="nav" aria-label="Main">
          {NAV.filter((n) => !n[3] || isAdmin).map(([k, l, i]) => (
            <NavLink key={k} to={'/' + k} className={link}><span className="tile"><Icon n={i} /></span>{l}</NavLink>
          ))}
        </nav>
        <div className="sec">ACCOUNT PAGES</div>
        <nav className="nav acct">
          <NavLink to="/profile" className={link}><span className="tile"><Icon n="user" /></span>Profile</NavLink>
          <a href="/login" onClick={(e) => { e.preventDefault(); logout() }}><span className="tile"><Icon n="out" /></span>Logout</a>
        </nav>
        <div className="glass help">
          <div className="tile"><Icon n="q" /></div><b>Need help?</b>
          <p className="small" style={{ margin: '4px 0 12px' }}>Talk to your Admin</p>
          <button className="btn w s">Help center</button>
        </div>
      </aside>
      <main>
        <header className="top">
          <div><div className="crumb">Pages / {title}</div><h1>{title}</h1></div>
          <div className="tr">
            <ThemeToggle />
            <Link className="av" to="/profile" aria-label="Open profile">
              <i>{ini}</i><div><span>{user.name}</span><small>{user.role}</small></div>
            </Link>
          </div>
        </header>
        <Outlet />
      </main>
    </div>
  )
}
