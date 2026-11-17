// Publishes the starter articles (db/articulos-iniciales.js) in the Specialists forum under the "Equipo SISU" account.
// Safe to run more than once: articles that already exist are skipped.
//   npm run seed:articulos            (against the DATABASE_URL in .env)
//   npm run local -- articulos        (local database, with the app stopped)
import crypto from 'node:crypto';
import { sql } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { ARTICULOS } from '../db/articulos-iniciales.js';

const EMAIL = 'equipo@sisu.invalid'; // .invalid never receives mail; nobody signs in to this account

// Random password nobody knows: the account only signs the articles.
await sql`INSERT INTO users (email, name, password_hash, role, specialty, email_verified_at, approved_at)
  VALUES (${EMAIL}, 'Equipo SISU', ${await hashPassword(crypto.randomBytes(32).toString('base64url'))}, 'specialist',
    'Resúmenes de guías para familias', now(), now())
  ON CONFLICT (email) DO NOTHING`;
const [{ id }] = await sql`SELECT id FROM users WHERE email = ${EMAIL}`;

// Newest first in the forum, so insert in reverse: the first article ends up on top.
let added = 0;
for (const { title, body } of [...ARTICULOS].reverse()) {
  const [row] = await sql`INSERT INTO articles (author_id, title, body)
    SELECT ${id}, ${title}, ${body} WHERE NOT EXISTS (SELECT 1 FROM articles WHERE author_id = ${id} AND title = ${title})
    RETURNING id`;
  if (row) added++;
}
await sql.end();
console.log(`Artículos publicados: ${added} nuevos, ${ARTICULOS.length - added} ya existían.`);
