import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth'
import Layout from './Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Sale from './pages/Sale'
import Products from './pages/Products'
import Purchase from './pages/Purchase'
import Users from './pages/Users'
import Reports from './pages/Reports'
import Profile from './pages/Profile'
import NotFound from './pages/NotFound'

function Guard({ children }) {
  const { user } = useAuth()
  return user ? children : <Navigate to="/login" replace />
}
// Cashiers only get Sale + Profile; the server enforces it, this hides what would return 403.
function AdminOnly({ children }) {
  const { isAdmin } = useAuth()
  return isAdmin ? children : <Navigate to="/sale" replace />
}

export default function App() {
  const { user, isAdmin } = useAuth()
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to={isAdmin ? '/dashboard' : '/sale'} replace /> : <Login />} />
      <Route element={<Guard><Layout /></Guard>}>
        <Route path="/" element={<Navigate to={isAdmin ? '/dashboard' : '/sale'} replace />} />
        <Route path="/dashboard" element={<AdminOnly><Dashboard /></AdminOnly>} />
        <Route path="/sale" element={<Sale />} />
        <Route path="/products" element={<AdminOnly><Products /></AdminOnly>} />
        <Route path="/purchase" element={<AdminOnly><Purchase /></AdminOnly>} />
        <Route path="/users" element={<AdminOnly><Users /></AdminOnly>} />
        <Route path="/reports" element={<AdminOnly><Reports /></AdminOnly>} />
        <Route path="/profile" element={<Profile />} />
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
