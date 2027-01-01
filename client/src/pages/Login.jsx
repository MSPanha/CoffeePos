import { useState } from 'react'
import { useAuth } from '../auth'
import { Icon } from '../ui'

export default function Login() {
  const { login } = useAuth()
  const [u, setU] = useState(''), [p, setP] = useState(''), [show, setShow] = useState(false), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault(); setErr(''); setBusy(true)
    try { await login(u.trim(), p) } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  return (
    <section className="login on">
      <div className="hero"><h2>Coffee Shop Management System</h2></div>
      <div className="lc">
        <form className="glass" onSubmit={submit}>
          <div className="brand" style={{ padding: '0 0 24px' }}><div className="logo"><Icon n="cup" /></div><b>CSMS</b></div>
          <h1 style={{ fontSize: 26, marginBottom: 4 }}>Welcome back</h1>
          <p className="muted" style={{ marginBottom: 24 }}>Sign in to manage your café.</p>
          <div className="field"><label htmlFor="u">Username</label><input id="u" value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" required /></div>
          <div className="field">
            <label htmlFor="pw">Password</label>
            <div style={{ position: 'relative' }}>
              <input id="pw" type={show ? 'text' : 'password'} value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" required />
              <button type="button" className="link" onClick={() => setShow(!show)} style={{ position: 'absolute', right: 14, top: 12, fontSize: 12 }}>{show ? 'Hide' : 'Show'}</button>
            </div>
          </div>
          {err && <p role="alert" className="small" style={{ color: 'var(--err)', marginBottom: 12 }}>{err}</p>}
          <button className="btn p w" disabled={busy}>{busy ? 'Signing in…' : 'Login'}</button>
          <p className="small" style={{ textAlign: 'center', marginTop: 16 }}>No account? <span style={{ color: 'var(--cyan)' }}>Contact your Admin</span></p>
        </form>
      </div>
    </section>
  )
}
