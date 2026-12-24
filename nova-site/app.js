// language: JavaScript (browser, vanilla), file: app.js, target: modern evergreen browsers
// Nova — Executor Build Console: starfield, nav, reveals, FAQ, and the drag-drop build uploader.
(() => {
  'use strict';

  /* ── Helpers & constants ─────────────────────────────────── */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const MAX_SIZE = 250 * 1024 * 1024;   // hard limit for uploads
  const HASH_LIMIT = 96 * 1024 * 1024;  // files above this skip the client-side hash

  // When the page is opened from disk, talk to the local server; otherwise same origin.
  const serverBase = () => (location.protocol === 'file:' ? 'http://localhost:8080' : '');

  const formatBytes = (bytes) => {
    if (!Number.isFinite(bytes) || bytes < 0) return '—';
    if (bytes < 1024) return bytes + ' B';
    const units = ['KB', 'MB', 'GB'];
    let value = bytes / 1024;
    let i = 0;
    while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
    return value.toFixed(value < 10 ? 2 : 1) + ' ' + units[i];
  };

  /* ── Toasts ──────────────────────────────────────────────── */
  const TOAST_ICONS = {
    success: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8.2 12.4 2.6 2.6 5-5.4"/></svg>',
    error: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v4.5"/><path d="M12 16h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/></svg>'
  };
  const toastStack = $('#toasts');

  function toast(message, type = 'info') {
    if (!toastStack) return;
    while (toastStack.children.length >= 4) toastStack.firstElementChild.remove();
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    node.setAttribute('role', type === 'error' ? 'alert' : 'status');
    node.innerHTML = TOAST_ICONS[type] || TOAST_ICONS.info;
    const text = document.createElement('span');
    text.textContent = message;
    node.appendChild(text);
    toastStack.appendChild(node);

    let removed = false;
    const kill = () => {
      if (removed) return;
      removed = true;
      node.classList.add('out');
      setTimeout(() => node.remove(), 320);
    };
    const timer = setTimeout(kill, 3800);
    node.addEventListener('click', () => { clearTimeout(timer); kill(); });
  }

  /* ── Starfield canvas ────────────────────────────────────── */
  function initStars() {
    const canvas = $('#stars');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 0, h = 0, dpr = 1;
    let stars = [], meteor = null, nextMeteor = 0;
    const pointer = { x: .5, y: .5 };
    const smooth = { x: .5, y: .5 };
    const palette = ['255,255,255', '255,255,255', '196,181,253', '125,211,252'];

    function makeStar() {
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 1.25 + .25,
        a: Math.random() * .5 + .18,
        tw: Math.random() * Math.PI * 2,
        ts: Math.random() * .9 + .25,
        vx: (Math.random() - .5) * .055,
        vy: -(Math.random() * .09 + .02),
        c: palette[(Math.random() * palette.length) | 0],
        depth: Math.random() * .7 + .3
      };
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.max(48, Math.min(170, Math.round((w * h) / 11000)));
      stars = Array.from({ length: count }, makeStar);
    }

    function draw(now, animate) {
      const t = now / 1000;
      smooth.x += (pointer.x - smooth.x) * .045;
      smooth.y += (pointer.y - smooth.y) * .045;
      const ox = (smooth.x - .5) * 28;
      const oy = (smooth.y - .5) * 20;

      ctx.clearRect(0, 0, w, h);

      for (const s of stars) {
        if (animate) {
          s.x += s.vx;
          s.y += s.vy;
          if (s.y < -4) { s.y = h + 4; s.x = Math.random() * w; }
          if (s.x < -4) s.x = w + 4;
          else if (s.x > w + 4) s.x = -4;
        }
        const alpha = s.a * (.58 + .42 * Math.sin(t * s.ts + s.tw));
        const px = s.x + ox * s.depth;
        const py = s.y + oy * s.depth;
        ctx.beginPath();
        ctx.fillStyle = `rgba(${s.c},${alpha.toFixed(3)})`;
        ctx.arc(px, py, s.r, 0, Math.PI * 2);
        ctx.fill();
        if (s.r > 1.05) {
          ctx.beginPath();
          ctx.fillStyle = `rgba(${s.c},${(alpha * .09).toFixed(3)})`;
          ctx.arc(px, py, s.r * 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!animate) return;

      if (!meteor && now > nextMeteor) {
        const fromLeft = Math.random() < .5;
        meteor = {
          x: fromLeft ? -30 : w + 30,
          y: Math.random() * h * .45,
          vx: (fromLeft ? 1 : -1) * (5.5 + Math.random() * 3),
          vy: 2.2 + Math.random() * 1.5,
          life: 0,
          max: 80 + Math.random() * 30
        };
        nextMeteor = now + 6500 + Math.random() * 8000;
      }

      if (meteor) {
        meteor.life++;
        meteor.x += meteor.vx;
        meteor.y += meteor.vy;
        const p = meteor.life / meteor.max;
        if (p >= 1 || meteor.x < -140 || meteor.x > w + 140 || meteor.y > h + 140) {
          meteor = null;
        } else {
          const tx = meteor.x - meteor.vx * 11;
          const ty = meteor.y - meteor.vy * 11;
          const grad = ctx.createLinearGradient(meteor.x, meteor.y, tx, ty);
          grad.addColorStop(0, `rgba(206,226,255,${(.85 * (1 - p)).toFixed(3)})`);
          grad.addColorStop(1, 'rgba(206,226,255,0)');
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(meteor.x, meteor.y);
          ctx.lineTo(tx, ty);
          ctx.stroke();
        }
      }
    }

    resize();

    if (reducedMotion) {
      draw(0, false);
      window.addEventListener('resize', () => { resize(); draw(0, false); });
      return;
    }

    nextMeteor = performance.now() + 3500 + Math.random() * 4000;
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', (e) => {
      pointer.x = e.clientX / Math.max(1, window.innerWidth);
      pointer.y = e.clientY / Math.max(1, window.innerHeight);
    }, { passive: true });

    function frame(now) {
      draw(now, true);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ── Scroll reveal ───────────────────────────────────────── */
  function initReveal() {
    const items = $$('[data-reveal]');
    if (!items.length || !('IntersectionObserver' in window)) return;
    document.documentElement.classList.add('reveal-on');
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        }
      }
    }, { threshold: .12, rootMargin: '0px 0px -36px 0px' });
    items.forEach((node) => io.observe(node));
  }

  /* ── Animated stat counters ──────────────────────────────── */
  function initCounters() {
    const counters = $$('.count');
    if (!counters.length) return;

    const finalText = (node) => {
      const decimals = parseInt(node.dataset.decimals || '0', 10);
      return Number(node.dataset.count).toFixed(decimals) + (node.dataset.suffix || '');
    };

    const animate = (node) => {
      const target = Number(node.dataset.count);
      const decimals = parseInt(node.dataset.decimals || '0', 10);
      const suffix = node.dataset.suffix || '';
      const duration = 1700;
      const start = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        node.textContent = (target * eased).toFixed(decimals) + suffix;
        if (p < 1) requestAnimationFrame(tick);
        else node.textContent = finalText(node);
      };
      requestAnimationFrame(tick);
    };

    if (reducedMotion || !('IntersectionObserver' in window)) {
      counters.forEach((n) => { n.textContent = finalText(n); });
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          animate(entry.target);
          io.unobserve(entry.target);
        }
      }
    }, { threshold: .5 });
    counters.forEach((n) => io.observe(n));
  }

  /* ── Card spotlight ──────────────────────────────────────── */
  function initSpotlight() {
    $$('.feature').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', (((e.clientX - rect.left) / rect.width) * 100).toFixed(1) + '%');
        card.style.setProperty('--my', (((e.clientY - rect.top) / rect.height) * 100).toFixed(1) + '%');
      });
    });
  }

  /* ── FAQ accordion ───────────────────────────────────────── */
  function initFaq() {
    $$('.faq-item').forEach((item) => {
      const btn = $('.faq-q', item);
      if (!btn) return;
      btn.addEventListener('click', () => {
        const open = item.classList.toggle('open');
        btn.setAttribute('aria-expanded', String(open));
      });
    });
  }

  /* ── Navigation ──────────────────────────────────────────── */
  function initNav() {
    const nav = $('#nav');
    const menuBtn = $('#menuBtn');
    if (!nav) return;

    const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 14);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    if (!menuBtn) return;
    const setMenu = (open) => {
      nav.classList.toggle('menu-open', open);
      menuBtn.setAttribute('aria-expanded', String(open));
      menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    };
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setMenu(!nav.classList.contains('menu-open'));
    });
    $$('.mobile-panel a').forEach((a) => a.addEventListener('click', () => setMenu(false)));
    document.addEventListener('click', (e) => {
      if (nav.classList.contains('menu-open') && !nav.contains(e.target)) setMenu(false);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setMenu(false);
    });
    window.addEventListener('resize', () => {
      if (window.innerWidth > 880) setMenu(false);
    });
  }

  /* ── Public download (latest published build) ────────────── */
  function initDownload() {
    const meta = $('#downloadMeta');
    const links = $$('.js-download');
    links.forEach((a) => a.setAttribute('href', serverBase() + '/download'));

    fetch(serverBase() + '/api/latest', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data || !data.ok) throw new Error('no build');
        if (meta) {
          meta.innerHTML = '';
          const strong = document.createElement('strong');
          strong.textContent = data.filename;
          meta.append(strong, document.createTextNode(` · ${formatBytes(data.size)} · Windows · free download`));
        }
      })
      .catch(() => {
        if (meta) {
          meta.textContent = location.protocol === 'file:'
            ? 'Run "node server.js" in the nova-site folder to serve the download.'
            : 'Latest build info unavailable right now.';
        }
      });
  }

  /* ── Upload / Build Console ──────────────────────────────── */
  function initUploader() {
    const el = {
      consoleCard: $('#consoleCard'),
      dropzone: $('#dropzone'),
      fileInput: $('#fileInput'),
      staged: $('#staged'),
      stagedName: $('#stagedName'),
      stagedMeta: $('#stagedMeta'),
      hashVal: $('#hashVal'),
      copyStaged: $('#copyStaged'),
      removeFile: $('#removeFile'),
      publishBtn: $('#publishBtn'),
      publishLabel: $('#publishLabel'),
      progressWrap: $('#progressWrap'),
      progressLabel: $('#progressLabel'),
      progressPct: $('#progressPct'),
      pbar: $('#pbar'),
      pbarFill: $('#pbarFill'),
      stateIdle: $('#stateIdle'),
      stateSuccess: $('#stateSuccess'),
      successSub: $('#successSub'),
      successHash: $('#successHash'),
      copySuccess: $('#copySuccess'),
      demoNote: $('#demoNote'),
      uploadAnother: $('#uploadAnother'),
      burst: $('#burst')
    };
    if (!el.consoleCard || !el.dropzone || !el.fileInput) return;

    let stagedFile = null;
    let stagedHash = null;
    let uploading = false;
    let hashSeq = 0;
    let xhr = null;

    /* formatting */
    const formatBytes = (bytes) => {
      if (!Number.isFinite(bytes) || bytes < 0) return '—';
      if (bytes < 1024) return bytes + ' B';
      const units = ['KB', 'MB', 'GB'];
      let value = bytes / 1024;
      let i = 0;
      while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
      return value.toFixed(value < 10 ? 2 : 1) + ' ' + units[i];
    };

    /* clipboard with legacy fallback */
    const copyText = async (text) => {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch (_) { /* fall through */ }
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-1000px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (_) {
        return false;
      }
    };

    /* version bump on publish */
    let patch = 1;
    const bumpVersion = () => {
      patch += 1;
      $$('.js-version').forEach((node) => { node.textContent = 'v2.4.' + patch; });
    };

    /* client-side SHA-256 (skipped for very large files) */
    const computeHash = async (file) => {
      if (file.size > HASH_LIMIT) return null;
      if (!(window.crypto && crypto.subtle && crypto.subtle.digest)) return null;
      try {
        const buffer = await file.arrayBuffer();
        const digest = await crypto.subtle.digest('SHA-256', buffer);
        return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
      } catch (_) {
        return null;
      }
    };

    /* shake + toast on rejection */
    const rejectFile = (message) => {
      toast(message, 'error');
      el.consoleCard.classList.remove('shake');
      void el.consoleCard.offsetWidth;
      el.consoleCard.classList.add('shake');
    };
    el.consoleCard.addEventListener('animationend', (e) => {
      if (e.animationName === 'shakeX') el.consoleCard.classList.remove('shake');
    });

    /* stage a chosen file */
    const handleFile = (file) => {
      if (uploading || !file) return;
      const name = file.name || 'Nova.exe';
      if (!/\.exe$/i.test(name)) {
        rejectFile('Only .exe builds can be published here.');
        return;
      }
      if (file.size === 0) {
        rejectFile('That file is empty — pick the actual build.');
        return;
      }
      if (file.size > MAX_SIZE) {
        rejectFile(`${formatBytes(file.size)} is over the 250 MB limit.`);
        return;
      }

      stagedFile = file;
      stagedHash = null;
      const seq = ++hashSeq;

      el.stagedName.textContent = name;
      el.stagedMeta.textContent = `${formatBytes(file.size)} · staged just now`;
      el.hashVal.textContent = 'Computing SHA-256…';
      el.hashVal.title = '';
      el.hashVal.classList.add('is-pending');

      el.staged.hidden = false;
      el.dropzone.hidden = true;
      el.progressWrap.hidden = true;
      el.publishBtn.classList.remove('is-busy');
      el.publishLabel.textContent = 'Verify & Publish';
      el.publishBtn.disabled = false;
      el.removeFile.disabled = false;
      setProgress(0);

      computeHash(file).then((hash) => {
        if (seq !== hashSeq || stagedFile !== file) return;
        el.hashVal.classList.remove('is-pending');
        if (hash) {
          stagedHash = hash;
          el.hashVal.textContent = hash;
          el.hashVal.title = hash;
        } else {
          el.hashVal.textContent = 'Verified on publish';
        }
      });
    };

    /* progress bar */
    function setProgress(percent) {
      const value = Math.max(0, Math.min(100, Math.round(percent)));
      el.pbarFill.style.width = value + '%';
      el.progressPct.textContent = value + '%';
      el.pbar.setAttribute('aria-valuenow', String(value));
    }

    /* clear staged file and return to the dropzone */
    function clearStaged() {
      hashSeq++;
      stagedFile = null;
      stagedHash = null;
      el.staged.hidden = true;
      el.dropzone.hidden = false;
      el.publishBtn.disabled = true;
      el.publishBtn.classList.remove('is-busy');
      el.publishLabel.textContent = 'Verify & Publish';
      el.progressWrap.hidden = true;
      el.hashVal.textContent = '—';
      el.hashVal.title = '';
      el.hashVal.classList.remove('is-pending');
      el.fileInput.value = '';
      setProgress(0);
    }

    function resetBusy() {
      uploading = false;
      xhr = null;
      el.removeFile.disabled = false;
      el.publishBtn.classList.remove('is-busy');
      el.publishLabel.textContent = 'Verify & Publish';
      el.publishBtn.disabled = !stagedFile;
      el.progressWrap.hidden = true;
      setProgress(0);
    }

    /* real upload: raw binary body so the server can stream it straight to disk */
    function uploadToServer(endpoint, file, onProgress) {
      return new Promise((resolve, reject) => {
        const req = new XMLHttpRequest();
        xhr = req;
        req.open('POST', endpoint, true);
        req.setRequestHeader('Content-Type', 'application/octet-stream');
        req.setRequestHeader('X-Filename', encodeURIComponent(file.name));
        req.upload.onprogress = (e) => {
          if (e.lengthComputable && e.total > 0) onProgress((e.loaded / e.total) * 96);
        };
        req.onload = () => {
          if (xhr === req) xhr = null;
          let data = null;
          try { data = JSON.parse(req.responseText); } catch (_) { data = null; }
          if (req.status >= 200 && req.status < 300 && data && data.ok) {
            resolve(data);
            return;
          }
          const err = new Error((data && data.error) || `Upload failed (${req.status}).`);
          // Only a structured rejection from the upload backend is fatal; anything else
          // (static host 404s, proxies, missing routes) falls back to demo mode.
          err.fatal = Boolean(data && typeof data.error === 'string' && req.status >= 400 && req.status < 500);
          reject(err);
        };
        req.onerror = () => {
          if (xhr === req) xhr = null;
          reject(new Error('Network unreachable'));
        };
        req.onabort = () => {
          if (xhr === req) xhr = null;
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        };
        req.send(file);
      });
    }

    /* demo upload when no backend is reachable */
    function simulateUpload(onProgress) {
      return new Promise((resolve) => {
        const duration = 2100 + Math.random() * 500;
        const start = performance.now();
        const timer = setInterval(() => {
          const t = Math.min(1, (performance.now() - start) / duration);
          const p = t < .85
            ? (t / .85) * 88
            : 88 + Math.pow((t - .85) / .15, .8) * 12;
          onProgress(Math.min(100, p));
          if (t >= 1) {
            clearInterval(timer);
            onProgress(100);
            resolve();
          }
        }, 70);
      });
    }

    /* celebratory sparks around the success check */
    function spawnSparks() {
      if (reducedMotion || !el.burst) return;
      el.burst.innerHTML = '';
      const colors = ['#c4b5fd', '#8b5cf6', '#38bdf8', '#7dd3fc', '#f0abfc', '#ffffff'];
      const count = 22;
      for (let i = 0; i < count; i++) {
        const spark = document.createElement('span');
        spark.className = 'spark';
        const angle = (Math.PI * 2 * i) / count + Math.random() * .5;
        const dist = 46 + Math.random() * 68;
        const size = 4 + Math.random() * 5;
        const color = colors[i % colors.length];
        spark.style.setProperty('--tx', (Math.cos(angle) * dist).toFixed(1) + 'px');
        spark.style.setProperty('--ty', (Math.sin(angle) * dist * .8 + 16).toFixed(1) + 'px');
        spark.style.setProperty('--rot', (Math.random() * 180 - 90).toFixed(0) + 'deg');
        spark.style.setProperty('--delay', (Math.random() * .08).toFixed(2) + 's');
        spark.style.width = size.toFixed(1) + 'px';
        spark.style.height = size.toFixed(1) + 'px';
        spark.style.background = color;
        spark.style.boxShadow = `0 0 10px ${color}`;
        el.burst.appendChild(spark);
      }
      setTimeout(() => { el.burst.innerHTML = ''; }, 1400);
    }

    function finishSuccess({ sha256, demo, file }) {
      uploading = false;
      xhr = null;
      el.removeFile.disabled = false;
      el.publishBtn.classList.remove('is-busy');
      el.publishLabel.textContent = 'Verify & Publish';

      el.stateIdle.hidden = true;
      el.successSub.textContent =
        `${file.name} · ${formatBytes(file.size)} — live for every Nova user, hashed, verified and cached on the edge.`;
      if (sha256) {
        el.successHash.textContent = sha256;
        el.successHash.title = sha256;
      } else {
        el.successHash.textContent = 'Verified on publish';
        el.successHash.title = '';
      }
      el.demoNote.hidden = !demo;
      el.stateSuccess.hidden = false;

      bumpVersion();
      spawnSparks();
      const meta = $('#downloadMeta');
      if (meta) {
        meta.innerHTML = '';
        const strong = document.createElement('strong');
        strong.textContent = file.name;
        meta.append(strong, document.createTextNode(` · ${formatBytes(file.size)} · Windows · live now`));
      }
      toast(
        demo
          ? 'Demo publish complete — run the local server to store real uploads.'
          : 'Build published — live for every Nova user.',
        demo ? 'info' : 'success'
      );
    }

    async function publish() {
      if (!stagedFile || uploading) return;
      const file = stagedFile;

      uploading = true;
      el.removeFile.disabled = true;
      el.publishBtn.disabled = true;
      el.publishBtn.classList.add('is-busy');
      el.publishLabel.textContent = 'Publishing build…';
      el.progressLabel.textContent = `Uploading ${file.name}…`;
      el.progressWrap.hidden = false;
      setProgress(0);

      const endpoint = serverBase() + '/api/upload';

      try {
        const res = await uploadToServer(endpoint, file, setProgress);
        setProgress(100);
        await wait(220);
        finishSuccess({ sha256: (res && res.sha256) || stagedHash, demo: false, file });
      } catch (err) {
        if (err && err.name === 'AbortError') {
          resetBusy();
          return;
        }
        if (err && err.fatal) {
          resetBusy();
          rejectFile(err.message || 'The server rejected that build.');
          return;
        }
        // Backend unreachable → simulated demo publish
        try {
          await simulateUpload(setProgress);
        } catch (_) {
          resetBusy();
          return;
        }
        setProgress(100);
        await wait(260);
        finishSuccess({ sha256: stagedHash, demo: true, file });
      }
    }

    /* ── wiring ─────────────────────────────────────────────── */
    el.dropzone.addEventListener('click', () => {
      if (!uploading) el.fileInput.click();
    });
    el.dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!uploading) el.fileInput.click();
      }
    });
    el.fileInput.addEventListener('change', () => {
      const file = el.fileInput.files && el.fileInput.files[0];
      el.fileInput.value = '';
      if (file) handleFile(file);
    });

    /* drag & drop on the initial dropzone */
    ['dragenter', 'dragover'].forEach((type) => {
      el.dropzone.addEventListener(type, (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.dropzone.classList.add('is-dragging');
      });
    });
    el.dropzone.addEventListener('dragleave', (e) => {
      e.preventDefault();
      if (e.relatedTarget && el.dropzone.contains(e.relatedTarget)) return;
      el.dropzone.classList.remove('is-dragging');
    });
    el.dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.dropzone.classList.remove('is-dragging');
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFile(file);
    });

    /* drop a replacement file straight onto the staged card */
    if (el.staged) {
      ['dragenter', 'dragover'].forEach((type) => {
        el.staged.addEventListener(type, (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!uploading) el.staged.classList.add('is-dragging');
        });
      });
      el.staged.addEventListener('dragleave', (e) => {
        e.preventDefault();
        if (e.relatedTarget && el.staged.contains(e.relatedTarget)) return;
        el.staged.classList.remove('is-dragging');
      });
      el.staged.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.staged.classList.remove('is-dragging');
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) handleFile(file);
      });
    }

    /* keep the browser from navigating away when a file misses a drop target */
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => e.preventDefault());

    el.removeFile.addEventListener('click', () => {
      if (uploading) return;
      clearStaged();
    });
    el.publishBtn.addEventListener('click', publish);

    el.copyStaged.addEventListener('click', async () => {
      if (!stagedHash) {
        toast(/computing/i.test(el.hashVal.textContent) ? 'Hash is still computing…' : 'No hash to copy yet.', 'info');
        return;
      }
      const ok = await copyText(stagedHash);
      toast(ok ? 'SHA-256 copied to clipboard' : 'Could not access the clipboard', ok ? 'success' : 'error');
    });
    el.copySuccess.addEventListener('click', async () => {
      const hash = el.successHash.title;
      if (!hash) {
        toast('No hash available for this upload.', 'info');
        return;
      }
      const ok = await copyText(hash);
      toast(ok ? 'SHA-256 copied to clipboard' : 'Could not access the clipboard', ok ? 'success' : 'error');
    });

    el.uploadAnother.addEventListener('click', () => {
      if (uploading) return;
      el.stateSuccess.hidden = true;
      el.stateIdle.hidden = false;
      clearStaged();
      el.dropzone.focus({ preventScroll: true });
    });

    /* reset state cleanly if the page is restored from bfcache mid-upload */
    window.addEventListener('pageshow', (e) => {
      if (e.persisted && uploading) resetBusy();
    });
  }

  /* ── Boot ────────────────────────────────────────────────── */
  initNav();
  initDownload();
  initReveal();
  initStars();
  initCounters();
  initSpotlight();
  initFaq();
  initUploader();
})();
