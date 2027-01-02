import { useState } from 'react'
import { get } from '../api'
import { $, Err, Pill, Tabs, Tbl, useLoad, ymd } from '../ui'

function preset(k) {
  const now = new Date(), start = new Date()
  if (k === 'week') start.setDate(now.getDate() - ((now.getDay() + 6) % 7)) // Monday
  if (k === 'month') start.setDate(1)
  if (k === 'last') return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: ymd(new Date(now.getFullYear(), now.getMonth(), 0)) }
  return { from: ymd(start), to: ymd(now) }
}

// Quote every cell; a leading = + - @ in text would run as a formula in Excel
const cell = (v) => {
  let s = String(v ?? '')
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s
  return '"' + s.replace(/"/g, '""') + '"'
}

function exportCsv(d) {
  const s = d.summary
  const rows = [
    ['Sales report', d.from, d.to], [],
    ['Summary'], ['Completed orders', s.orders], ['Gross sales', s.gross], ['Discounts', s.discounts], ['Net sales', s.net],
    ['Average order', s.average], ['Voided orders', s.voided_orders], ['Voided amount', s.voided_total], ['Purchase orders', s.purchases], [],
    ['Daily sales'], ['Date', 'Orders', 'Discounts', 'Net sales'], ...d.daily.map((x) => [x.name, x.orders, x.discount, x.total]), [],
    ['Products (before order discounts)'], ['Product', 'Size', 'Quantity', 'Revenue'], ...d.products.map((x) => [x.name, x.variant, x.qty, x.revenue]), [],
    ['Orders'], ['ID', 'Time', 'Cashier', 'Type', 'Payment', 'Subtotal', 'Discount', 'Total', 'Status'],
    ...d.orders.map((x) => [x.id, x.time, x.cashier, x.order_type, x.method, x.subtotal, x.discount, x.total, x.status]), [],
    ['Purchase orders'], ['PO', 'Date', 'Supplier', 'Status', 'Total'], ...d.purchases.map((x) => [x.id, x.date, x.supplier, x.status, x.total]),
  ]
  const blob = new Blob(['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `sales-report_${d.from}_to_${d.to}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export default function Reports() {
  const [range, setRange] = useState(() => preset('month'))
  const [picked, setPicked] = useState('month') // which quick button is active
  const [tab, setTab] = useState('daily')
  const { data, err, reload } = useLoad(() => get(`/reports?from=${range.from}&to=${range.to}`), [range.from, range.to])
  // Never show or export numbers that belong to a different date range
  const d = !err && data && data.from === range.from && data.to === range.to ? data : null
  const s = d?.summary
  const card = (label, value) => <div className="glass kpi"><div><p>{label}</p><h2>{value}</h2></div></div>
  const groupRows = (list) => list.map((x) => [x.name, x.orders, $(x.discount), $(x.total)])

  return (
    <>
      <div className="tools" style={{ alignItems: 'center' }}>
        {[['today', 'Today'], ['week', 'This week'], ['month', 'This month'], ['last', 'Last month']].map(([k, l]) => {
          return <button key={k} className={'btn' + (picked === k ? ' p' : '')} onClick={() => { setPicked(k); setRange(preset(k)) }}>{l}</button>
        })}
        <input type="date" aria-label="From date" value={range.from} max={range.to} onChange={(e) => { if (e.target.value) { setPicked(''); setRange({ ...range, from: e.target.value }) } }} />
        <input type="date" aria-label="To date" value={range.to} min={range.from} onChange={(e) => { if (e.target.value) { setPicked(''); setRange({ ...range, to: e.target.value }) } }} />
        <button className="btn" onClick={reload}>Refresh</button>
        <button className="btn p" disabled={!d} onClick={() => exportCsv(d)}>Export CSV</button>
      </div>
      <Err m={err} />
      {!d && !err && <p className="muted">Loading…</p>}
      {d && <>
        <div className="grid g4">
          {card('Net sales', $(s.net))}
          {card('Completed orders', s.orders)}
          {card('Average order', $(s.average))}
          {card('Purchase orders', $(s.purchases))}
        </div>
        <p className="muted" style={{ marginBottom: 24 }}>Gross {$(s.gross)} · Discounts {$(s.discounts)} · Voided {s.voided_orders} ({$(s.voided_total)}), not counted in sales</p>
        <Tabs tabs={[['daily', 'Daily'], ['products', 'Products'], ['payments', 'Payments'], ['purchases', 'Purchases']]} value={tab} onChange={setTab} />
        {tab === 'daily' && <Tbl head={['Date', 'Orders', 'Discounts', 'Net sales']} rows={groupRows(d.daily)} />}
        {tab === 'products' && <>
          <p className="small" style={{ marginBottom: 8 }}>Revenue includes extras and is before order discounts.</p>
          <Tbl head={['Product', 'Size', 'Quantity', 'Revenue']} rows={d.products.map((x) => [x.name, x.variant, x.qty, $(x.revenue)])} />
        </>}
        {tab === 'payments' && <div className="grid g2">
          <Tbl head={['Payment', 'Orders', 'Discounts', 'Net sales']} rows={groupRows(d.methods)} />
          <Tbl head={['Order type', 'Orders', 'Discounts', 'Net sales']} rows={groupRows(d.types)} />
        </div>}
        {tab === 'purchases' && <>
          <p className="small" style={{ marginBottom: 8 }}>Orders created in this period, including goods not yet received.</p>
          <Tbl head={['PO', 'Date', 'Supplier', 'Status', 'Total']}
            rows={d.purchases.map((x) => ['#' + x.id, x.date, x.supplier, <Pill key="s" c={x.status === 'Received' ? 'ok' : 'warn'}>{x.status}</Pill>, $(x.total)])} />
        </>}
      </>}
    </>
  )
}
