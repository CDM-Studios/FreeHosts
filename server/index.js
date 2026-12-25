import express from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, now, transaction } from './db.js';
import { FEATURE_KEYS, cleanMarks, marksToFeatures } from '../src/data/features.js';
import {
  MIN_PASSWORD,
  cleanExpiredSessions,
  createSession,
  destroyOtherSessions,
  destroySession,
  ensureFirstAdmin,
  hashPassword,
  loadUser,
  requireAdmin,
  requireLogin,
  verifyDummy,
  verifyPassword,
} from './auth.js';

// Game panels (e.g. Pterodactyl) give the port as SERVER_PORT.
const PORT = Number(process.env.PORT || process.env.SERVER_PORT) || 3001;
const MAX_PENDING_REQUESTS = 500;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

ensureFirstAdmin();
cleanExpiredSessions();
setInterval(cleanExpiredSessions, 3600_000).unref();

const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY);
app.disable('x-powered-by');

app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
});

const api = express.Router();
api.use(express.json({ limit: '20kb' }));
api.use(loadUser);

// Admin writes must be JSON, which a cross-site form can't send without CORS.
api.use((req, res, next) => {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!['GET', 'HEAD'].includes(req.method) && type !== 'application/json') {
    return res.status(415).json({ error: 'Expected JSON.' });
  }
  next();
});

// ---------- helpers ----------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function rateLimit({ windowMs, max, message }) {
  const hits = new Map();
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, times] of hits) {
      const kept = times.filter((t) => t > cutoff);
      kept.length ? hits.set(key, kept) : hits.delete(key);
    }
  }, windowMs).unref();
  return (req, res, next) => {
    const t = Date.now();
    const times = (hits.get(req.ip) || []).filter((x) => t - x < windowMs);
    if (times.length >= max) return res.status(429).json({ error: message });
    times.push(t);
    hits.set(req.ip, times);
    next();
  };
}

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function requiredText(v, max, field) {
  const s = text(v, max);
  if (!s) throw new HttpError(400, `${field} is required.`);
  return s;
}

function url(v, field, { required = true } = {}) {
  const s = text(v, 500);
  if (!s) {
    if (required) throw new HttpError(400, `${field} is required.`);
    return '';
  }
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    throw new HttpError(400, `${field} must be a full link starting with https://`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new HttpError(400, `${field} must start with http:// or https://`);
  }
  return parsed.toString();
}

const features = (v) => (Array.isArray(v) ? FEATURE_KEYS.filter((k) => v.includes(k)) : []);

// Markers win: when a body has them, the yes/no features list is worked out from them.
function featuresAndMarks(body) {
  const marks = cleanMarks(body.marks);
  const list = Object.keys(marks).length ? marksToFeatures(marks) : features(body.features);
  return { features: JSON.stringify(list), marks: JSON.stringify(marks) };
}

const parseMarks = (v) => {
  try {
    return cleanMarks(JSON.parse(v || '{}'));
  } catch {
    return {};
  }
};

const hostnameOf = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
};

const id = (v) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Invalid id.');
  return n;
};

function toHost(r) {
  const list = JSON.parse(r.features);
  return {
    id: r.id,
    name: r.name,
    url: r.url,
    features: list,
    marks: parseMarks(r.marks),
    ...Object.fromEntries(FEATURE_KEYS.map((k) => [k, list.includes(k)])),
    freeRam: r.free_ram,
    freeStorage: r.free_storage,
    freeCpu: r.free_cpu,
    note: r.note,
    warning: r.warning,
    archive: r.archive_url,
    featured: !!r.featured,
    added: r.added_at,
    updatedAt: r.updated_at,
  };
}

function toRequest(r) {
  return {
    id: r.id,
    name: r.name,
    url: r.url,
    features: JSON.parse(r.features),
    marks: parseMarks(r.marks),
    freeRam: r.free_ram,
    freeStorage: r.free_storage,
    freeCpu: r.free_cpu,
    notes: r.notes,
    contact: r.contact,
    isOwner: !!r.is_owner,
    status: r.status,
    hostId: r.host_id,
    reviewNote: r.review_note,
    reviewedBy: r.reviewer || null,
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
    targetHostId: r.target_host_id ?? null,
  };
}

