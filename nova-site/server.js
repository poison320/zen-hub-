// language: JavaScript (Node.js, zero dependencies), file: server.js, target: Node 18+
// Nova — Executor Build Console: static host + streaming build upload API.
// Run: node server.js  →  http://localhost:8080
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const UPLOAD_DIR = path.join(ROOT, 'uploads');
const MAX_BYTES = 250 * 1024 * 1024; // keep in sync with MAX_SIZE in app.js

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

// Any origin may call the API here so the console also works when opened straight from disk (file://)
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Filename'
};

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const LATEST_META = path.join(UPLOAD_DIR, 'latest.json');

/* The public download always serves the most recently published build. */
function getLatestBuild() {
  try {
    const meta = JSON.parse(fs.readFileSync(LATEST_META, 'utf8').replace(/^\uFEFF/, ''));
    const filename = sanitizeFilename(meta.filename);
    if (filename && /\.exe$/i.test(filename)) {
      const filePath = path.join(UPLOAD_DIR, filename);
      const stat = fs.statSync(filePath);
      if (stat.isFile()) {
        return { filename, size: stat.size, sha256: meta.sha256 || null, uploadedAt: meta.uploadedAt || null, filePath };
      }
    }
  } catch (_) { /* fall back to scanning the uploads folder */ }

  try {
    const candidates = fs.readdirSync(UPLOAD_DIR)
      .filter((name) => /\.exe$/i.test(name) && !name.endsWith('.part'))
      .map((name) => {
        const filePath = path.join(UPLOAD_DIR, name);
        const stat = fs.statSync(filePath);
        return { filename: name, size: stat.size, sha256: null, uploadedAt: stat.mtime.toISOString(), filePath, mtime: stat.mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    if (candidates.length) {
      const { mtime, ...build } = candidates[0];
      return build;
    }
  } catch (_) { /* no build yet */ }
  return null;
}

function writeLatestBuild(meta) {
  try {
    fs.writeFileSync(LATEST_META, JSON.stringify(meta, null, 2) + '\n');
  } catch (_) { /* download falls back to newest file in uploads/ */ }
}

function sendJson(res, status, body) {
  if (res.writableEnded || res.destroyed) return;
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
    ...CORS
  });
  res.end(data);
}

function sanitizeFilename(raw) {
  let name = '';
  try {
    name = decodeURIComponent(String(raw || ''));
  } catch (_) {
    name = String(raw || '');
  }
  name = path.basename(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  if (name.length > 120) {
    const ext = path.extname(name);
    name = name.slice(0, Math.max(1, 120 - ext.length)) + ext;
  }
  return name;
}

/* ── POST /api/upload — raw binary body, streamed to disk + SHA-256 ── */
function handleUpload(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Use POST to upload a build.' });
    req.resume();
    return;
  }

  const filename = sanitizeFilename(req.headers['x-filename']);
  if (!filename || !/\.exe$/i.test(filename)) {
    sendJson(res, 400, { ok: false, error: 'Only .exe builds can be published.' });
    req.resume();
    return;
  }

  const declared = Number(req.headers['content-length'] || 0);
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    sendJson(res, 413, { ok: false, error: 'File exceeds the 250 MB limit.' });
    req.resume();
    return;
  }

  const finalPath = path.join(UPLOAD_DIR, filename);
  const tmpPath = finalPath + '.part';

  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(tmpPath);
  let bytes = 0;
  let aborted = false;
  let finalized = false;

  const fail = (status, message) => {
    if (aborted || finalized) return;
    aborted = true;
    req.unpipe(out);
    out.destroy();
    fs.rm(tmpPath, { force: true }, () => {});
    sendJson(res, status, { ok: false, error: message });
  };

  req.on('data', (chunk) => {
    if (aborted) return;
    bytes += chunk.length;
    if (bytes > MAX_BYTES) {
      fail(413, 'File exceeds the 250 MB limit.');
      return;
    }
    hash.update(chunk);
  });

  // Client dropped the connection before sending the whole body
  req.on('close', () => {
    if (!aborted && !finalized && !req.complete) {
      aborted = true;
      req.unpipe(out);
      out.destroy();
      fs.rm(tmpPath, { force: true }, () => {});
    }
  });
  req.on('error', () => fail(500, 'Connection error during upload.'));
  out.on('error', () => fail(500, 'Could not write the upload to disk.'));

  req.pipe(out);

  out.on('finish', () => {
    if (aborted || finalized) return;
    if (bytes === 0) {
      aborted = true;
      fs.rm(tmpPath, { force: true }, () => {});
      sendJson(res, 400, { ok: false, error: 'The upload was empty.' });
      return;
    }
    finalized = true;
    const digest = hash.digest('hex');
    try {
      fs.rmSync(finalPath, { force: true });
      fs.renameSync(tmpPath, finalPath);
    } catch (_) {
      fs.rmSync(tmpPath, { force: true }, () => {});
      sendJson(res, 500, { ok: false, error: 'Could not finalize the build on disk.' });
      return;
    }
    writeLatestBuild({ filename, size: bytes, sha256: digest, uploadedAt: new Date().toISOString() });
    console.log(`[nova] published ${filename} · ${bytes} bytes · sha256 ${digest} · now live at /download`);
    sendJson(res, 200, { ok: true, filename, size: bytes, sha256: digest });
  });
}

