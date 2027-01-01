import { useState } from 'react'
import { get, post } from './api'
import { useAuth } from './auth'
import { $, Drawer, Err, fmt, useLoad, useToast } from './ui'

export function ReceiptBody({ h, lines, subtotal, discount, total, pay, received, voided }) {
  const change = (received || 0) - total
  return (
    <div style={{ flex: 1, overflow: 'auto' }}>
      <div style={{ textAlign: 'center', marginBottom: 8 }}><b style={{ fontSize: 20 }}>Then4 Café</b></div>
      <p className="small" style={{ textAlign: 'center', marginBottom: 12 }}>{h}</p>
      {voided && <p style={{ textAlign: 'center' }}><span className="pill err">Voided{voided !== true ? ': ' + voided : ''}</span></p>}
      {lines.map((l, i) => (
        <div className="ci" key={i}>
          <div><b>{l.n}</b> <span className="small">{l.v} ×{l.q}{l.m ? ' · ' + l.m : ''}</span></div><span>{$(l.t)}</span>
        </div>
      ))}
      <div className="tot" style={{ marginTop: 12 }}><span className="muted">Subtotal</span><span>{$(subtotal)}</span></div>
      {discount > 0 && <div className="tot"><span className="muted">Discount</span><span>-{$(discount)}</span></div>}
      <div className="tot b"><span>Total</span><span>{$(total)}</span></div>
      <div className="tot"><span className="muted">{pay}</span><span>{received > 0 ? $(received) : ''}</span></div>
      {change > 0.004 && <div className="tot"><span className="muted">Change</span><span>{$(change)}</span></div>}
      <p className="small" style={{ textAlign: 'center', marginTop: 16 }}>Thank you!</p>
    </div>
  )
}

export function PrintFooter({ onClose }) {
  return (
    <div className="dfoot noprint">
      <button className="btn" onClick={onClose}>Close</button>
      <button className="btn p" onClick={() => window.print()}>Print receipt</button>
    </div>
  )
}

// Loads a saved sale from GET /api/sales/:id and shows it as a receipt.
export function ReceiptDrawer({ id, onClose, onChanged }) {
  const { isAdmin } = useAuth(), toast = useToast()
  const { data: s, err } = useLoad(() => get('/sales/' + id), [id])
  const [reason, setReason] = useState(''), [verr, setVerr] = useState(''), [asking, setAsking] = useState(false)
  async function doVoid() {
    setVerr('')
    if (!reason.trim()) return setVerr('Enter a reason.')
    try { await post(`/sales/${id}/void`, { reason: reason.trim() }); toast('Sale voided. Ingredients returned to stock.', 1); onChanged && onChanged(); onClose() }
    catch (e) { setVerr(e.message) }
  }
  return (
    <Drawer onClose={onClose}>
      <Err m={err} />
      {!s && !err && <p className="muted">Loading…</p>}
      {s && (
        <>
          <ReceiptBody
            h={`Order #${s.id} · ${fmt(s.created_at)} · ${s.order_type} · ${s.cashier}`}
            lines={s.items.map((i) => ({ n: i.product, v: i.variant, q: i.quantity, m: i.modifiers.map((m) => m.name).join(', '), t: (i.unit_price + i.modifiers.reduce((a, m) => a + m.price, 0)) * i.quantity }))}
            subtotal={s.subtotal} discount={s.discount} total={s.total}
            pay={s.payment ? 'Paid by ' + s.payment.method : ''} received={s.payment?.received_amount}
            voided={s.status === 'Voided' ? s.void_reason || true : false} />
          {isAdmin && s.status === 'Completed' && (
            <div className="noprint" style={{ margin: '12px 0' }}>
              {asking ? (
                <>
                  <Err m={verr} />
                  <div className="field"><label htmlFor="vr">Reason for voiding</label><input id="vr" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
                  <button className="btn d s" onClick={doVoid}>Confirm void</button>
                </>
              ) : <button className="btn d s" onClick={() => setAsking(true)}>Void sale</button>}
            </div>
          )}
        </>
      )}
      <PrintFooter onClose={onClose} />
    </Drawer>
  )
}
