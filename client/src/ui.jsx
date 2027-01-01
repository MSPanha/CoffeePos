import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export const $ = (n) => '$' + Number(n || 0).toFixed(2)
export const c4 = (n) => '$' + Number(n || 0).toFixed(4)
export const fmt = (d) => new Date(d).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
export const ymd = (d = new Date()) => d.toLocaleDateString('en-CA') // YYYY-MM-DD

const P = {
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z',
  cup: 'M4 8h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V8zM17 10h2a2 2 0 0 1 0 4h-2M7 3v2M11 3v2',
  dash: 'M4 4h7v7H4zM13 4h7v4h-7zM13 11h7v9h-7zM4 14h7v6H4z',
  sale: 'M3 4h2l2 11h11l2-8H6M9 20h.01M17 20h.01',
  box: 'M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8',
  buy: 'M6 3h12l2 5H4zM4 8v12h16V8M9 12h6',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21a8 8 0 0 1 16 0',
  out: 'M9 4H5v16h4M16 8l4 4-4 4M20 12H9',
  q: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01',
  warn: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  cart: 'M3 4h2l2 11h11l2-8H6',
  bag: 'M6 7h12l1 13H5zM9 7a3 3 0 0 1 6 0',
  dol: 'M12 3v18M16 7.5C15 6.5 13.7 6 12 6c-2.2 0-4 1-4 3s1.8 2.5 4 3 4 1 4 3-1.8 3-4 3c-1.7 0-3-.5-4-1.5',
}
export const Icon = ({ n }) => <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><path d={P[n]} /></svg>
export const Pill = ({ c, children }) => <span className={'pill ' + c}>{children}</span>
export const StockPill = ({ g }) =>
  g.stock <= 0 ? <Pill c="err">Out of Stock</Pill> : g.low ? <Pill c="warn">Low Stock</Pill> : <Pill c="ok">In stock</Pill>
export const Err = ({ m }) => (m ? <p role="alert" style={{ color: 'var(--err)', margin: '0 0 16px' }}>{m}</p> : null)

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs">
      {tabs.map(([k, l]) => <button key={k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  )
}

export function Tbl({ head, rows, plain }) {
  return (
    <div className={(plain ? '' : 'glass ') + 'wrap'}>
      <table>
        <thead><tr>{head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.length ? rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)
            : <tr><td colSpan={head.length} className="muted">Nothing here yet.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

export function useLoad(fn, deps = []) {
  const [data, setData] = useState(null), [err, setErr] = useState(''), [n, setN] = useState(0)
  useEffect(() => {
    let ok = true
    setErr('')
    fn().then((x) => ok && setData(x)).catch((e) => ok && setErr(e.message))
    return () => { ok = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n])
  return { data, err, reload: () => setN((x) => x + 1) }
}

const TC = createContext(() => {})
export const useToast = () => useContext(TC)
export function ToastProvider({ children }) {
  const [t, setT] = useState(null), r = useRef()
  const show = useCallback((m, ok) => {
    setT({ m, ok }); clearTimeout(r.current); r.current = setTimeout(() => setT(null), 4000)
  }, [])
  return (
    <TC.Provider value={show}>
      {children}
      {t && <div className={'toast on' + (t.ok ? ' ok' : '')} role="status">{t.m}</div>}
    </TC.Provider>
  )
}

// Side panel rendered straight into <body> so print styles can show it alone.
export function Drawer({ onClose, children }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return createPortal(
    <>
      <div className="scrim on" onClick={onClose} />
      <div className="glass drawer on" role="dialog" aria-modal="true">
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>{children}</div>
      </div>
    </>,
    document.body
  )
}

export function ThemeToggle() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'light')
  const next = theme === 'light' ? 'dark' : 'light'
  function flip() {
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('csms_theme', next) } catch { /* storage blocked */ }
    setTheme(next)
  }
  return <button className="btn s" onClick={flip} aria-label={`Switch to ${next} theme`} title={`Switch to ${next} theme`}><Icon n={next === 'dark' ? 'moon' : 'sun'} /></button>
}