function hostInput(body) {
  return {
    name: requiredText(body.name, 80, 'Name'),
    url: url(body.url, 'Website'),
    ...featuresAndMarks(body),
    free_ram: text(body.freeRam, 40),
    free_storage: text(body.freeStorage, 40),
    free_cpu: text(body.freeCpu, 40),
    note: text(body.note, 500),
    warning: text(body.warning, 300),
    archive_url: url(body.archive, 'Archive link', { required: false }),
    featured: body.featured ? 1 : 0,
  };
}

const getHost = (hostId) => db.prepare('SELECT * FROM hosts WHERE id = ?').get(hostId);

function insertHost(data) {
  const ts = now();
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO hosts (name, url, features, marks, free_ram, free_storage, free_cpu, note, warning, archive_url, featured, added_at, created_at, updated_at)
       VALUES ($name, $url, $features, $marks, $free_ram, $free_storage, $free_cpu, $note, $warning, $archive_url, $featured, $ts, $ts, $ts)`
    )
    .run({ ...data, ts });
  return Number(lastInsertRowid);
}

function updateHost(hostId, data) {
  const { changes } = db
    .prepare(
      `UPDATE hosts SET name = $name, url = $url, features = $features, marks = $marks, free_ram = $free_ram, free_storage = $free_storage, free_cpu = $free_cpu, note = $note,
       warning = $warning, archive_url = $archive_url, featured = $featured, updated_at = $ts WHERE id = $id`
    )
    .run({ ...data, ts: now(), id: hostId });
  if (!changes) throw new HttpError(404, 'Host not found.');
}

function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) {
    throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters.`);
  }
  if (pw.length > 200) throw new HttpError(400, 'Password is too long.');
  return pw;
}

function validateUsername(v) {
  const s = text(v, 40);
  if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(s)) {
    throw new HttpError(400, 'Username must be 3–40 characters: letters, numbers, dot, dash or underscore.');
  }
  return s;
}

// ---------- public ----------

api.get('/hosts', (_req, res) => {
  const rows = db.prepare('SELECT * FROM hosts ORDER BY name COLLATE NOCASE').all();
  const lastUpdated = db.prepare('SELECT MAX(updated_at) AS t FROM hosts').get().t;
  res.json({ hosts: rows.map(toHost), lastUpdated });
});

