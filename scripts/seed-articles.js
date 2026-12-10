// Publishes the starter articles (db/articulos-iniciales.js) in the Specialists forum under the "Equipo SISU" account,
// attaching each article's PDF from db/pdfs/ when it is there.
// Safe to run more than once: existing articles and attachments are skipped.
//   npm run seed:articulos            (against the DATABASE_URL in .env)
//   npm run local -- articulos        (local database, with the app stopped)
import crypto from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { sql } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { saveFiles, MAX_TOTAL } from '../src/files.js';
import { ARTICULOS } from '../db/articulos-iniciales.js';

const EMAIL = 'equipo@sisu.invalid'; // .invalid never receives mail; nobody signs in to this account
const PDF_DIR = new URL('../db/pdfs/', import.meta.url);

// Random password nobody knows: the account only signs the articles.
await sql`INSERT INTO users (email, name, password_hash, role, specialty, email_verified_at, approved_at)
  VALUES (${EMAIL}, 'Equipo SISU', ${await hashPassword(crypto.randomBytes(32).toString('base64url'))}, 'specialist',
    'Resúmenes de guías para familias', now(), now())
  ON CONFLICT (email) DO NOTHING`;
const [{ id: authorId }] = await sql`SELECT id FROM users WHERE email = ${EMAIL}`;

// Reads a PDF from db/pdfs/, or explains why it can't be attached.
function loadPdf(name) {
  const file = new URL(name, PDF_DIR);
  if (!existsSync(file)) return { skip: `no está en db/pdfs/` };
  const data = readFileSync(file);
  if (!data.subarray(0, 5).equals(Buffer.from('%PDF-'))) return { skip: 'no es un PDF válido' };
  // Vercel can't send responses over ~4.5 MB, so a bigger file would never open from the site.
  if (data.length > MAX_TOTAL) return { skip: `pesa ${(data.length / 1048576).toFixed(1)} MB (máximo 4 MB); compártelo como enlace` };
  return { data };
}

let added = 0;
let attached = 0;
const skipped = new Set();
// Newest first in the forum, so go in reverse: the first article ends up on top.
for (const { title, body, pdf } of [...ARTICULOS].reverse()) {
  const [inserted] = await sql`INSERT INTO articles (author_id, title, body)
    SELECT ${authorId}, ${title}, ${body} WHERE NOT EXISTS (SELECT 1 FROM articles WHERE author_id = ${authorId} AND title = ${title})
    RETURNING id`;
  if (inserted) added++;
  if (!pdf) continue;
  const [{ id }] = await sql`SELECT id FROM articles WHERE author_id = ${authorId} AND title = ${title}`;
  for (const name of [pdf].flat()) { // one file name or a list
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM files WHERE article_id = ${id} AND name = ${name}`;
    if (n) continue;
    const file = loadPdf(name);
    if (file.skip) { skipped.add(`${name}: ${file.skip}`); continue; }
    // Uploading MBs over a slow connection outlasts Supabase's statement timeout; lift it for this one insert only.
    await sql.begin(async (tx) => {
      await tx`SET LOCAL statement_timeout = 0`;
      await saveFiles(tx, [{ name, mime: 'application/pdf', data: file.data }], authorId, { article_id: id });
    });
    console.log(`PDF adjuntado: ${name} → ${title}`);
    attached++;
  }
}
await sql.end();
console.log(`Artículos: ${added} nuevos, ${ARTICULOS.length - added} ya existían. PDFs adjuntados: ${attached}.`);
for (const s of skipped) console.log(`PDF no adjuntado — ${s}`);
