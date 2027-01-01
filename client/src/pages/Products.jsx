import { useEffect, useState } from 'react'
import { get, post, put } from '../api'
import { $, c4, Drawer, Err, fmt, Pill, StockPill, Tabs, Tbl, useLoad, useToast } from '../ui'

/* ---------- product drawer: product + variants + recipes + modifier groups ---------- */
function ProductDrawer({ p, cats, mods, ings, onClose, onSaved }) {
  const toast = useToast()
  const [d, setD] = useState(null), [err, setErr] = useState('')
  useEffect(() => {
    if (!p) return setD({ id: 0, name: '', category_id: cats[0]?.id || '', image_url: '', is_active: true, modifier_group_ids: [], variants: [{ name: 'Regular', price: '', is_active: true, recipe: [] }] })
    Promise.all(p.variants.map((v) => get(`/products/variants/${v.id}/recipe`))).then((rs) =>
      setD({ id: p.id, name: p.name, category_id: p.category_id, image_url: p.image_url || '', is_active: p.is_active, modifier_group_ids: p.modifier_groups.map((g) => g.id),
        variants: p.variants.map((v, i) => ({ id: v.id, name: v.name, price: String(v.price), is_active: v.is_active, recipe: rs[i].map((r) => ({ ingredient_id: r.ingredient_id, quantity: r.quantity })) })) })
    ).catch((e) => setErr(e.message))
  }, [])
  if (!d) return <Drawer onClose={onClose}><Err m={err} /><p className="muted">Loading…</p></Drawer>

  const setV = (i, patch) => setD({ ...d, variants: d.variants.map((v, k) => (k === i ? { ...v, ...patch } : v)) })
  const ing = (id) => ings.find((x) => x.id === +id)

  async function save() {
    setErr('')
    if (!d.name.trim()) return setErr('Enter a product name.')
    if (!d.variants.length) return setErr('Add at least one variant.')
    for (const v of d.variants) if (!v.name.trim() || isNaN(parseFloat(v.price)) || parseFloat(v.price) < 0) return setErr('Every variant needs a name and a price of 0 or more.')
    const vbody = (v) => ({ name: v.name.trim(), price: parseFloat(v.price), recipe: v.recipe.map((r) => ({ ingredient_id: +r.ingredient_id, quantity: +r.quantity })) })
    try {
      if (!d.id) {
        await post('/products', { category_id: +d.category_id, name: d.name.trim(), ...(d.image_url.trim() && { image_url: d.image_url.trim() }), variants: d.variants.map(vbody), modifier_group_ids: d.modifier_group_ids })
      } else {
        await put('/products/' + d.id, { name: d.name.trim(), category_id: +d.category_id, ...(d.image_url.trim() && { image_url: d.image_url.trim() }), is_active: d.is_active, modifier_group_ids: d.modifier_group_ids })
        for (const v of d.variants) {
          if (v.id) await put('/products/variants/' + v.id, { ...vbody(v), is_active: v.is_active })
          else await post(`/products/${d.id}/variants`, vbody(v))
        }
      }
      toast('Product saved.', 1); onSaved()
    } catch (e) { setErr(e.message) }
  }

  return (
    <Drawer onClose={onClose}>
      <h3>{d.id ? 'Edit' : 'Add'} Product</h3>
      <div className="dcols">
        <div>
          <Err m={err} />
          <div className="field"><label htmlFor="pn">Name</label><input id="pn" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></div>
          <div className="field"><label htmlFor="pc">Category</label>
            <select id="pc" value={d.category_id} onChange={(e) => setD({ ...d, category_id: e.target.value })}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
          <div className="field"><label htmlFor="pi">Image URL (optional)</label><input id="pi" value={d.image_url} onChange={(e) => setD({ ...d, image_url: e.target.value })} /></div>
          <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 16 }}><input type="checkbox" style={{ width: 20, height: 20 }} checked={d.is_active} onChange={(e) => setD({ ...d, is_active: e.target.checked })} />Active</label>
          <label>Modifier groups offered at the POS</label>
          {mods.map((g) => (
            <label key={g.id} className="ci" style={{ margin: 0, color: 'var(--h)', fontWeight: 500 }}>
              <span>{g.name} <span className="small">{g.is_optional ? 'optional' : 'required'}, {g.min_select}–{g.max_select}</span></span>
              <input type="checkbox" style={{ width: 20, height: 20 }} checked={d.modifier_group_ids.includes(g.id)}
                onChange={(e) => setD({ ...d, modifier_group_ids: e.target.checked ? [...d.modifier_group_ids, g.id] : d.modifier_group_ids.filter((x) => x !== g.id) })} />
            </label>
          ))}
        </div>
        <div>
          <label>Variants, prices and recipes</label>
          {d.variants.map((v, i) => (
            <VariantBox key={i} v={v} ings={ings} ing={ing} isNew={!v.id}
              onChange={(patch) => setV(i, patch)} onRemove={() => setD({ ...d, variants: d.variants.filter((_, k) => k !== i) })} />
          ))}
          <button className="btn s" onClick={() => setD({ ...d, variants: [...d.variants, { name: '', price: '', is_active: true, recipe: [] }] })}>+ Variant</button>
        </div>
      </div>
      <div className="dfoot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn p" onClick={save}>Save</button></div>
    </Drawer>
  )
}

