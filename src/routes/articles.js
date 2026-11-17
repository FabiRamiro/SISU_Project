import { Router } from 'express';
import { html, csrfField, errorList, clean, fmtDate, idParam } from '../html.js';
import { page, notFound, forbidden } from '../layout.js';
import { sql } from '../db.js';
import { requireRole, AUTHOR } from '../auth.js';
import { limiter } from '../rate-limit.js';
import { readUploads, saveFiles, filesFor, fileField, attachments, attachmentsPreview, filesByParent } from '../files.js';

// Parents read only. Only specialists approved by the admin can publish.
const r = Router();
const back = { href: '/especialistas', label: 'Especialistas' };
// Only accounts with a checked license get the "verified" badge; the SISU team's summaries say so honestly.
const author = (a) => html`<p class="meta"><span class="badge">${a.credential ? 'Especialista verificado' : 'Recurso SISU'}</span> ${a.name}${a.specialty ? html` · ${a.specialty}` : ''}${a.credential ? html` · Cédula ${a.credential}` : ''} · ${fmtDate(a.created_at)}</p>`;

// Caps how much each member can upload, so the database can't be filled up.
const postLimiter = limiter('post', {
  windowMs: 60 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => 'u' + req.user.id,
  message: 'Publicaste muchas veces en poco tiempo. Espera un rato e inténtalo de nuevo.',
});

r.get('/especialistas', requireRole(), async (req, res) => {
  // shortcut: latest 50 articles, no pagination or search yet.
  const list = await sql`SELECT a.id, a.title, a.body, a.created_at, u.name, u.credential, u.specialty
    FROM articles a JOIN users u ON u.id = a.author_id ORDER BY a.id DESC LIMIT 50`;
  const files = await filesByParent('article_id', list.map((a) => a.id));
  const canWrite = AUTHOR.includes(req.user.role);
  res.send(page(req, {
    title: 'Foro de Especialistas',
    width: 'wide',
    back: { href: '/inicio', label: 'Inicio' },
    body: html`<h1>Foro de Especialistas</h1>
      <p class="lead">Artículos de psicólogos y profesionales verificados por SISU, y resúmenes de guías para familias preparados por el equipo SISU.</p>
      ${canWrite ? html`<a class="btn" href="/especialistas/nuevo">Publicar artículo</a>` : ''}
      ${list.length
        ? html`<ul class="feed">${list.map((a) => html`<li><a class="group post-card" href="/especialistas/${a.id}">
            <h2>${a.title}</h2><p class="excerpt">${a.body}</p>${attachmentsPreview(files.get(a.id))}${author(a)}</a></li>`)}</ul>`
        : html`<p class="empty">Pronto habrá artículos de especialistas aquí.</p>`}`,
  }));
});

const newView = (req, { title = '', body = '', errors } = {}) => page(req, {
  title: 'Publicar artículo', back,
  body: html`<h1>Publicar artículo</h1>${errorList(errors)}
    <form method="post" action="/especialistas" class="group form" enctype="multipart/form-data">${csrfField(req)}
      <div class="field"><label for="t">Título</label><input id="t" name="title" maxlength="150" required value="${title}"></div>
      <div class="field"><label for="b">Contenido</label><textarea id="b" name="body" rows="14" maxlength="20000" required>${body}</textarea></div>
      ${fileField()}
      <button class="btn" type="submit">Publicar</button>
    </form>`,
});

r.get('/especialistas/nuevo', requireRole(...AUTHOR), (req, res) => res.send(newView(req)));

r.post('/especialistas', requireRole(...AUTHOR), postLimiter, async (req, res) => {
  const title = clean(req.body.title, 150);
  const body = clean(req.body.body, 20000);
  const { files, errors } = await readUploads(req, 'adjuntos');
  if (!title || !body) errors.unshift('Escribe un título y el contenido.');
  if (errors.length) return res.status(400).send(newView(req, { title, body, errors }));
  const a = await sql.begin(async (tx) => {
    const [row] = await tx`INSERT INTO articles (author_id, title, body) VALUES (${req.user.id}, ${title}, ${body}) RETURNING id`;
    await saveFiles(tx, files, req.user.id, { article_id: row.id });
    return row;
  });
  res.redirect(303, `/especialistas/${a.id}`);
});

r.get('/especialistas/:id', requireRole(), async (req, res) => {
  const [a] = await sql`SELECT a.*, u.name, u.credential, u.specialty FROM articles a JOIN users u ON u.id = a.author_id
    WHERE a.id = ${idParam(req.params.id)}`;
  if (!a) return notFound(req, res);
  const files = await filesFor('article_id', a.id);
  const canDelete = req.user.id === a.author_id || req.user.role === 'admin';
  res.send(page(req, {
    title: a.title, back,
    body: html`<article class="group reading"><h1>${a.title}</h1>${author(a)}<p class="pre">${a.body}</p>
      ${attachments(files)}
      ${canDelete ? html`<form method="post" action="/especialistas/${a.id}/eliminar" data-confirm="¿Eliminar este artículo?">
        ${csrfField(req)}<button class="link-danger" type="submit">Eliminar artículo</button></form>` : ''}
    </article>`,
  }));
});

r.post('/especialistas/:id/eliminar', requireRole(...AUTHOR), async (req, res) => {
  const [a] = await sql`SELECT id, author_id FROM articles WHERE id = ${idParam(req.params.id)}`;
  if (!a) return notFound(req, res);
  if (a.author_id !== req.user.id && req.user.role !== 'admin') return forbidden(req, res);
  await sql`DELETE FROM articles WHERE id = ${a.id}`;
  res.redirect(303, '/especialistas');
});

export default r;