api.post(
  '/requests',
  rateLimit({ windowMs: 3600_000, max: 5, message: 'Too many requests from you. Please try again later.' }),
  (req, res) => {
    const b = req.body || {};
    // Honeypot: bots fill every field. Pretend it worked.
    if (text(b.company, 100)) return res.status(201).json({ ok: true });

    const pending = db.prepare("SELECT COUNT(*) AS n FROM requests WHERE status = 'pending'").get().n;
    if (pending >= MAX_PENDING_REQUESTS) {
      throw new HttpError(503, 'The request queue is full right now. Please try again later.');
    }

    // Edit requests name the listed host they want changed, and must say what's wrong.
    let targetHostId = null;
    if (b.targetHostId != null && b.targetHostId !== '') {
      targetHostId = id(b.targetHostId);
      if (!getHost(targetHostId)) throw new HttpError(400, 'That host is no longer listed.');
      if (!text(b.notes, 1000)) throw new HttpError(400, 'Please say what\u2019s wrong.');
    }

    db.prepare(
      `INSERT INTO requests (name, url, features, marks, free_ram, free_storage, free_cpu, notes, contact, is_owner, created_at, target_host_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      requiredText(b.name, 80, 'Host name'),
      url(b.url, 'Website'),
      ...Object.values(featuresAndMarks(b)),
      text(b.freeRam, 40),
      text(b.freeStorage, 40),
      text(b.freeCpu, 40),
      text(b.notes, 1000),
      text(b.contact, 100),
      b.isOwner ? 1 : 0,
      now(),
      targetHostId
    );
    res.status(201).json({ ok: true });
  }
);

// ---------- auth ----------

const loginLimit = rateLimit({ windowMs: 15 * 60_000, max: 10, message: 'Too many login attempts. Try again in 15 minutes.' });

api.post('/auth/login', loginLimit, (req, res) => {
  const username = text(req.body?.username, 40);
  const password = typeof req.body?.password === 'string' ? req.body.password.slice(0, 200) : '';
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  let ok = false;
  if (user) ok = verifyPassword(password, user.password_hash);
  else verifyDummy(password);
  if (!ok) throw new HttpError(401, 'Wrong username or password.');
  createSession(req, res, user.id);
  res.json({ user: { id: user.id, username: user.username, mustChangePassword: !!user.must_change_password } });
});

api.post('/auth/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

api.get('/auth/me', (req, res) => res.json({ user: req.user, setupRequired: false }));

api.post('/auth/password', requireLogin, loginLimit, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(req.body?.current ?? ''), user.password_hash)) {
    throw new HttpError(400, 'Your current password is wrong.');
  }
  const next = validatePassword(req.body?.next);
  if (next === req.body?.current) throw new HttpError(400, 'Pick a different password from your current one.');
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(hashPassword(next), user.id);
  destroyOtherSessions(req, user.id);
  res.json({ ok: true });
});

// ---------- admin: requests ----------

const admin = express.Router();
admin.use(requireAdmin);

admin.get('/stats', (_req, res) => {
  res.json({
    pending: db.prepare("SELECT COUNT(*) AS n FROM requests WHERE status = 'pending'").get().n,
    hosts: db.prepare('SELECT COUNT(*) AS n FROM hosts').get().n,
    featured: db.prepare('SELECT COUNT(*) AS n FROM hosts WHERE featured = 1').get().n,
    admins: db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
  });
});

admin.get('/requests', (req, res) => {
  const status = ['pending', 'approved', 'denied'].includes(req.query.status) ? req.query.status : 'pending';
  const rows = db
    .prepare(
      `SELECT r.*, u.username AS reviewer FROM requests r LEFT JOIN users u ON u.id = r.reviewed_by
       WHERE r.status = ? ORDER BY r.created_at ${status === 'pending' ? 'ASC' : 'DESC'} LIMIT 200`
    )
    .all(status);
  // Edit requests point at their host; other requests may match a listed host by website.
  const hosts = db.prepare('SELECT * FROM hosts').all().map(toHost);
  const byId = new Map(hosts.map((h) => [h.id, h]));
  const byHostname = new Map(hosts.map((h) => [hostnameOf(h.url), h]));
  res.json({
    requests: rows.map((r) => ({
      ...toRequest(r),
      existingHost: (r.target_host_id && byId.get(r.target_host_id)) || byHostname.get(hostnameOf(r.url)) || null,
    })),
  });
});

function getPendingRequest(requestId) {
  const r = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
  if (!r) throw new HttpError(404, 'Request not found.');
  if (r.status !== 'pending') throw new HttpError(409, `This request was already ${r.status}.`);
  return r;
}

// Body: the host as the admin edited it, plus targetHostId to update an existing host instead of adding one.
admin.post('/requests/:id/approve', (req, res) => {
  const requestId = id(req.params.id);
  const data = hostInput(req.body || {});
  const hostId = transaction(() => {
    getPendingRequest(requestId);
    let hid;
    if (req.body?.targetHostId) {
      hid = id(req.body.targetHostId);
      updateHost(hid, data);
    } else {
      hid = insertHost(data);
    }
    db.prepare(
      `UPDATE requests SET status = 'approved', host_id = ?, review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?`
    ).run(hid, text(req.body?.reviewNote, 300), req.user.id, now(), requestId);
    return hid;
  });
  res.json({ host: toHost(getHost(hostId)) });
});

admin.post('/requests/:id/deny', (req, res) => {
  const requestId = id(req.params.id);
  getPendingRequest(requestId);
  db.prepare(
    `UPDATE requests SET status = 'denied', review_note = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?`
  ).run(text(req.body?.reason, 300), req.user.id, now(), requestId);
  res.json({ ok: true });
});

admin.delete('/requests/:id', (req, res) => {
  const { changes } = db.prepare('DELETE FROM requests WHERE id = ?').run(id(req.params.id));
  if (!changes) throw new HttpError(404, 'Request not found.');
  res.json({ ok: true });
});

// ---------- admin: hosts ----------

admin.post('/hosts', (req, res) => {
  const hostId = insertHost(hostInput(req.body || {}));
  res.status(201).json({ host: toHost(getHost(hostId)) });
});

admin.put('/hosts/:id', (req, res) => {
  const hostId = id(req.params.id);
  updateHost(hostId, hostInput(req.body || {}));
  res.json({ host: toHost(getHost(hostId)) });
});

admin.patch('/hosts/:id/featured', (req, res) => {
  const hostId = id(req.params.id);
  const { changes } = db
    .prepare('UPDATE hosts SET featured = ?, updated_at = ? WHERE id = ?')
    .run(req.body?.featured ? 1 : 0, now(), hostId);
  if (!changes) throw new HttpError(404, 'Host not found.');
  res.json({ host: toHost(getHost(hostId)) });
});

admin.delete('/hosts/:id', (req, res) => {
  const { changes } = db.prepare('DELETE FROM hosts WHERE id = ?').run(id(req.params.id));
  if (!changes) throw new HttpError(404, 'Host not found.');
  res.json({ ok: true });
});

// ---------- admin: users ----------

admin.get('/users', (req, res) => {
  const rows = db
    .prepare(
      `SELECT u.id, u.username, u.must_change_password, u.created_at, c.username AS created_by
       FROM users u LEFT JOIN users c ON c.id = u.created_by ORDER BY u.created_at`
    )
    .all();
  res.json({
    users: rows.map((u) => ({
      id: u.id,
      username: u.username,
      mustChangePassword: !!u.must_change_password,
      createdAt: u.created_at,
      createdBy: u.created_by,
      isYou: u.id === req.user.id,
    })),
  });
});

admin.post('/users', (req, res) => {
  const username = validateUsername(req.body?.username);
  const password = validatePassword(req.body?.password);
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) {
    throw new HttpError(409, 'That username is taken.');
  }
  db.prepare(
    'INSERT INTO users (username, password_hash, must_change_password, created_at, created_by) VALUES (?, ?, 1, ?, ?)'
  ).run(username, hashPassword(password), now(), req.user.id);
  res.status(201).json({ ok: true });
});

admin.post('/users/:id/reset-password', (req, res) => {
  const userId = id(req.params.id);
  if (userId === req.user.id) throw new HttpError(400, 'Use the Account tab to change your own password.');
  const password = validatePassword(req.body?.password);
  const { changes } = db
    .prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?')
    .run(hashPassword(password), userId);
  if (!changes) throw new HttpError(404, 'User not found.');
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  res.json({ ok: true });
});

admin.delete('/users/:id', (req, res) => {
  const userId = id(req.params.id);
  if (userId === req.user.id) throw new HttpError(400, 'You can\u2019t remove yourself.');
  transaction(() => {
    if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n <= 1) {
      throw new HttpError(400, 'There must be at least one admin.');
    }
    const { changes } = db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    if (!changes) throw new HttpError(404, 'User not found.');
  });
  res.json({ ok: true });
});

api.use('/admin', admin);
api.use((_req, res) => res.status(404).json({ error: 'Not found.' }));

// Express 5 passes thrown errors (sync or async) here.
api.use((err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That\u2019s too much text.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

app.use('/api', api);

// In production, serve the built site too.
if (existsSync(dist)) {
  app.use(express.static(dist, { index: false }));
  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    res.sendFile(path.join(dist, 'index.html'));
  });
}

app.listen(PORT, () => console.log(`FreeHosts server on http://localhost:${PORT}`));
