import { useState } from 'react'
import { get, post, put } from '../api'
import { $, c4, Drawer, Err, fmt, Pill, Tabs, Tbl, useLoad, useToast } from '../ui'

const stPill = (s) => <Pill c={s === 'Received' ? 'ok' : 'warn'}>{s}</Pill>

function NewPurchase({ onSaved }) {
  const toast = useToast()
  const sup = useLoad(() => get('/purchases/suppliers')), ing = useLoad(() => get('/stock/ingredients'))
  const [s, setS] = useState(''), [i, setI] = useState(''), [q, setQ] = useState(''), [c, setC] = useState(''), [note, setNote] = useState(''), [items, setItems] = useState([]), [err, setErr] = useState('')
  const suppliers = (sup.data || []).filter((x) => x.is_active), ingredients = (ing.data || []).filter((x) => x.is_active)
  const sid = s || suppliers[0]?.id || '', iid = i || ingredients[0]?.id || ''
  const total = items.reduce((t, x) => t + x.quantity * x.unit_cost, 0), units = items.reduce((t, x) => t + x.quantity, 0)
  function add() {
    const qq = parseFloat(q), cc = parseFloat(c)
    if (!(qq > 0) || isNaN(cc) || cc < 0) return toast('Enter a quantity and a unit cost.')
    setItems((l) => [...l.filter((x) => x.ingredient_id !== +iid), { ingredient_id: +iid, quantity: qq, unit_cost: Math.round(cc * 10000) / 10000 }]) // one line per ingredient
    setQ(''); setC('')
  }
  async function save() {
    setErr('')
    if (!sid) return setErr('Choose a supplier.')
    if (!items.length) return setErr('Add at least one item.')
    try {
      const r = await post('/purchases', { supplier_id: +sid, ...(note.trim() && { note: note.trim() }), items })
      toast(`Purchase #${r.id} saved. Receive it when the goods arrive.`, 1); setItems([]); setNote(''); onSaved()
    } catch (e) { setErr(e.message) }
  }
  return (
    <div className="two">
      <div className="glass">
        <Err m={err || sup.err || ing.err} />
        <div className="field"><label htmlFor="sp">Supplier</label>
          <select id="sp" value={sid} onChange={(e) => setS(e.target.value)}>{suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
        <div className="field"><label htmlFor="pi">Ingredient</label>
          <select id="pi" value={iid} onChange={(e) => setI(e.target.value)}>{ingredients.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}</select></div>
        <div className="three">
          <div><label htmlFor="pq">Quantity</label><input id="pq" inputMode="decimal" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div><label htmlFor="pc">Unit cost (USD)</label><input id="pc" inputMode="decimal" value={c} onChange={(e) => setC(e.target.value)} /></div>
          <button className="btn p" onClick={add}>+ Add</button>
        </div>
        <div className="field"><label htmlFor="nt">Note (optional)</label><input id="nt" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <h3 style={{ marginTop: 24 }}>Added items</h3>
        <Tbl plain head={['Ingredient', 'Qty', 'Unit cost', 'Line total', '']}
          rows={items.map((x) => { const g = ingredients.find((y) => y.id === x.ingredient_id); return [g?.name, `${x.quantity} ${g?.unit}`, c4(x.unit_cost), $(x.quantity * x.unit_cost), <button key="r" className="btn s" aria-label="Remove" onClick={() => setItems(items.filter((y) => y !== x))}>✕</button>] })} />
      </div>
      <div className="glass">
        <h3>Purchase summary</h3>
        <div className="tot"><span className="muted">Line items</span><span>{items.length}</span></div>
        <div className="tot"><span className="muted">Total units</span><span>{units}</span></div>
        <div className="tot b"><span>Total</span><span>{$(total)}</span></div>
        <p className="small" style={{ margin: '8px 0' }}>Stock is added when you receive the goods in Purchase History.</p>
        <button className="btn p w" onClick={save}>Save Purchase</button>
      </div>
    </div>
  )
}

function PurchaseDrawer({ id, onClose, onChanged }) {
  const toast = useToast()
  const { data: po, err, reload } = useLoad(() => get('/purchases/' + id), [id])
  const [qty, setQty] = useState({}), [rerr, setRerr] = useState('')
  const rem = (x) => Math.max(0, x.quantity - x.received_quantity)
  async function receive(all) {
    setRerr('')
    let items
    if (!all) {
      items = []
      for (const x of po.items) {
        const v = qty[x.id] === undefined ? 0 : parseFloat(qty[x.id])
        if (isNaN(v) || v < 0 || v > rem(x) + 1e-9) return setRerr(`${x.ingredient}: enter 0 to ${rem(x)}.`)
        if (v > 0) items.push({ detail_id: x.id, quantity: v })
      }
      if (!items.length) return setRerr('Enter a received quantity.')
    }
    try { await post(`/purchases/${id}/receive`, all ? {} : { items }); toast('Goods received. Stock updated.', 1); setQty({}); reload(); onChanged() } catch (e) { setRerr(e.message) }
  }
  const open = po && po.status !== 'Received'
  return (
    <Drawer onClose={onClose}>
      <Err m={err} />
      {po && <>
        <h3>Purchase #{po.id}</h3>
        <p className="muted" style={{ marginBottom: 16 }}>{po.supplier} · {fmt(po.created_at)} {stPill(po.status)}{po.note ? ' · ' + po.note : ''}</p>
        <div style={{ flex: 1, overflow: 'auto' }}>
          <Err m={rerr} />
          <Tbl plain head={['Ingredient', 'Ordered', 'Received', 'Unit cost', open ? 'Receive now' : '']}
            rows={po.items.map((x) => [x.ingredient, `${x.quantity} ${x.unit}`, x.received_quantity, c4(x.unit_cost),
              open && rem(x) > 0 ? <input key="q" style={{ width: 100, height: 36 }} inputMode="decimal" placeholder={String(rem(x))} value={qty[x.id] ?? ''} onChange={(e) => setQty({ ...qty, [x.id]: e.target.value })} aria-label={'Receive ' + x.ingredient} /> : '—'])} />
          <div className="tot b" style={{ marginTop: 12 }}><span>Total</span><span>{$(po.items.reduce((t, x) => t + x.quantity * x.unit_cost, 0))}</span></div>
        </div>
      </>}
      <div className="dfoot">
        <button className="btn" onClick={onClose}>Close</button>
        {open && <><button className="btn" onClick={() => receive(false)}>Receive entered</button><button className="btn p" onClick={() => receive(true)}>Receive all outstanding</button></>}
      </div>
    </Drawer>
  )
}

function History() {
  const [status, setStatus] = useState(''), [open, setOpen] = useState(0)
  const { data, err, reload } = useLoad(() => get('/purchases' + (status ? '?status=' + status : '')), [status])
  return (
    <>
      <div className="tools"><select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option><option>Ordered</option><option>Partial</option><option>Received</option></select></div>
      <Err m={err} />
      <Tbl head={['PO', 'Date', 'Supplier', 'Total', 'Status', 'Created by', '']}
        rows={(data || []).map((p) => ['#' + p.id, fmt(p.created_at), p.supplier, $(p.total), stPill(p.status), p.created_by, <button key="v" className="btn s" onClick={() => setOpen(p.id)}>View details</button>])} />
      {open > 0 && <PurchaseDrawer id={open} onClose={() => setOpen(0)} onChanged={reload} />}
    </>
  )
}

function Suppliers() {
  const toast = useToast()
  const { data, err, reload } = useLoad(() => get('/purchases/suppliers'))
  const [f, setF] = useState({ name: '', phone: '', address: '' })
  async function add(e) {
    e.preventDefault()
    try { await post('/purchases/suppliers', { name: f.name.trim(), ...(f.phone.trim() && { phone: f.phone.trim() }), ...(f.address.trim() && { address: f.address.trim() }) }); setF({ name: '', phone: '', address: '' }); toast('Supplier added.', 1); reload() }
    catch (x) { toast(x.message) }
  }
  async function toggle(s) { try { await put('/purchases/suppliers/' + s.id, { is_active: !s.is_active }); reload() } catch (x) { toast(x.message) } }
  return (
    <>
      <form className="glass" style={{ marginBottom: 24 }} onSubmit={add}>
        <h3>Add supplier</h3>
        <div className="three" style={{ gridTemplateColumns: '2fr 1.5fr 2fr auto' }}>
          <div><label htmlFor="sn">Name</label><input id="sn" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></div>
          <div><label htmlFor="sph">Phone</label><input id="sph" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
          <div><label htmlFor="sa">Address</label><input id="sa" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></div>
          <button className="btn p">Add supplier</button>
        </div>
      </form>
      <Err m={err} />
      <Tbl head={['Supplier', 'Phone', 'Address', 'Status', '']}
        rows={(data || []).map((s) => [s.name, s.phone || '—', s.address || '—', s.is_active ? <Pill c="ok">Active</Pill> : <Pill c="err">Inactive</Pill>, <button key="t" className={'btn s' + (s.is_active ? ' d' : '')} onClick={() => toggle(s)}>{s.is_active ? 'Deactivate' : 'Activate'}</button>])} />
    </>
  )
}

export default function Purchase() {
  const [tab, setTab] = useState('new')
  return (
    <>
      <Tabs tabs={[['new', 'New Purchase'], ['hist', 'Purchase History'], ['sup', 'Suppliers']]} value={tab} onChange={setTab} />
      {tab === 'new' ? <NewPurchase onSaved={() => setTab('hist')} /> : tab === 'hist' ? <History /> : <Suppliers />}
    </>
  )
}
