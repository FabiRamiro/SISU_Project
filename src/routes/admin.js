import { Router } from 'express';
import { waitUntil } from '@vercel/functions';
import { html, csrfField, fmtDate, idParam } from '../html.js';
import { page, notFound } from '../layout.js';
import { sql } from '../db.js';
import { requireRole } from '../auth.js';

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

export default r;