/* ── GET /api/latest + GET /download — the public download ─── */
function handleLatest(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }
  const build = getLatestBuild();
  if (!build) {
    sendJson(res, 404, { ok: false, error: 'No build published yet.' });
    return;
  }
  sendJson(res, 200, {
    ok: true,
    filename: build.filename,
    size: build.size,
    sha256: build.sha256,
    uploadedAt: build.uploadedAt,
    downloadUrl: '/download'
  });
}

function handleDownload(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    req.resume();
    return;
  }
  const build = getLatestBuild();
  if (!build) {
    sendJson(res, 404, { ok: false, error: 'No build published yet.' });
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': build.size,
    'Content-Disposition': `attachment; filename="${build.filename.replace(/"/g, '')}"`,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    ...CORS
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(build.filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/* ── Static files ─────────────────────────────────────────────── */
function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    return;
  }

  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch (_) {
    sendJson(res, 400, { ok: false, error: 'Bad request.' });
    return;
  }
  pathname = pathname.replace(/\\/g, '/');
  if (pathname === '/') pathname = '/index.html';

  // Uploaded builds and server internals are never served
  if (
    /^\/(uploads)(\/|$)/i.test(pathname) ||
    /^\/(server\.js|README\.md)/i.test(pathname) ||
    pathname.includes('..') ||
    pathname.includes('\0')
  ) {
    sendJson(res, 403, { ok: false, error: 'Forbidden.' });
    return;
  }

  const filePath = path.normalize(path.join(ROOT, pathname));
  if (filePath !== ROOT && !filePath.startsWith(ROOT + path.sep)) {
    sendJson(res, 403, { ok: false, error: 'Forbidden.' });
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 — not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff'
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  });
}

/* ── Server ───────────────────────────────────────────────────── */
const server = http.createServer((req, res) => {
  let pathname = '';
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch (_) {
    sendJson(res, 400, { ok: false, error: 'Bad request.' });
    return;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }
  if (pathname === '/api/upload') {
    handleUpload(req, res);
    return;
  }
  if (pathname === '/api/health') {
    sendJson(res, 200, { ok: true, uptime: Math.round(process.uptime()) });
    return;
  }
  if (pathname === '/api/latest') {
    handleLatest(req, res);
    return;
  }
  if (pathname === '/download') {
    handleDownload(req, res);
    return;
  }
  serveStatic(req, res);
});

server.requestTimeout = 0; // big uploads over slow links shouldn't be cut off
server.headersTimeout = 60 * 1000;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Try: PORT=8081 node server.js`);
  } else {
    console.error('[nova] server error:', err.message);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ✦ Nova — Executor Build Console');
  console.log(`  → Local:    http://localhost:${PORT}`);
  console.log(`  → Uploads:  ${UPLOAD_DIR}`);
  console.log('');
});
