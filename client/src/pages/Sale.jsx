import { useMemo, useState } from 'react'
import { get, post } from '../api'
import { PrintFooter, ReceiptBody, ReceiptDrawer } from '../Receipt'
import { $, Drawer, Err, fmt, Pill, Tabs, Tbl, useLoad, useToast } from '../ui'

// Variant + modifier picker. Rules mirror the API: every group needs min_select..max_select options.
function Customizer({ p, onAdd, onClose }) {
  const [vid, setVid] = useState(p.variants[0]?.id)
  const [sel, setSel] = useState(() => Object.fromEntries(p.modifier_groups.map((g) => [g.id, g.min_select >= 1 && g.max_select === 1 ? [g.options[0].id] : []])))
  const [qty, setQty] = useState(1)
  const v = p.variants.find((x) => x.id === vid)
  const chosen = p.modifier_groups.flatMap((g) => g.options.filter((o) => sel[g.id].includes(o.id)))
  const unit = (v?.price || 0) + chosen.reduce((t, o) => t + o.price, 0)
  const bad = p.modifier_groups.find((g) => sel[g.id].length < g.min_select)
  const toggle = (g, id) => setSel((s) => {
    const cur = s[g.id]
    return { ...s, [g.id]: cur.includes(id) ? cur.filter((x) => x !== id) : cur.length < g.max_select ? [...cur, id] : cur }
  })
  function add() {
    const ids = chosen.map((o) => o.id).sort((a, b) => a - b)
    onAdd({ key: vid + ':' + ids.join(','), variant_id: vid, product: p.name, variant: v.name, price: unit, opts: ids, mods: chosen.map((o) => o.name).join(', '), quantity: Math.max(1, Math.min(100, parseInt(qty) || 1)) })
  }
  return (
    <Drawer onClose={onClose}>
      <h3>{p.name}</h3>
      <div style={{ flex: 1, overflow: 'auto' }}>
        <div className="field"><label htmlFor="cv">Size or type</label>
          <select id="cv" value={vid} onChange={(e) => setVid(+e.target.value)}>{p.variants.map((x) => <option key={x.id} value={x.id}>{x.name} · {$(x.price)}</option>)}</select></div>
        {p.modifier_groups.map((g) => (
          <div className="field" key={g.id}>
            <label>{g.name}{g.max_select > 1 ? ` (up to ${g.max_select})` : g.is_optional ? ' (optional)' : ''}</label>
            {g.max_select === 1 ? (
              <select value={sel[g.id][0] || 0} onChange={(e) => setSel({ ...sel, [g.id]: +e.target.value ? [+e.target.value] : [] })}>
                {g.min_select === 0 && <option value={0}>None</option>}
                {g.options.map((o) => <option key={o.id} value={o.id}>{o.name}{o.price ? ` +${$(o.price)}` : ''}</option>)}
              </select>
            ) : g.options.map((o) => {
              const on = sel[g.id].includes(o.id)
              return (
                <label key={o.id} className="ci" style={{ margin: 0, color: 'var(--h)', fontWeight: 500 }}>
                  <span>{o.name}{o.price ? <span className="small"> +{$(o.price)}</span> : null}</span>
                  <input type="checkbox" style={{ width: 20, height: 20 }} checked={on} disabled={!on && sel[g.id].length >= g.max_select} onChange={() => toggle(g, o.id)} />
                </label>
              )
            })}
          </div>
        ))}
        <div className="field"><label htmlFor="cq">Quantity</label><input id="cq" type="number" min="1" max="100" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
      </div>
      {bad && <p className="small" style={{ color: 'var(--warn)' }}>Please choose {bad.name}.</p>}
      <div className="dfoot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn p" disabled={!!bad} onClick={add}>Add to order · {$(unit * (parseInt(qty) || 1))}</button></div>
    </Drawer>
  )
}

