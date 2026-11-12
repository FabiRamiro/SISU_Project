// Uploaded images and PDFs, stored in Postgres (bytea) so there is no extra service to set up.
// shortcut: files live in the database (Supabase free plan: 500 MB); move them to Supabase Storage if that fills up.
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { sql } from './db.js';
import { html } from './html.js';
import { icons } from './icons.js';
import { notFound } from './layout.js';
import { PARENT } from './auth.js';

export const MAX_FILES = 4;
export const MAX_TOTAL = 4 * 1024 * 1024; // Vercel rejects request bodies over 4.5 MB
const PDF_MAGIC = Buffer.from('%PDF-');

const multerAny = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_TOTAL, files: MAX_FILES, fields: 100, fieldSize: 64 * 1024 },
}).any();

// Runs before the CSRF check so multipart forms carry their _csrf field like any other form.
export function parseUploads(req, res, next) {
  if (!req.is('multipart/form-data')) return next();
  if (Number(req.get('content-length')) > MAX_TOTAL + 64 * 1024) return next(Object.assign(new Error('Payload too large'), { status: 413 }));
  multerAny(req, res, (err) => next(err && Object.assign(err, { status: 413 })));
}

const safeName = (name, fallback) => {
  // Browsers send the name as latin1; keep letters, numbers and simple punctuation only.
  const n = Buffer.from(String(name ?? ''), 'latin1').toString('utf8').normalize('NFC')
    .replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 80);
  return n || fallback;
};

// Images are re-encoded: that drops hidden metadata (like the GPS location of a phone photo),
// applies the camera rotation, shrinks them, and turns anything that only pretends to be an image into an error.
async function prepare(file, { maxSide, pdf }) {
  if (pdf && file.buffer.subarray(0, 5).equals(PDF_MAGIC)) {
    const name = safeName(file.originalname, 'documento');
    return { mime: 'application/pdf', data: file.buffer, name: /\.pdf$/i.test(name) ? name : name + '.pdf' };
  }
  try {
    const img = sharp(file.buffer, { limitInputPixels: 50e6 }).rotate();
    const size = (side, quality) => img.clone()
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true }).webp({ quality }).toBuffer();
    const [data, thumb] = await Promise.all([size(maxSide, 80), size(640, 70)]);
    return { mime: 'image/webp', data, thumb, name: safeName(file.originalname, 'imagen').replace(/\.[^.]*$/, '') + '.webp' };
  } catch {
    return null;
  }
}

// Reads the uploads sent in `field`. Returns the files ready to save and any error messages.
export async function readUploads(req, field, { maxSide = 1600, pdf = true } = {}) {
  const sent = (req.files ?? []).filter((f) => f.fieldname === field && f.size > 0);
  const files = [];
  const errors = [];
  for (const f of sent) {
    const ok = await prepare(f, { maxSide, pdf });
    if (ok) files.push(ok);
    else errors.push(`No pudimos leer «${safeName(f.originalname, 'el archivo')}». Usa ${pdf ? 'una imagen JPG, PNG o WebP, o un PDF' : 'una imagen JPG, PNG o WebP'}.`);
  }
  return { files, errors };
}

// link: { post_id } | { article_id } | { child_id }
export async function saveFiles(tx, files, ownerId, link) {
  for (const f of files) {
    await tx`INSERT INTO files ${tx({
      public_id: crypto.randomBytes(16).toString('base64url'),
      owner_id: ownerId, ...link, name: f.name, mime: f.mime, size: f.data.length, data: f.data, thumb: f.thumb ?? null,
    })}`;
  }
}

export const filesFor = (col, id) => sql`SELECT public_id, name, mime, size FROM files WHERE ${sql(col)} = ${id} ORDER BY id`;

const fmtSize = (b) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

export const fileField = ({ id = 'adjuntos', name = 'adjuntos', label = 'Imágenes o PDF (opcional)', pdf = true, multiple = true } = {}) => html`
  <div class="field">
    <label for="${id}">${label}</label>
    <input id="${id}" name="${name}" type="file" ${multiple ? 'multiple' : ''} data-max-total="${MAX_TOTAL}" data-max-files="${multiple ? MAX_FILES : 1}"
      accept="image/jpeg,image/png,image/webp,image/gif${pdf ? ',application/pdf' : ''}" aria-describedby="${id}-h">
    <p class="hint" id="${id}-h">${multiple ? `Hasta ${MAX_FILES} archivos, 4 MB en total.` : 'Máximo 4 MB.'} A las fotos se les quita la ubicación y otros datos ocultos.</p>
  </div>`;

