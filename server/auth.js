import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { db, now } from './db.js';

const COOKIE = 'fh_session';
const SESSION_DAYS = 7;
export const MIN_PASSWORD = 10;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

// Used to keep login timing the same whether or not the username exists.
const DUMMY_HASH = hashPassword(randomBytes(16).toString('hex'));
export const verifyDummy = (password) => verifyPassword(password, DUMMY_HASH);

const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export function createSession(req, res, userId) {
  const token = randomBytes(32).toString('base64url');
  const expires = Date.now() + SESSION_DAYS * 86400_000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), userId, expires);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    // Secure only over HTTPS, so login still works on a game panel reached by http://ip:port.
    secure: req.secure,
    maxAge: SESSION_DAYS * 86400_000,
    path: '/',
  });
}

function readToken(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function destroySession(req, res) {
  const token = readToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.clearCookie(COOKIE, { path: '/' });
}

export function destroyOtherSessions(req, userId) {
  const token = readToken(req);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, token ? sha256(token) : '');
}

export function loadUser(req, _res, next) {
  req.user = null;
  const token = readToken(req);
  if (token) {
    const row = db
      .prepare(
        `SELECT u.id, u.username, u.must_change_password FROM sessions s
         JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?`
      )
      .get(sha256(token), Date.now());
    if (row) req.user = { id: row.id, username: row.username, mustChangePassword: !!row.must_change_password };
  }
  next();
}

export function requireLogin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in.' });
  if (req.user.mustChangePassword) {
    return res.status(403).json({ error: 'Change your password first.', code: 'password_change_required' });
  }
  next();
}

export function cleanExpiredSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
}

// Creates the first admin when there are none.
export function ensureFirstAdmin() {
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return;
  const username = process.env.ADMIN_USERNAME || 'admin';
  const fromEnv = process.env.ADMIN_PASSWORD;
  const password = fromEnv && fromEnv.length >= MIN_PASSWORD ? fromEnv : randomBytes(12).toString('base64url');
  db.prepare(
    'INSERT INTO users (username, password_hash, must_change_password, created_at) VALUES (?, ?, 1, ?)'
  ).run(username, hashPassword(password), now());
  console.log('\n=== First admin account created ===');
  console.log(`Username: ${username}`);
  if (fromEnv === password) console.log('Password: (from ADMIN_PASSWORD)');
  else console.log(`Password: ${password}`);
  console.log('You will be asked to change it when you first log in at /admin.\n');
}