function POS() {
  const toast = useToast()
  const { data: prods, err } = useLoad(() => get('/products'))
  const [cat, setCat] = useState(''), [q, setQ] = useState(''), [pick, setPick] = useState(null), [cart, setCart] = useState([])
  const [type, setType] = useState('Dine-in'), [disc, setDisc] = useState(''), [method, setMethod] = useState('Cash'), [recv, setRecv] = useState('')
  const [rid, setRid] = useState(0), [prev, setPrev] = useState(false), [busy, setBusy] = useState(false)
  const cats = useMemo(() => [...new Set((prods || []).map((p) => p.category))], [prods])
  const list = (prods || []).filter((p) => (!cat || p.category === cat) && p.name.toLowerCase().includes(q.toLowerCase()))
  const sub = cart.reduce((t, l) => t + l.price * l.quantity, 0)
  const dv = Math.min(Number(disc) || 0, sub), total = Math.round((sub - dv) * 100) / 100
  const r = parseFloat(recv), change = isNaN(r) ? null : Math.max(0, r - total)

  const add = (l) => { setCart((c) => (c.find((x) => x.key === l.key) ? c.map((x) => (x.key === l.key ? { ...x, quantity: Math.min(100, x.quantity + l.quantity) } : x)) : [...c, l])); setPick(null) }
  const step = (key, d) => setCart((c) => c.flatMap((x) => (x.key !== key ? [x] : x.quantity + d < 1 ? [] : [{ ...x, quantity: Math.min(100, x.quantity + d) }])))

  async function pay() {
    if (!cart.length) return toast('Add at least one item.')
    if ((Number(disc) || 0) > sub) return toast('Discount cannot exceed the subtotal.')
    if (method === 'Cash' && (isNaN(r) || r < total)) return toast('Amount received must cover the total.')
    setBusy(true)
    try {
      const res = await post('/sales', {
        order_type: type, discount: Number(disc) || 0,
        items: cart.map((l) => ({ variant_id: l.variant_id, quantity: l.quantity, modifier_option_ids: l.opts })),
        payment: method === 'Cash' ? { method, received_amount: r } : { method },
      })
      setCart([]); setDisc(''); setRecv(''); setRid(res.id); toast(`Order #${res.id} paid.`, 1)
    } catch (e) { toast(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="pos">
      <div>
        <Err m={err} />
        <div className="chips">
          {['', ...cats].map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c || 'All'}</button>)}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" />
        <div className="prods">
          {list.map((p) => {
            const price = Math.min(...p.variants.map((v) => v.price))
            return (
              <div className="glass pc" key={p.id}>
                <div className="ph" style={p.image_url ? { background: `center/cover url(${p.image_url})` } : undefined} />
                <b>{p.name}</b>
                <div className="row"><span className="muted">from {$(price)}</span>
                  <button className="plus" aria-label={'Add ' + p.name} onClick={() => setPick(p)}>+</button></div>
              </div>
            )
          })}
          {prods && !list.length && <p className="muted">No products match.</p>}
        </div>
      </div>
      <div className="glass">
        <h3>Current order</h3>
        <div className="seg">{['Dine-in', 'Takeaway'].map((t) => <button key={t} className={type === t ? 'on' : ''} onClick={() => setType(t)}>{t}</button>)}</div>
        {cart.length ? cart.map((l) => (
          <div className="ci" key={l.key}>
            <div><b>{l.product}</b> <span className="small">{l.variant}</span><br /><span className="small">{l.mods ? l.mods + ' · ' : ''}{$(l.price)}</span></div>
            <div className="step">
              <button aria-label="Less" onClick={() => step(l.key, -1)}>-</button>{l.quantity}<button aria-label="More" onClick={() => step(l.key, 1)}>+</button>
              <button aria-label="Remove" onClick={() => step(l.key, -999)}>✕</button>
            </div>
          </div>
        )) : <p className="muted" style={{ padding: '12px 0' }}>Pick a product to start an order.</p>}
        <div className="field" style={{ marginTop: 12 }}><label htmlFor="ds">Discount (USD)</label><input id="ds" inputMode="decimal" value={disc} onChange={(e) => setDisc(e.target.value)} placeholder="0.00" /></div>
        <div className="tot"><span className="muted">Subtotal</span><span>{$(sub)}</span></div>
        {dv > 0 && <div className="tot"><span className="muted">Discount</span><span>-{$(dv)}</span></div>}
        <div className="tot b"><span>Total</span><span>{$(total)}</span></div>
        <div className="seg" style={{ marginTop: 12 }}>{['Cash', 'QR'].map((m) => <button key={m} className={method === m ? 'on' : ''} onClick={() => setMethod(m)}>{m}</button>)}</div>
        {method === 'Cash' && <>
          <div className="field"><label htmlFor="rv">Amount received</label><input id="rv" inputMode="decimal" value={recv} onChange={(e) => setRecv(e.target.value)} /></div>
          <div className="tot"><span className="muted">Change</span><b style={{ color: 'var(--ok)' }}>{change === null ? '—' : $(change)}</b></div>
        </>}
        <button className="btn p w" style={{ marginTop: 12 }} disabled={busy} onClick={pay}>{busy ? 'Paying…' : 'Pay'}</button>
        <button className="btn w" style={{ marginTop: 8 }} onClick={() => (cart.length ? setPrev(true) : toast('Add at least one item.'))}>Print receipt</button>
      </div>
      {pick && <Customizer p={pick} onAdd={add} onClose={() => setPick(null)} />}
      {rid > 0 && <ReceiptDrawer id={rid} onClose={() => setRid(0)} />}
      {prev && (
        <Drawer onClose={() => setPrev(false)}>
          <ReceiptBody h={`Draft · ${fmt(new Date())} · ${type}`} lines={cart.map((l) => ({ n: l.product, v: l.variant, q: l.quantity, m: l.mods, t: l.price * l.quantity }))}
            subtotal={sub} discount={dv} total={total} pay="Not paid yet" received={0} />
          <PrintFooter onClose={() => setPrev(false)} />
        </Drawer>
      )}
    </div>
  )
}

function History() {
  const { data, err, reload } = useLoad(() => get('/sales?limit=100'))
  const [open, setOpen] = useState(0)
  return (
    <>
      <Err m={err} />
      <Tbl head={['Order', 'Time', 'Cashier', 'Type', 'Total', 'Payment', 'Status', '']}
        rows={(data || []).map((s) => ['#' + s.id, fmt(s.created_at), s.cashier, s.order_type, $(s.total), s.method || '—',
          s.status === 'Completed' ? <Pill c="ok">Completed</Pill> : <Pill c="err">Voided</Pill>,
          <button className="btn s" onClick={() => setOpen(s.id)}>View details</button>])} />
      {open > 0 && <ReceiptDrawer id={open} onClose={() => setOpen(0)} onChanged={reload} />}
    </>
  )
}

export default function Sale() {
  const [tab, setTab] = useState('pos')
  return (
    <>
      <Tabs tabs={[['pos', 'POS'], ['hist', 'Sales History']]} value={tab} onChange={setTab} />
      <div style={{ display: tab === 'pos' ? 'block' : 'none' }}><POS /></div>
      {tab === 'hist' && <History />}
    </>
  )
}
