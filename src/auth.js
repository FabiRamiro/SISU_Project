import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { sql } from './db.js';
import { forbidden } from './layout.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_MS = 60 * 60 * 1000;
const VERIFY_MS = 24 * 60 * 60 * 1000;
const sha256 = (t) => crypto.createHash('sha256').update(t).digest('hex');
const token = () => crypto.randomBytes(32).toString('base64url');
const later = (ms) => new Date(Date.now() + ms);

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifyPassword(pw, stored) {
  const [alg, salt, key] = String(stored).split('$');
  if (alg !== 'scrypt' || !salt || !key) return false;
  const want = Buffer.from(key, 'base64url');
  const got = await scrypt(pw, Buffer.from(salt, 'base64url'), want.length);
  return crypto.timingSafeEqual(got, want);
}

// Hashed once so a login for an unknown email costs the same time as a real one.
let dummyHash;
export async function checkLogin(email, pw) {
  const [user] = await sql`SELECT * FROM users WHERE email = ${email.toLowerCase()}`;
  dummyHash ??= await hashPassword('dummy-password');
  const ok = await verifyPassword(pw, user ? user.password_hash : dummyHash);
  return ok && user ? user : null;
}

const cookieName = (secure) => (secure ? '__Host-sid' : 'sid');

export async function startSession(req, res, userId) {
  const { secure } = req.app.locals;
  const t = token();
  await sql`DELETE FROM sessions WHERE expires_at < now()`; // housekeeping; serverless has no background jobs
  await sql`INSERT INTO sessions (token_hash, user_id, csrf, expires_at)
    VALUES (${sha256(t)}, ${userId}, ${token()}, ${later(SESSION_MS)})`;
  res.cookie(cookieName(secure), t, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: SESSION_MS });
}

export async function endSession(req, res) {
  const { secure } = req.app.locals;
  if (req.sessionToken) await sql`DELETE FROM sessions WHERE token_hash = ${sha256(req.sessionToken)}`;
  res.clearCookie(cookieName(secure), { httpOnly: true, secure, sameSite: 'lax', path: '/' });
}

const readCookie = (header, name) => {
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return undefined; }
    }
  }
};

export async function loadSession(req, res, next) {
  const t = readCookie(req.headers.cookie, cookieName(req.app.locals.secure));
  if (t) {
    const [row] = await sql`SELECT s.csrf, u.id, u.name, u.email, u.role, u.credential, u.email_verified_at IS NOT NULL AS verified,
      u.approved_at IS NOT NULL AS approved, u.specialty
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ${sha256(t)} AND s.expires_at > now()`;
    if (row) {
      req.sessionToken = t;
      req.csrf = row.csrf;
      // 'pending': a specialist still waiting for approval. ADMIN_EMAIL makes that (confirmed) account the admin.
      const role = row.role === 'specialist' && !row.approved ? 'pending'
        : row.verified && row.email === req.app.locals.adminEmail ? 'admin' : row.role;
      req.user = { id: row.id, name: row.name, email: row.email, role, credential: row.credential, specialty: row.specialty, verified: row.verified };
    }
  }
  next();
}

// Blocks cross-site form posts (Origin check) and requires the per-session token on logged-in POSTs.
export function csrfGuard(req, res, next) {
  if (req.method !== 'POST') return next();
  const origin = req.get('origin');
  if ((origin && origin !== req.app.locals.origin) || req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).send('Solicitud bloqueada.');
  }
  if (req.user) {
    const sent = Buffer.from(String(req.body?._csrf ?? ''));
    const want = Buffer.from(req.csrf);
    if (sent.length !== want.length || !crypto.timingSafeEqual(sent, want)) {
      return res.status(403).send('La sesión expiró o el formulario no es válido. Vuelve a cargar la página.');
    }
  }
  next();
}

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return res.redirect(303, '/entrar?next=' + encodeURIComponent(req.originalUrl));
  if (!req.user.verified) return res.redirect(303, '/verificar');
  if (req.user.role === 'pending') return res.redirect(303, '/especialista/revision');
  if (roles.length && !roles.includes(req.user.role)) return forbidden(req, res);
  next();
};

export const PARENT = ['parent', 'admin'];
export const AUTHOR = ['specialist', 'admin'];

// ---------- Emailed links (password reset, email verification) ----------
export const RESET_TOKEN = /^[A-Za-z0-9_-]{43}$/;

// One live token per user and table, stored only as a hash.
async function issueToken(table, userId, ms) {
  const t = token();
  await sql`DELETE FROM ${sql(table)} WHERE user_id = ${userId} OR expires_at < now()`;
  await sql`INSERT INTO ${sql(table)} (token_hash, user_id, expires_at) VALUES (${sha256(t)}, ${userId}, ${later(ms)})`;
  return t;
}

export const createResetToken = (userId) => issueToken('password_resets', userId, RESET_MS);

export async function findResetUser(t) {
  if (!RESET_TOKEN.test(t)) return null;
  const [row] = await sql`SELECT user_id FROM password_resets WHERE token_hash = ${sha256(t)} AND expires_at > now()`;
  return row?.user_id ?? null;
}

export const createVerifyToken = (userId) => issueToken('email_verifications', userId, VERIFY_MS);

// Burns the link and marks the email verified. Returns the user id, or null if the link is bad or expired.
export async function verifyEmail(t) {
  if (!RESET_TOKEN.test(t)) return null;
  const [row] = await sql`DELETE FROM email_verifications WHERE token_hash = ${sha256(t)} AND expires_at > now() RETURNING user_id`;
  if (!row) return null;
  await sql`UPDATE users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = ${row.user_id}`;
  return row.user_id;
}

// Sets the new password, burns every reset token and signs out every device, all or nothing.
export async function resetPassword(userId, pw) {
  const hash = await hashPassword(pw);
  await sql.begin(async (tx) => {
    // The reset link reached their inbox, which also proves they own the email.
    await tx`UPDATE users SET password_hash = ${hash}, email_verified_at = coalesce(email_verified_at, now()) WHERE id = ${userId}`;
    await tx`DELETE FROM password_resets WHERE user_id = ${userId}`;
    await tx`DELETE FROM sessions WHERE user_id = ${userId}`;
  });
}
