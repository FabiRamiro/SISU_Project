import { Router } from 'express';
import { html, csrfField, errorList, clean, fmtDate, idParam } from '../html.js';
import { page, notFound, forbidden } from '../layout.js';
import { sql } from '../db.js';
import { requireRole, PARENT } from '../auth.js';
import { limiter } from '../rate-limit.js';
import { readUploads, saveFiles, filesFor, fileField, attachments, attachmentsPreview, filesByParent } from '../files.js';

const r = Router();
const parents = requireRole(...PARENT);
const back = { href: '/comunidad', label: 'Comunidad' };
const canDelete = (req, ownerId) => req.user.id === ownerId || req.user.role === 'admin';

// Caps how much each member can upload, so the database can't be filled up.
const postLimiter = limiter('post', {
  windowMs: 60 * 60 * 1000,
  limit: 20,
  keyGenerator: (req) => 'u' + req.user.id,
  message: 'Publicaste muchas veces en poco tiempo. Espera un rato e inténtalo de nuevo.',
});

r.get('/comunidad', parents, async (req, res) => {
  // shortcut: shows the latest 50 posts, no pagination; add it when the community grows.
  const posts = await sql`SELECT p.id, p.title, p.body, p.created_at, u.name,
      (SELECT count(*)::int FROM comments c WHERE c.post_id = p.id) AS n
    FROM posts p JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT 50`;
  const files = await filesByParent('post_id', posts.map((p) => p.id));
  res.send(page(req, {
    title: 'Comunidad de Padres SISU',
    width: 'wide',
    back: { href: '/inicio', label: 'Inicio' },
    body: html`<h1>Comunidad de Padres SISU</h1>
      <p class="lead">Experiencias reales de otras familias. Comparte la tuya.</p>
      <a class="btn" href="/comunidad/nueva">Compartir una experiencia</a>
      ${posts.length
        ? html`<ul class="feed">${posts.map((p) => html`<li><a class="group post-card" href="/comunidad/${p.id}">
            <h2>${p.title}</h2><p class="excerpt">${p.body}</p>
            ${attachmentsPreview(files.get(p.id))}
            <p class="meta">${p.name} · ${fmtDate(p.created_at)} · ${p.n} ${p.n === 1 ? 'comentario' : 'comentarios'}</p></a></li>`)}</ul>`
        : html`<p class="empty">Todavía no hay publicaciones. Sé la primera familia en compartir.</p>`}`,
  }));
});

const newView = (req, { title = '', body = '', errors } = {}) => page(req, {
  title: 'Compartir una experiencia', back,
  body: html`<h1>Compartir una experiencia</h1>
    <p class="hint">Evita publicar datos que identifiquen a tu hijo o hija, como su nombre completo o escuela.</p>
    ${errorList(errors)}
    <form method="post" action="/comunidad" class="group form" enctype="multipart/form-data">${csrfField(req)}
      <div class="field"><label for="t">Título</label><input id="t" name="title" maxlength="120" required value="${title}"></div>
      <div class="field"><label for="b">Tu experiencia</label><textarea id="b" name="body" rows="8" maxlength="5000" required>${body}</textarea></div>
      ${fileField()}
      <button class="btn" type="submit">Publicar</button>
    </form>`,
});

r.get('/comunidad/nueva', parents, (req, res) => res.send(newView(req)));

r.post('/comunidad', parents, postLimiter, async (req, res) => {
  const title = clean(req.body.title, 120);
  const body = clean(req.body.body, 5000);
  const { files, errors } = await readUploads(req, 'adjuntos');
  if (!title || !body) errors.unshift('Escribe un título y tu experiencia.');
  if (errors.length) return res.status(400).send(newView(req, { title, body, errors }));
  const post = await sql.begin(async (tx) => {
    const [p] = await tx`INSERT INTO posts (user_id, title, body) VALUES (${req.user.id}, ${title}, ${body}) RETURNING id`;
    await saveFiles(tx, files, req.user.id, { post_id: p.id });
    return p;
  });
  res.redirect(303, `/comunidad/${post.id}`);
});

r.get('/comunidad/:id', parents, async (req, res) => {
  const [post] = await sql`SELECT p.*, u.name FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ${idParam(req.params.id)}`;
  if (!post) return notFound(req, res);
  const comments = await sql`SELECT c.*, u.name FROM comments c JOIN users u ON u.id = c.user_id
    WHERE c.post_id = ${post.id} ORDER BY c.id`;
  const files = await filesFor('post_id', post.id);
  res.send(page(req, {
    title: post.title, back,
    body: html`<article class="group reading">
        <h1>${post.title}</h1>
        <p class="meta">${post.name} · ${fmtDate(post.created_at)}</p>
        <p class="pre">${post.body}</p>
        ${attachments(files)}
        ${canDelete(req, post.user_id) ? html`<form method="post" action="/comunidad/${post.id}/eliminar" data-confirm="¿Eliminar esta publicación y sus comentarios?">
          ${csrfField(req)}<button class="link-danger" type="submit">Eliminar publicación</button></form>` : ''}
      </article>
      <h2 class="group-title">Comentarios (${comments.length})</h2>
      ${comments.length ? html`<ul class="group comments">${comments.map((c) => html`<li>
          <p class="meta">${c.name} · ${fmtDate(c.created_at)}</p><p class="pre">${c.body}</p>
          ${canDelete(req, c.user_id) ? html`<form method="post" action="/comentarios/${c.id}/eliminar" data-confirm="¿Eliminar este comentario?">
            ${csrfField(req)}<button class="link-danger" type="submit">Eliminar</button></form>` : ''}
        </li>`)}</ul>` : ''}
      <form method="post" action="/comunidad/${post.id}/comentarios" class="group form">${csrfField(req)}
        <div class="field"><label for="cb">Escribe un comentario</label><textarea id="cb" name="body" rows="3" maxlength="2000" required></textarea></div>
        <button class="btn" type="submit">Comentar</button>
      </form>`,
  }));
});

r.post('/comunidad/:id/comentarios', parents, async (req, res) => {
  const [post] = await sql`SELECT id FROM posts WHERE id = ${idParam(req.params.id)}`;
  if (!post) return notFound(req, res);
  const body = clean(req.body.body, 2000);
  if (body) await sql`INSERT INTO comments (post_id, user_id, body) VALUES (${post.id}, ${req.user.id}, ${body})`;
  res.redirect(303, `/comunidad/${post.id}`);
});

r.post('/comunidad/:id/eliminar', parents, async (req, res) => {
  const [post] = await sql`SELECT id, user_id FROM posts WHERE id = ${idParam(req.params.id)}`;
  if (!post) return notFound(req, res);
  if (!canDelete(req, post.user_id)) return forbidden(req, res);
  await sql`DELETE FROM posts WHERE id = ${post.id}`;
  res.redirect(303, '/comunidad');
});

r.post('/comentarios/:id/eliminar', parents, async (req, res) => {
  const [c] = await sql`SELECT id, post_id, user_id FROM comments WHERE id = ${idParam(req.params.id)}`;
  if (!c) return notFound(req, res);
  if (!canDelete(req, c.user_id)) return forbidden(req, res);
  await sql`DELETE FROM comments WHERE id = ${c.id}`;
  res.redirect(303, `/comunidad/${c.post_id}`);
});

export default r;
