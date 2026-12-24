# Nova — Executor Build Console

Single-page website for the **Nova** Roblox executor, built around a drag-and-drop
**Build Console** where you upload `Nova.exe`, watch it hash + verify live, and publish it.

No frameworks, no build step, no dependencies.

## Files

| File | Purpose |
|---|---|
| `index.html` | Page structure: hero, upload console, stats, features, steps, FAQ, footer |
| `styles.css` | Full dark theme — starfield, aurora blobs, glass console, responsive layout |
| `app.js` | Starfield canvas, reveal animations, counters, FAQ, upload logic + validation |
| `server.js` | Optional zero-dependency Node server: hosts the site and receives real uploads |
| `uploads/` | Created automatically by `server.js`; holds published `.exe` builds |

## Run it

### 1. Demo mode (zero setup)
Just open `index.html` in a browser. Everything works — file validation, SHA-256 hashing,
drag & drop, progress bar, success animation — uploads are simulated and clearly labeled
as demo publishes.

### 2. Live mode (real uploads stored on disk)
```bash
node server.js
# → http://localhost:8080
```
Pick or drop a `.exe` in the console → the browser streams the raw file to
`POST /api/upload` → the server hashes it with SHA-256 while writing it to `uploads/`
→ returns the server-side hash, shown in the success panel.
You can also open `index.html` straight from disk while the server runs; it will POST
to `http://localhost:8080` automatically.

## What the upload flow checks

- Extension must be `.exe` (client **and** server side)
- Max size 250 MB (client **and** server side)
- Empty files rejected
- SHA-256 fingerprint computed in the browser (files ≤ 96 MB) and again on the server while streaming
- Copy-hash buttons on both the staged card and the success panel
- One-click "Upload another build" + automatic version bump (`v2.4.1 → v2.4.2 → …`)

## Customize

| What | Where |
|---|---|
| Size / hash limits | `MAX_SIZE` in `app.js` and `MAX_BYTES` in `server.js` |
| Colors, gradients, fonts | `:root` tokens at the top of `styles.css` |
| Version number | `.js-version` spans in `index.html` (auto-bumped on publish) |
| Copy / links / FAQ | `index.html` |
| Port | `PORT=8081 node server.js` |

## How publishing works

1. **You (dev)** open the site → Build Console → drop `AetherSetup.exe` → **Verify & Publish**.
2. `server.js` streams it into `uploads/`, hashes it with SHA-256, and marks it as the latest build (`uploads/latest.json`).
3. **Everyone else** clicks **Download free** on the homepage → `GET /download` streams that exact file as an attachment.

There is always exactly one live build: the most recent successful publish. Older `.exe` files in `uploads/` are kept on disk but are not linked anywhere. The raw `/uploads/` folder itself is never served over HTTP — only the latest build via `/download`.

A build is already bundled at `uploads/AetherSetup.exe`, so the Download button works out of the box in live mode.

## API

- `POST /api/upload` — raw binary body, headers `X-Filename: <url-encoded name>`, `Content-Type: application/octet-stream`
  → `200 { ok, filename, size, sha256 }` or `4xx/5xx { ok: false, error }`
- `GET /api/latest` → `{ ok, filename, size, sha256, uploadedAt, downloadUrl }` (`404` until the first publish)
- `GET /download` → streams the latest published `.exe` as a file download (`404` until the first publish)
- `GET /api/health` → `{ ok: true, uptime }`

Uploaded files live in `uploads/`; the folder is blocked over HTTP (`403`), so the only public path to a build is `/download`.

## Deploying (Render / Docker)

Push the project to GitHub, then either:

- **Render → New Web Service, Environment: Node** — Start Command `node server.js`
- **Render → Docker** — uses the included `Dockerfile` (repo root must contain `Dockerfile`, `server.js`, `index.html` together)

> Note: on free/ephemeral hosts `uploads/` is wiped on restart/redeploy. For a permanent download, use a persistent disk or a VPS, or simply re-upload via the console after each deploy.

## Notes for going public

The console is intentionally private (no auth). If you deploy this to a public domain,
put `/api/upload` behind authentication (e.g. a reverse proxy or a token check in
`server.js`) and switch the site to HTTPS so `crypto.subtle` keeps working everywhere.
