import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <section className="err on">
      <div className="glass">
        <img className="logo" src="/favicon.svg" alt="" style={{ margin: '0 auto 24px' }} />
        <div className="code">404</div>
        <h1 style={{ fontSize: 24, margin: '16px 0 8px' }}>Page not found</h1>
        <p className="muted" style={{ marginBottom: 24 }}>The page you’re looking for doesn’t exist or was moved.</p>
        <Link className="btn p" to="/">Back to Dashboard</Link>
      </div>
    </section>
  )
}
