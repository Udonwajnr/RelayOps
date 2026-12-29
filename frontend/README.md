# RelayOps frontend

Next.js application for RelayOps. See [docs/FRONTEND_ARCHITECTURE.md](../docs/FRONTEND_ARCHITECTURE.md) for how it is built.

```bash
npm install
cp .env.example .env.local   # address of the API
npm run dev                  # http://localhost:3000
```

The API must run and have this address in its `FRONTEND_URL`. Workflows are processed only while the worker runs (`npm run dev:worker` in `backend/`).

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build`, `npm start` | Production build and server |
| `npm run lint` | ESLint |
| `npm test` | Jest. Needs `npm install` in `backend/` too, because definitions are checked with the API's schema. |