function VariantBox({ v, ings, ing, isNew, onChange, onRemove }) {
  const [ni, setNi] = useState(ings[0]?.id || ''), [nq, setNq] = useState('')
  function addLine() {
    const q = parseFloat(nq)
    if (!ni || !(q >= 0.01)) return
    onChange({ recipe: [...v.recipe.filter((r) => +r.ingredient_id !== +ni), { ingredient_id: +ni, quantity: q }] }) // one line per ingredient
    setNq('')
  }
  return (
    <div style={{ border: '1px solid var(--line)', borderRadius: 12, padding: 12, marginBottom: 12 }}>
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        <input value={v.name} onChange={(e) => onChange({ name: e.target.value })} placeholder="Name" aria-label="Variant name" />
        <input value={v.price} onChange={(e) => onChange({ price: e.target.value })} placeholder="Price" aria-label="Price" inputMode="decimal" style={{ width: 90 }} />
        {isNew && <button className="btn s" aria-label="Remove variant" onClick={onRemove}>✕</button>}
      </div>
      {!isNew && <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}><input type="checkbox" style={{ width: 18, height: 18 }} checked={v.is_active} onChange={(e) => onChange({ is_active: e.target.checked })} />Active</label>}
      <div>
        {v.recipe.map((r) => {
          const g = ing(r.ingredient_id)
          return (
            <span key={r.ingredient_id} className="pill ok" style={{ margin: '0 6px 6px 0' }}>{g?.name} {r.quantity} {g?.unit}{' '}
              <button style={{ background: 'none', border: 0, color: 'inherit', cursor: 'pointer', padding: 0 }} aria-label="Remove" onClick={() => onChange({ recipe: v.recipe.filter((x) => x !== r) })}>✕</button></span>
          )
        })}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <select value={ni} onChange={(e) => setNi(e.target.value)} aria-label="Ingredient">{ings.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.unit})</option>)}</select>
        <input value={nq} onChange={(e) => setNq(e.target.value)} placeholder="Qty" inputMode="decimal" style={{ width: 80 }} aria-label="Quantity" />
        <button className="btn s" onClick={addLine}>Add</button>
      </div>
    </div>
  )
}

