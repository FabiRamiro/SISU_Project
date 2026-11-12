import { Router } from 'express';
import { waitUntil } from '@vercel/functions';
import QRCode from 'qrcode';
import { html, raw, csrfField, clean, fmtDate, idParam } from '../html.js';
import { page, notFound } from '../layout.js';
import { sql } from '../db.js';
import { requireRole } from '../auth.js';
import { qrSvg, publicUrl } from './children.js';

// The admin (ADMIN_EMAIL) checks each license in the SEP registry and approves or rejects it.
const r = Router();
const admin = requireRole('admin');
const SEP = 'https://www.cedulaprofesional.sep.gob.mx/';

const pending = () => sql`SELECT id, name, email, specialty, credential, created_at FROM users
  WHERE role = 'specialist' AND approved_at IS NULL AND email_verified_at IS NOT NULL ORDER BY id`;

const tell = (req, to, subject, text) => waitUntil(req.app.locals.sendMail({ to, subject, text })
  .catch((err) => console.error('No se pudo enviar el aviso al especialista:', err.message)));

r.get('/admin/especialistas', admin, async (req, res) => {
  const list = await pending();
  const done = { aprobada: 'Cuenta aprobada. Ya puede publicar.', rechazada: 'Solicitud rechazada. Le avisamos por correo.' }[req.query.hecho];
  res.send(page(req, {
    title: 'Solicitudes de especialistas',
    width: 'wide',
    back: { href: '/inicio', label: 'Inicio' },
    body: html`<h1>Solicitudes de especialistas</h1>
      ${done ? html`<p class="notice" role="status">${done}</p>` : ''}
      <p class="lead">Busca cada cédula en el <a href="${SEP}" target="_blank" rel="noopener noreferrer">Registro Nacional de Profesionistas</a> y revisa que el nombre y la profesión coincidan antes de aprobar.</p>
      ${list.length
        ? html`<ul class="feed">${list.map((u) => html`<li class="group applicant">
            <h2>${u.name}</h2>
            <dl class="kv">
              <div><dt>Especialidad</dt><dd>${u.specialty}</dd></div>
              <div><dt>Cédula</dt><dd>${u.credential}</dd></div>
              <div><dt>Correo</dt><dd>${u.email}</dd></div>
              <div><dt>Solicitó</dt><dd>${fmtDate(u.created_at)}</dd></div>
            </dl>
            <div class="actions">
              <form method="post" action="/admin/especialistas/${u.id}/aprobar">${csrfField(req)}
                <button class="btn" type="submit">Aprobar</button></form>
              <form method="post" action="/admin/especialistas/${u.id}/rechazar" data-confirm="¿Rechazar a ${u.name}? Se borrará su cuenta y le avisaremos por correo.">${csrfField(req)}
                <button class="btn btn-danger" type="submit">Rechazar</button></form>
            </div></li>`)}</ul>`
        : html`<p class="empty">No hay solicitudes pendientes.</p>`}`,
  }));
});

const findPending = async (req) => (await sql`SELECT id, name, email FROM users
  WHERE id = ${idParam(req.params.id)} AND role = 'specialist' AND approved_at IS NULL`)[0];

r.post('/admin/especialistas/:id/aprobar', admin, async (req, res) => {
  const u = await findPending(req);
  if (!u) return notFound(req, res);
  await sql`UPDATE users SET approved_at = now() WHERE id = ${u.id}`;
  tell(req, u.email, 'Tu cuenta de especialista en SISU fue aprobada',
    `Hola, ${u.name}:\n\nRevisamos tu cédula profesional y tu cuenta ya está activa. Puedes publicar en el Foro de Especialistas:\n\n${req.app.locals.baseUrl}/especialistas\n\nGracias por compartir tu conocimiento con las familias.\n\nSISU`);
  res.redirect(303, '/admin/especialistas?hecho=aprobada');
});

r.post('/admin/especialistas/:id/rechazar', admin, async (req, res) => {
  const u = await findPending(req);
  if (!u) return notFound(req, res);
  await sql`DELETE FROM users WHERE id = ${u.id}`;
  tell(req, u.email, 'Tu solicitud de especialista en SISU',
    `Hola, ${u.name}:\n\nNo pudimos verificar tu cédula profesional en el Registro Nacional de Profesionistas, así que no activamos tu cuenta de especialista.\n\nSi crees que es un error, responde a este correo con tus datos.\n\nSISU`);
  res.redirect(303, '/admin/especialistas?hecho=rechazada');
});

