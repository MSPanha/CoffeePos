// Thin fetch wrapper. Errors from the API are { error: "message" }; we throw that message verbatim.
const BASE = import.meta.env.VITE_API_URL || ''
export const TOKEN_KEY = 'csms_token'
export const USER_KEY = 'csms_user'

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {}
  const token = localStorage.getItem(TOKEN_KEY)
  if (token) headers.Authorization = 'Bearer ' + token
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  let res
  try {
    res = await fetch(BASE + '/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined })
  } catch {
    throw new Error('Cannot reach the server. Is the backend running?')
  }
  let data = null
  try { data = await res.json() } catch { /* empty body */ }
  if (res.status === 401 && !path.startsWith('/auth/login')) {
    localStorage.removeItem(TOKEN_KEY)
    localStorage.removeItem(USER_KEY)
    window.dispatchEvent(new Event('csms:logout'))
  }
  if (!res.ok) throw new Error((data && (data.error || data.message)) || 'Request failed with status ' + res.status)
  return data
}
export const get = (p) => api(p)
export const post = (p, body) => api(p, { method: 'POST', body })
export const put = (p, body) => api(p, { method: 'PUT', body })