/* ---------- products tab ---------- */
function ProductList() {
  const toast = useToast()
  const prods = useLoad(() => get('/products?all=1')), cats = useLoad(() => get('/products/categories'))
  const mods = useLoad(() => get('/products/modifiers')), ings = useLoad(() => get('/stock/ingredients'))
  const [q, setQ] = useState(''), [cat, setCat] = useState(''), [nc, setNc] = useState(''), [edit, setEdit] = useState(undefined)
  const list = (prods.data || []).filter((p) => (!cat || p.category_id === +cat) && p.name.toLowerCase().includes(q.toLowerCase()))
  const ready = cats.data && mods.data && ings.data
  async function addCat() {
    if (!nc.trim()) return toast('Enter a category name.')
    try { await post('/products/categories', { name: nc.trim() }); setNc(''); cats.reload(); toast('Category added.', 1) } catch (e) { toast(e.message) }
  }
  async function toggle(p) {
    try { await put('/products/' + p.id, { is_active: !p.is_active }); prods.reload() } catch (e) { toast(e.message) }
  }
  return (
    <>
      <div className="tools">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" />
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category"><option value="">All categories</option>{(cats.data || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <input value={nc} onChange={(e) => setNc(e.target.value)} placeholder="New category" aria-label="New category" style={{ maxWidth: 170, flex: 'none' }} />
        <button className="btn" onClick={addCat}>Add category</button>
        <button className="btn p" disabled={!ready} onClick={() => setEdit(null)}>+ Add Product</button>
      </div>
      <Err m={prods.err || cats.err || mods.err || ings.err} />
      <Tbl head={['Image', 'Name', 'Category', 'Selling price', 'Variants', 'Status', 'Actions']}
        rows={list.map((p) => {
          const pr = p.variants.map((v) => v.price), lo = Math.min(...pr), hi = Math.max(...pr)
          return [<div key="i" className="thumb" style={p.image_url ? { background: `center/cover url(${p.image_url})` } : undefined} />, p.name, p.category, lo === hi ? $(lo) : `${$(lo)} – ${$(hi)}`, p.variants.length,
            p.is_active ? <Pill c="ok">Active</Pill> : <Pill c="err">Inactive</Pill>,
            <span key="a"><button className="btn s" disabled={!ready} onClick={() => setEdit(p)}>Edit</button>{' '}<button className={'btn s' + (p.is_active ? ' d' : '')} onClick={() => toggle(p)}>{p.is_active ? 'Deactivate' : 'Activate'}</button></span>]
        })} />
      {edit !== undefined && <ProductDrawer p={edit} cats={cats.data} mods={mods.data} ings={ings.data.filter((g) => g.is_active)} onClose={() => setEdit(undefined)} onSaved={() => { setEdit(undefined); prods.reload() }} />}
    </>
  )
}

/* ---------- ingredients tab ---------- */
function IngredientDrawer({ g, onClose, onSaved }) {
  const toast = useToast()
  const [d, setD] = useState({ name: g.name, unit: g.unit, reorder_level: String(g.reorder_level), is_active: g.is_active }), [err, setErr] = useState('')
  const [adj, setAdj] = useState({ quantity: '', reason: '' })
  async function save() {
    setErr('')
    try { await put('/stock/ingredients/' + g.id, { name: d.name.trim(), unit: d.unit.trim(), reorder_level: parseFloat(d.reorder_level) || 0, is_active: d.is_active }); toast('Ingredient saved.', 1); onSaved() } catch (e) { setErr(e.message) }
  }
  async function adjust() {
    setErr('')
    const q = parseFloat(adj.quantity)
    if (!q) return setErr('Enter a signed, non-zero quantity (e.g. -50 or 200).')
    if (!adj.reason.trim()) return setErr('Enter a reason.')
    try { await post('/stock/adjust', { ingredient_id: g.id, quantity: q, reason: adj.reason.trim() }); toast('Stock adjusted.', 1); onSaved() } catch (e) { setErr(e.message) }
  }
  return (
    <Drawer onClose={onClose}>
      <h3>{g.name}</h3>
      <div style={{ flex: 1, overflow: 'auto' }}>
        <Err m={err} />
        <p className="muted" style={{ marginBottom: 16 }}>In stock: {g.stock} {g.unit}</p>
        <div className="field"><label htmlFor="in">Name</label><input id="in" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></div>
        <div className="field"><label htmlFor="iu">Unit</label><input id="iu" value={d.unit} onChange={(e) => setD({ ...d, unit: e.target.value })} /></div>
        <div className="field"><label htmlFor="ir">Reorder level</label><input id="ir" inputMode="decimal" value={d.reorder_level} onChange={(e) => setD({ ...d, reorder_level: e.target.value })} /></div>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 16 }}><input type="checkbox" style={{ width: 20, height: 20 }} checked={d.is_active} onChange={(e) => setD({ ...d, is_active: e.target.checked })} />Active</label>
        <button className="btn p s" onClick={save}>Save details</button>
        <h3 style={{ margin: '24px 0 12px' }}>Adjust stock</h3>
        <div className="three" style={{ gridTemplateColumns: '1fr 2fr auto' }}>
          <div><label htmlFor="aq">Quantity (+/-)</label><input id="aq" inputMode="decimal" value={adj.quantity} onChange={(e) => setAdj({ ...adj, quantity: e.target.value })} /></div>
          <div><label htmlFor="ar">Reason</label><input id="ar" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} /></div>
          <button className="btn" onClick={adjust}>Adjust</button>
        </div>
      </div>
      <div className="dfoot"><button className="btn" onClick={onClose}>Close</button></div>
    </Drawer>
  )
}

