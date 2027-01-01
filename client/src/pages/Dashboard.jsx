import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../api'
import { useAuth } from '../auth'
import { ReceiptDrawer } from '../Receipt'
import { $, Err, fmt, Icon, Pill, StockPill, Tbl, ymd } from '../ui'

export default function Dashboard() {
  const { user } = useAuth()
  const [d, setD] = useState(null), [err, setErr] = useState(''), [open, setOpen] = useState(0), [tick, setTick] = useState(0), [sh, setSh] = useState(0), [hov, setHov] = useState(false)

  useEffect(() => {
    const t = ymd()
    Promise.all([get('/sales/summary'), get('/stock/ingredients'), get(`/sales?from=${t}&to=${t}&limit=500`)])
      .then(([s, i, o]) => setD({ s, i: i.filter((x) => x.is_active), o }))
      .catch((e) => setErr(e.message))
  }, [tick])

  const n = d ? d.i.length : 0
  useEffect(() => {
    if (hov || !n || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = setInterval(() => setSh((x) => (x + 1) % n), 3500)
    return () => clearInterval(t)
  }, [hov, n])

  if (err) return <Err m={err} />
  if (!d) return <p className="muted">Loading…</p>
  const { s, i: ing, o } = d
  const done = o.filter((x) => x.status === 'Completed')
  const cp = done.length ? Math.round((100 * done.filter((x) => x.method === 'Cash').length) / done.length) : 0
  const dp = done.length ? Math.round((100 * done.filter((x) => x.order_type === 'Dine-in').length) / done.length) : 0
  const low = ing.filter((x) => x.low)
  const hp = ing.length ? Math.round((100 * (ing.length - low.length)) / ing.length) : 100
  const byDay = {}
  s.last_7_days.forEach((r) => { byDay[ymd(new Date(r.sale_date))] = r.total })
  const days = [...Array(7)].map((_, k) => { const x = new Date(); x.setDate(x.getDate() - (6 - k)); return { l: x.toLocaleDateString([], { weekday: 'short' }), t: byDay[ymd(x)] || 0 } })
  const mx = Math.max(...days.map((x) => x.t), 1)
  const pa = days.map((x, k) => [10 + k * 66.7, 150 - (x.t / mx) * 120])
  const line = pa.map((q) => Math.round(q[0]) + ' ' + Math.round(q[1])).join('L')
  const g = ing[sh % (ing.length || 1)]
  const top = s.top_products, best = top[0]
  const kpi = (icon, label, val, color, pop) => (
    <div className={'glass kpi' + (pop ? ' tip' : '')} tabIndex={pop ? 0 : undefined}>
      <div className="tile" style={color ? { background: 'rgba(227,26,26,.15)', color } : undefined}><Icon n={icon} /></div>
      <div><p>{label}</p><h2 style={color ? { color } : undefined}>{val}</h2></div>
      {pop}
    </div>
  )
  const pop = (
    <div className="pop">
      <b>Ingredients running low</b>
      {s.low_stock.length ? s.low_stock.map((x) => (
        <div className="tot" key={x.id}><span>{x.name} <span className="small">{x.stock} / {x.reorder_level} {x.unit}</span></span>{x.stock <= 0 ? <Pill c="err">Out of Stock</Pill> : <Pill c="warn">Low Stock</Pill>}</div>
      )) : <p className="small">None right now.</p>}
    </div>
  )

  return (
    <>
      <div className="grid g4">
        {kpi('dol', 'Today’s Sales', $(s.today.revenue))}
        {kpi('cart', 'Orders Today', s.today.orders)}
        {kpi('bag', 'Discounts Today', $(s.today.discounts))}
        {kpi('warn', 'Low Stock Items', s.low_stock.length, s.low_stock.length ? 'var(--err)' : '', pop)}
      </div>
      <div className="grid g3">
        <div className="glass banner">
          <div><p className="muted">Welcome back,</p><h2 style={{ fontSize: 22, margin: '4px 0 8px' }}>{user.name}</h2><p className="muted" style={{ marginBottom: 16 }}>{s.today.orders} orders so far today.</p>
            <Link className="btn p s" to="/sale" style={{ textDecoration: 'none' }}>New sale</Link></div>
        </div>
        <div className="glass">
          <h3>Stock Health</h3>
          <div className="sh">
            <svg viewBox="0 0 200 110" width="150" aria-label={`Stock health ${hp}%`}>
              <defs><linearGradient id="gg"><stop offset="0" stopColor="#0075FF" /><stop offset="1" stopColor="#21D4FD" /></linearGradient></defs>
              <path d="M20 100A80 80 0 0 1 180 100" fill="none" style={{ stroke: 'var(--track)' }} strokeWidth="14" strokeLinecap="round" />
              <path d="M20 100A80 80 0 0 1 180 100" fill="none" stroke="url(#gg)" strokeWidth="14" strokeLinecap="round" strokeDasharray={`${2.51 * hp} 252`} />
              <text x="86" y="92" textAnchor="middle" style={{ fill: 'var(--h)' }} fontSize="30" fontWeight="700">{hp}%</text>
            </svg>
            {g && (
              <div style={{ flex: 1, minWidth: 150 }} onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}>
                <div className="small">Item {(sh % ing.length) + 1} of {ing.length}</div>
                <b style={{ fontSize: 16 }}>{g.name}</b>
                <p className="muted" style={{ margin: '2px 0 8px' }}>{g.stock} {g.unit} · reorder at {g.reorder_level}</p>
                <div className="pb" style={{ background: 'var(--track)' }}>
                  <i style={{ width: Math.min(100, (g.stock / ((g.reorder_level || 1) * 3)) * 100) + '%', background: g.stock <= 0 ? 'var(--err)' : g.low ? 'var(--warn)' : undefined }} />
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
                  <StockPill g={g} /><span style={{ flex: 1 }} />
                  <button className="btn s" aria-label="Previous item" onClick={() => setSh((sh + ing.length - 1) % ing.length)}>‹</button>
                  <button className="btn s" aria-label="Next item" onClick={() => setSh((sh + 1) % ing.length)}>›</button>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="glass">
          <h3>Best Seller</h3>
          {best ? <div className="kpi"><div><b style={{ fontSize: 18 }}>{best.name}</b><p className="muted">{best.qty} sold</p><p style={{ color: 'var(--cyan)', fontWeight: 700 }}>{$(best.revenue)}</p></div></div> : <p className="muted">No sales yet today.</p>}
        </div>
      </div>
      <div className="grid g2">
        <div className="glass">
          <h3>Sales Overview</h3>
          <svg viewBox="0 0 420 180" width="100%" role="img" aria-label="Sales, last 7 days">
            <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#21D4FD" stopOpacity=".45" /><stop offset="1" stopColor="#0075FF" stopOpacity="0" /></linearGradient></defs>
            <path d={`M${line}L410 160L10 160Z`} fill="url(#ag)" />
            <path d={'M' + line} fill="none" stroke="#21D4FD" strokeWidth="2.5" />
            {days.map((x, k) => (
              <g key={k}>
                <circle cx={Math.round(pa[k][0])} cy={Math.round(pa[k][1])} r="4" fill="#21D4FD"><title>{x.l}: {$(x.t)}</title></circle>
                <text x={Math.round(pa[k][0])} y={Math.round(pa[k][1]) - 10} style={{ fill: 'var(--h)' }} fontSize="11" fontWeight="600" textAnchor={k === 0 ? 'start' : k === 6 ? 'end' : 'middle'}>${Math.round(x.t)}</text>
                <text x={Math.round(pa[k][0])} y="176" fill="#718096" fontSize="11" textAnchor={k === 0 ? 'start' : k === 6 ? 'end' : 'middle'}>{x.l}</text>
              </g>
            ))}
          </svg>
        </div>
        <div className="glass">
          <h3>Top Products</h3>
          {top.length > 0 && <>
            <div className="bars">{top.map((p) => <div key={p.name} style={{ height: (p.qty / top[0].qty) * 100 + '%' }} title={p.name} />)}</div>
            <p className="small" style={{ margin: '-10px 0 16px' }}>{top.map((p) => `${p.name} ${p.qty}`).join(' · ')}</p>
          </>}
          <div className="split"><div className="l"><span>Cash {cp}%</span><span>QR {done.length ? 100 - cp : 0}%</span></div><div className="pb"><i style={{ width: cp + '%' }} /></div></div>
          <div className="split"><div className="l"><span>Dine-in {dp}%</span><span>Takeaway {done.length ? 100 - dp : 0}%</span></div><div className="pb"><i style={{ width: dp + '%' }} /></div></div>
        </div>
      </div>
      <div className="grid g2">
        <div><h3>Low Stock Items</h3>
          <Tbl head={['Ingredient', 'Stock', 'Reorder level', 'Status']}
            rows={s.low_stock.map((x) => [x.name, `${x.stock} ${x.unit}`, x.reorder_level, x.stock <= 0 ? <Pill c="err">Out of Stock</Pill> : <Pill c="warn">Low Stock</Pill>])} /></div>
        <div><h3>Recent Orders</h3>
          <Tbl head={['Order ID', 'Time', 'Amount', 'Status']}
            rows={o.slice(0, 5).map((x) => ['#' + x.id, fmt(x.created_at), $(x.total),
              <button key={x.id} className={'pill ' + (x.status === 'Completed' ? 'ok' : 'err')} onClick={() => setOpen(x.id)} aria-label={`View receipt for order ${x.id}`}>{x.status}</button>])} /></div>
      </div>
      {open > 0 && <ReceiptDrawer id={open} onClose={() => setOpen(0)} onChanged={() => setTick(tick + 1)} />}
    </>
  )
}
