import { createContext, useContext, useEffect, useState } from 'react'
import { post, TOKEN_KEY, USER_KEY } from './api'

const Ctx = createContext(null)
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem(USER_KEY)) } catch { return null }
  })
  const logout = () => {
    localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); setUser(null)
  }
  useEffect(() => {
    window.addEventListener('csms:logout', logout)
    return () => window.removeEventListener('csms:logout', logout)
  }, [])
  const login = async (username, password) => {
    const r = await post('/auth/login', { username, password })
    localStorage.setItem(TOKEN_KEY, r.token); localStorage.setItem(USER_KEY, JSON.stringify(r.user))
    setUser(r.user)
    return r.user
  }
  return <Ctx.Provider value={{ user, login, logout, isAdmin: user?.role === 'Admin' }}>{children}</Ctx.Provider>
}