const REASONS = ['Restock', 'Spoilage', 'Waste', 'Damaged', 'Correction']
const NO_FILTER = { ingredient_id: '', type: '', from: '', to: '' }

function StockAdjust({ ings, onDone }) {
  const toast = useToast()
  const blank = { ingredient_id: '', quantity: '', type: 'IN', reason: REASONS[0], note: '' }
  const [d, setD] = useState(blank), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value })

  async function apply(e) {
    e.preventDefault()
    setErr('')
    const g = ings.find((x) => x.id === +d.ingredient_id)
    const q = Number(d.quantity)
    if (!g) return setErr('Choose an ingredient.')
    if (!(q >= 0.01)) return setErr('Enter a quantity above 0.')
    if (d.type === 'OUT' && q > g.stock) return setErr(`Cannot remove more than current stock (${g.stock} ${g.unit}).`)
    if (!window.confirm(`${d.type === 'IN' ? 'Add' : 'Remove'} ${q} ${g.unit} of ${g.name} (${d.reason})?`)) return
    const note = d.note.trim()
    setBusy(true)
    try {
      await post('/stock/adjust', { ingredient_id: g.id, type: d.type, quantity: q, reason: note ? `${d.reason} - ${note}` : d.reason })
      setD(blank); toast('Stock updated and recorded in ledger.', 1); onDone()
    } catch (x) { setErr(x.message) }
    setBusy(false)
  }

  return (
    <form className="glass" onSubmit={apply}>
      <h3>Manual stock adjustment</h3>
      <Err m={err} />
      <div className="three" style={{ gridTemplateColumns: '1.4fr .8fr 1fr' }}>
        <div><label htmlFor="si">Ingredient</label>
          <select id="si" value={d.ingredient_id} onChange={set('ingredient_id')}><option value="">Choose…</option>{ings.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.unit})</option>)}</select></div>
        <div><label htmlFor="sq">Quantity</label><input id="sq" inputMode="decimal" placeholder="e.g. 500" value={d.quantity} onChange={set('quantity')} /></div>
        <div><label htmlFor="st">Type</label><select id="st" value={d.type} onChange={set('type')}><option value="IN">Stock in</option><option value="OUT">Stock out</option></select></div>
      </div>
      <div className="three" style={{ gridTemplateColumns: '1fr 2fr auto' }}>
        <div><label htmlFor="sr">Reason</label><select id="sr" value={d.reason} onChange={set('reason')}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select></div>
        <div><label htmlFor="sn">Note (optional)</label><input id="sn" maxLength={150} placeholder="Details for the ledger" value={d.note} onChange={set('note')} /></div>
        <button className="btn p" disabled={busy}>Apply</button>
      </div>
      <p className="small">Manual changes are recorded in the stock ledger with your name and reason.</p>
    </form>
  )
}

