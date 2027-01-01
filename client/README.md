# Then4 CSMS client (React 18 + Vite)

Replaces the HTML prototype. It talks to the Express API from the backend README.

```bash
npm install
npm run dev        # http://localhost:5173  (proxies /api/* to http://localhost:5000)
npm run build
```

- Backend must run on port 5000 (set `PORT=5000` in `server/.env`), or change the proxy in `vite.config.js`.
- Deployed build: copy `.env.example` to `.env`, set `VITE_API_URL`, and add the site origin to `CLIENT_ORIGIN` on the server.
- Session is kept in `localStorage` (`csms_token`, `csms_user`). A 401 clears it and returns to login.
- Cashiers see Sale + Profile only. Admins also see Dashboard, Product, Purchase, Users.

## Files
- `src/api.js` fetch wrapper (reads `data.error`), `src/auth.jsx` session, `src/ui.jsx` shared pieces
- `src/Receipt.jsx` receipt drawer (`GET /api/sales/:id`, print, void)
- `src/pages/` Login, Dashboard, Sale (POS + history), Products (products, ingredients, modifiers), Purchase, Users, Profile, NotFound
