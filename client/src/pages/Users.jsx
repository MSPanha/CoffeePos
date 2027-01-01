import { useState } from 'react'
import { get, post, put } from '../api'
import { Drawer, Err, fmt, Pill, Tbl, useLoad, useToast } from '../ui'

function UserDrawer({ u, onClose, onSaved }) {
  const toast = useToast()
  const [d, setD] = useState({ name: u.name, role: u.role, is_active: u.is_active, password: '' }), [err, setErr] = useState('')
  async function save() {
    setErr('')
    const body = { name: d.name.trim(), role: d.role, is_active: d.is_active }
    if (d.password) { if (d.password.length < 6) return setErr('Password must be at least 6 characters.'); body.password = d.password }
    try { await put('/users/' + u.id, body); toast('User updated.', 1); onSaved() } catch (e) { setErr(e.message) }
  }
  return (
    <Drawer onClose={onClose}>
      <h3>Edit {u.username}</h3>
      <div style={{ flex: 1, overflow: 'auto' }}>
        <Err m={err} />
        <div className="field"><label htmlFor="en">Full name</label><input id="en" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></div>
        <div className="field"><label htmlFor="er">Role</label><select id="er" value={d.role} onChange={(e) => setD({ ...d, role: e.target.value })}><option>Cashier</option><option>Admin</option></select></div>
        <div className="field"><label htmlFor="ep">New password (optional)</label><input id="ep" type="password" value={d.password} onChange={(e) => setD({ ...d, password: e.target.value })} autoComplete="new-password" /></div>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center' }}><input type="checkbox" style={{ width: 20, height: 20 }} checked={d.is_active} onChange={(e) => setD({ ...d, is_active: e.target.checked })} />Active</label>
        <p className="small" style={{ marginTop: 12 }}>You cannot deactivate or demote yourself.</p>
      </div>
      <div className="dfoot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn p" onClick={save}>Save</button></div>
    </Drawer>
  )
}

export default function Users() {
  const { data, err, reload } = useLoad(() => get('/users'))
  const toast = useToast()
  const [f, setF] = useState({ name: '', username: '', password: '', role: 'Cashier' }), [fe, setFe] = useState(''), [edit, setEdit] = useState(null)
  async function add(e) {
    e.preventDefault(); setFe('')
    if (f.password.length < 6) return setFe('Password must be at least 6 characters.')
    try { await post('/users', { ...f, name: f.name.trim(), username: f.username.trim() }); setF({ name: '', username: '', password: '', role: 'Cashier' }); toast('User added.', 1); reload() }
    catch (x) { setFe(x.message) }
  }
  return (
    <>
      <form className="glass" style={{ marginBottom: 24 }} onSubmit={add}>
        <h3>Add user</h3><Err m={fe} />
        <div className="three" style={{ gridTemplateColumns: '2fr 1.5fr 1.5fr 1fr auto' }}>
          <div><label htmlFor="un">Full name</label><input id="un" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></div>
          <div><label htmlFor="uu">Username</label><input id="uu" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required /></div>
          <div><label htmlFor="up">Password</label><input id="up" type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" required /></div>
          <div><label htmlFor="ur">Role</label><select id="ur" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option>Cashier</option><option>Admin</option></select></div>
          <button className="btn p">Add user</button>
        </div>
      </form>
      <Err m={err} />
      <Tbl head={['Name', 'Username', 'Role', 'Created', 'Status', '']}
        rows={(data || []).map((u) => [u.name, u.username, u.role, fmt(u.created_at), u.is_active ? <Pill c="ok">Active</Pill> : <Pill c="err">Inactive</Pill>, <button className="btn s" onClick={() => setEdit(u)}>Edit</button>])} />
      {edit && <UserDrawer u={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload() }} />}
    </>
  )
}