function Ingredients() {
  const toast = useToast()
  const [filter, setFilter] = useState(NO_FILTER)
  const qs = new URLSearchParams({ limit: 100, ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)) }).toString()
  const ings = useLoad(() => get('/stock/ingredients')), ledger = useLoad(() => get('/stock/ledger?' + qs), [qs])
  const [f, setF] = useState({ name: '', unit: '', stock: '', reorder_level: '' }), [edit, setEdit] = useState(null)
  const setFil = (k) => (e) => setFilter({ ...filter, [k]: e.target.value })
  async function add(e) {
    e.preventDefault()
    try {
      await post('/stock/ingredients', { name: f.name.trim(), unit: f.unit.trim(), stock: parseFloat(f.stock) || 0, reorder_level: parseFloat(f.reorder_level) || 0 })
      setF({ name: '', unit: '', stock: '', reorder_level: '' }); toast('Ingredient added.', 1); ings.reload(); ledger.reload()
    } catch (x) { toast(x.message) }
  }
  const reload = () => { ings.reload(); ledger.reload() }
  const refresh = () => { setEdit(null); reload() }
  return (
    <>
      <div className="grid g2">
        <form className="glass" onSubmit={add}>
          <h3>Add ingredient</h3>
          <div className="three" style={{ gridTemplateColumns: '2fr 1fr' }}>
            <div><label htmlFor="an">Name</label><input id="an" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></div>
            <div><label htmlFor="au">Unit</label><input id="au" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} placeholder="g, ml, pcs" required /></div>
          </div>
          <div className="three">
            <div><label htmlFor="as">Opening stock</label><input id="as" inputMode="decimal" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} /></div>
            <div><label htmlFor="al">Reorder level</label><input id="al" inputMode="decimal" value={f.reorder_level} onChange={(e) => setF({ ...f, reorder_level: e.target.value })} /></div>
            <button className="btn p">Add</button>
          </div>
        </form>
        <StockAdjust ings={(ings.data || []).filter((g) => g.is_active)} onDone={reload} />
      </div>
      <Err m={ings.err} />
      <Tbl head={['Ingredient', 'Stock', 'Reorder level', 'Status', '']}
        rows={(ings.data || []).map((g) => [g.name, `${g.stock} ${g.unit}`, `${g.reorder_level} ${g.unit}`, g.is_active ? <StockPill g={g} /> : <Pill c="err">Inactive</Pill>, <button className="btn s" onClick={() => setEdit(g)}>Edit / Adjust</button>])} />
      <h3 style={{ margin: '24px 0 12px' }}>Stock ledger</h3>
      <div className="glass">
        <div className="tools" style={{ marginBottom: 12 }}>
          <select value={filter.ingredient_id} onChange={setFil('ingredient_id')} aria-label="Filter ingredient"><option value="">All ingredients</option>{(ings.data || []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
          <select value={filter.type} onChange={setFil('type')} aria-label="Filter type"><option value="">All types</option><option>IN</option><option>OUT</option><option>ADJUSTMENT</option></select>
          <input type="date" value={filter.from} onChange={setFil('from')} aria-label="From date" style={{ minWidth: 0, flex: 'none', width: 170 }} />
          <input type="date" value={filter.to} onChange={setFil('to')} aria-label="To date" style={{ minWidth: 0, flex: 'none', width: 170 }} />
          <button className="btn" onClick={() => setFilter(NO_FILTER)}>Clear</button>
        </div>
        <Err m={ledger.err} />
        <Tbl plain head={['Time', 'Ingredient', 'Type', 'Quantity', 'Balance after', 'Reference', 'By']}
          rows={(ledger.data || []).map((x) => [fmt(x.created_at), x.ingredient, <Pill key="t" c={x.type === 'IN' ? 'ok' : x.type === 'OUT' ? 'err' : 'warn'}>{x.type}</Pill>, `${x.type === 'OUT' ? '-' : x.quantity > 0 ? '+' : ''}${x.quantity} ${x.unit}`, `${x.balance_after} ${x.unit}`, x.reference, x.user])} />
        <p className="small" style={{ marginTop: 10 }}>Showing {(ledger.data || []).length} entries, newest first (up to 100).</p>
      </div>
      {edit && <IngredientDrawer g={edit} onClose={() => setEdit(null)} onSaved={refresh} />}
    </>
  )
}

/* ---------- modifiers tab (read-only: managed in SQL) ---------- */
function Modifiers() {
  const { data, err } = useLoad(() => get('/products/modifiers'))
  return (
    <>
      <p className="muted" style={{ marginBottom: 16 }}>Modifier groups and options are managed in SQL, not through the API.</p>
      <Err m={err} />
      <Tbl head={['Group', 'Rule', 'Option', 'Extra price']}
        rows={(data || []).flatMap((g) => g.options.map((o, i) => [i ? '' : g.name, i ? '' : `${g.is_optional ? 'Optional' : 'Required'}, choose ${g.min_select}–${g.max_select}`, o.name, o.price ? '+' + $(o.price) : '—']))} />
    </>
  )
}

export default function Products() {
  const [tab, setTab] = useState('list')
  return (
    <>
      <Tabs tabs={[['list', 'Products'], ['ing', 'Ingredients'], ['mod', 'Modifiers']]} value={tab} onChange={setTab} />
      {tab === 'list' ? <ProductList /> : tab === 'ing' ? <Ingredients /> : <Modifiers />}
    </>
  )
}