// ---------- Registered children: plates for the company ----------
// The admin sees who registered each child, the child's name (to match plate and family) and the QR.
// Private fields stay private: "Ver placa" opens exactly what the public sees.
const children = (q) => sql`SELECT c.id, c.public_id, c.data->>'nombre' AS nombre, c.updated_at, c.consent_at,
    u.name AS parent, u.email
  FROM children c JOIN users u ON u.id = c.parent_id
  ${q ? sql`WHERE c.data->>'nombre' ILIKE ${'%' + q + '%'} OR u.name ILIKE ${'%' + q + '%'} OR u.email ILIKE ${'%' + q + '%'}` : sql``}
  ORDER BY c.id DESC LIMIT 200`;

const searchQuery = (req) => clean(req.query.q, 80).replace(/[%_\\]/g, '');

r.get('/admin/ninos', admin, async (req, res) => {
  const q = searchQuery(req);
  const list = await children(q);
  const qs = q ? `?q=${encodeURIComponent(q)}` : '';
  res.send(page(req, {
    title: 'Niños registrados',
    width: 'wide',
    back: { href: '/inicio', label: 'Inicio' },
    body: html`<h1>Niños registrados</h1>
      <p class="lead">Descarga el QR de cada perfil para su placa. El QR no cambia aunque la familia actualice la información.</p>
      <form method="get" action="/admin/ninos" class="search" role="search">
        <label class="visually-hidden" for="q">Buscar por niño, madre, padre o correo</label>
        <input id="q" name="q" type="search" maxlength="80" value="${q}" placeholder="Buscar por niño, madre, padre o correo">
        <button class="btn btn-secondary" type="submit">Buscar</button>
      </form>
      ${list.length ? html`<a class="btn" href="/admin/ninos/imprimir${qs}">Hoja para imprimir (${list.length})</a>` : ''}
      ${list.length
        ? html`<ul class="feed">${await Promise.all(list.map(async (c) => html`<li class="group kid-card">
            <div class="kid-qr">${raw(await qrSvg(publicUrl(req, c.public_id)))}</div>
            <div class="kid-info">
              <h2>${c.nombre}</h2>
              <p class="meta">Registrado por <strong>${c.parent}</strong><br>${c.email}</p>
              <p class="meta">Alta: ${fmtDate(c.consent_at)} · Actualizado: ${fmtDate(c.updated_at)}</p>
            </div>
            <div class="kid-actions">
              <a class="btn btn-secondary" href="/n/${c.public_id}" target="_blank" rel="noopener">Ver placa</a>
              <a class="btn btn-secondary" href="/admin/ninos/${c.id}/qr.svg" download>SVG</a>
              <a class="btn btn-secondary" href="/admin/ninos/${c.id}/qr.png" download>PNG</a>
            </div></li>`))}</ul>`
        : html`<p class="empty">${q ? 'No hay resultados para esa búsqueda.' : 'Todavía no hay niños registrados.'}</p>`}`,
  }));
});

// Print sheet: one QR per child with its name, ready for the plate maker.
r.get('/admin/ninos/imprimir', admin, async (req, res) => {
  const list = await children(searchQuery(req));
  res.send(page(req, {
    title: 'Hoja de QR',
    width: 'wide',
    back: { href: '/admin/ninos', label: 'Niños registrados' },
    body: html`<div class="no-print"><h1>Hoja de QR</h1>
        <p class="lead">Cada código lleva a la placa de ese niño o niña. Imprime con escala al 100 % para que se lean bien.</p>
        <button class="btn" type="button" data-print>Imprimir</button></div>
      <div class="print-sheet">${await Promise.all(list.map(async (c) => html`<figure class="print-qr">
        ${raw(await qrSvg(publicUrl(req, c.public_id)))}<figcaption><strong>${c.nombre}</strong><br>${c.parent}</figcaption></figure>`))}</div>`,
  }));
});

const findChild = async (req) => (await sql`SELECT id, public_id FROM children WHERE id = ${idParam(req.params.id)}`)[0];

r.get('/admin/ninos/:id/qr.svg', admin, async (req, res) => {
  const c = await findChild(req);
  if (!c) return notFound(req, res);
  res.type('image/svg+xml').attachment(`sisu-placa-${c.id}.svg`).send(await qrSvg(publicUrl(req, c.public_id)));
});

// PNG at 1200 px for print shops that don't take SVG.
r.get('/admin/ninos/:id/qr.png', admin, async (req, res) => {
  const c = await findChild(req);
  if (!c) return notFound(req, res);
  const png = await QRCode.toBuffer(publicUrl(req, c.public_id), { type: 'png', width: 1200, margin: 2, errorCorrectionLevel: 'M' });
  res.type('image/png').attachment(`sisu-placa-${c.id}.png`).send(png);
});

export default r;
