import { useState } from 'react'
import { post } from '../api'
import { useAuth } from '../auth'
import { Err, useToast } from '../ui'

export default function Profile() {
  const { user, logout } = useAuth(), toast = useToast()
  const [cur, setCur] = useState(''), [nw, setNw] = useState(''), [err, setErr] = useState('')
  const ini = user.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()
  async function save(e) {
    e.preventDefault(); setErr('')
    if (nw.length < 6) return setErr('New password must be at least 6 characters.')
    try { await post('/auth/change-password', { current_password: cur, new_password: nw }); setCur(''); setNw(''); toast('Password changed.', 1) }
    catch (x) { setErr(x.message) }
  }
  return (
    <div className="two" style={{ gridTemplateColumns: '1fr 1.5fr' }}>
      <div className="glass" style={{ textAlign: 'center' }}>
        <div style={{ width: 88, height: 88, borderRadius: '50%', background: 'linear-gradient(135deg,var(--pri),var(--purple))', display: 'grid', placeItems: 'center', fontSize: 28, fontWeight: 700, margin: '0 auto 12px' }}>{ini}</div>
        <h2 style={{ fontSize: 20 }}>{user.name}</h2>
        <p className="muted">{user.role} · @{user.username}</p>
        <button className="btn w" style={{ marginTop: 20 }} onClick={logout}>Logout</button>
      </div>
      <form className="glass" onSubmit={save}>
        <h3>Change password</h3>
        <Err m={err} />
        <div className="field"><label htmlFor="cp">Current password</label><input id="cp" type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" required /></div>
        <div className="field"><label htmlFor="np">New password (6+ characters)</label><input id="np" type="password" value={nw} onChange={(e) => setNw(e.target.value)} autoComplete="new-password" required /></div>
        <button className="btn p">Save</button>
      </form>
    </div>
  )
}