const split = (files) => [files.filter((f) => f.mime.startsWith('image/')), files.filter((f) => !f.mime.startsWith('image/'))];

// A box that public/pdf-viewer.js fills with the PDF's pages. pages: '1' (preview) or 'all'.
const pdfBox = (f, pages) => html`<div class="pdf-view pdf-${pages === 'all' ? 'full' : 'thumb'}" data-pdf="/archivos/${f.public_id}" data-pages="${pages}"
    role="img" aria-label="Vista previa de ${f.name}">
    <div class="pdf-pages"></div>
  </div>`;

// Full view, inside a post: images open full size, PDFs show every page plus a download row.
export function attachments(files) {
  const [images, docs] = split(files);
  if (!files.length) return '';
  return html`<div class="attachments">
    ${images.length ? html`<div class="gallery">${images.map((f, i) => html`<a href="/archivos/${f.public_id}" target="_blank" rel="noopener">
      <img src="/archivos/${f.public_id}${images.length > 1 ? '?mini=1' : ''}" alt="Imagen adjunta ${i + 1} de ${images.length}" loading="lazy" decoding="async"></a>`)}</div>` : ''}
    ${docs.map((f) => html`<figure class="pdf">
      ${pdfBox(f, 'all')}
      <figcaption><a class="file-row" href="/archivos/${f.public_id}" download>
        ${icons.doc}<span><strong>${f.name}</strong><span class="meta"><span class="pdf-status">PDF</span> · ${fmtSize(f.size)} · Descargar</span></span></a></figcaption>
    </figure>`)}
  </div>`;
}

// Preview inside a forum card (the whole card is already a link to the post, so no links in here).
export function attachmentsPreview(files) {
  const [images, docs] = split(files);
  if (!files.length) return '';
  return html`<div class="attachments">
    ${images.length ? html`<div class="gallery gallery-${Math.min(images.length, 4)}">${images.map((f, i) => html`
      <img src="/archivos/${f.public_id}?mini=1" alt="Imagen adjunta ${i + 1} de ${images.length}" loading="lazy" decoding="async">`)}</div>` : ''}
    ${docs.map((f) => html`<div class="pdf pdf-card">
      ${pdfBox(f, '1')}
      <p class="pdf-name">${icons.doc}<span><strong>${f.name}</strong><span class="meta"><span class="pdf-status">PDF</span> · ${fmtSize(f.size)}</span></span></p>
    </div>`)}
  </div>`;
}

// Files of many posts/articles at once, grouped by their id.
export async function filesByParent(col, ids) {
  const byId = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return byId;
  const rows = await sql`SELECT ${sql(col)} AS parent, public_id, name, mime, size FROM files WHERE ${sql(col)} IN ${sql(ids)} ORDER BY id`;
  for (const r of rows) byId.get(r.parent).push(r);
  return byId;
}

export const filesRouter = Router();

filesRouter.get('/archivos/:pid', async (req, res) => {
  const pid = req.params.pid;
  const mini = req.query.mini === '1';
  const [f] = /^[A-Za-z0-9_-]{22}$/.test(pid)
    ? await sql`SELECT f.name, f.mime, ${mini ? sql`coalesce(f.thumb, f.data)` : sql`f.data`} AS data, f.post_id, f.article_id, f.child_id, c.parent_id, c.visible
        FROM files f LEFT JOIN children c ON c.id = f.child_id WHERE f.public_id = ${pid}`
    : [];
  const u = req.user?.verified && req.user.role !== 'pending' ? req.user : null;
  // Same rules as the pages that show them: a child's photo only while it is shown on the plate
  // (or to the parent), community files to parents, specialist files to any member.
  const allowed = f && (
    f.child_id ? f.visible.includes('foto') || u?.id === f.parent_id
      : f.post_id ? Boolean(u && PARENT.includes(u.role))
        : f.article_id ? Boolean(u) : false);
  if (!allowed) return notFound(req, res);

  res.set({
    'Content-Type': f.mime,
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
    'Cache-Control': f.child_id ? 'no-store' : 'private, max-age=86400',
  });
  if (f.mime === 'application/pdf') res.attachment(f.name);
  res.send(f.data);
});
