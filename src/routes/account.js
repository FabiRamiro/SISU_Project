import { Router } from 'express';
import { html, raw, csrfField, errorList } from '../html.js';
import { page } from '../layout.js';
import { sql } from '../db.js';
import { requireRole, PARENT, checkLogin, endSession } from '../auth.js';
import { qrSvg } from './children.js';

const r = Router();
const ROLE = { parent: 'Madre, padre o tutor', specialist: 'Especialista verificado', admin: 'Administración' };

async function view(req, errors) {
  const isParent = PARENT.includes(req.user.role);
  const parentUrl = `${req.app.locals.baseUrl}/inicio`;
  return page(req, {
    title: 'Mi cuenta',
    back: { href: '/inicio', label: 'Inicio' },
    body: html`<h1>Mi cuenta</h1>
      <dl class="group kv">
        <div><dt>Nombre</dt><dd>${req.user.name}</dd></div>
        <div><dt>Correo</dt><dd>${req.user.email}</dd></div>
        <div><dt>Tipo de cuenta</dt><dd>${ROLE[req.user.role]}</dd></div>
      </dl>
      ${isParent ? html`<section class="group plate" aria-labelledby="pqr-t">
        <h2 id="pqr-t">Tu código QR de padres</h2>
        <div class="qr">${raw(await qrSvg(parentUrl))}</div>
        <p class="hint">Al escanearlo entras directo a tus tres secciones. Te pedirá tu contraseña si no has iniciado sesión en ese teléfono. No lo pongas en la placa del niño.</p>
      </section>` : ''}
      <h2 class="group-title">Eliminar cuenta</h2>
      ${errorList(errors)}
      <form method="post" action="/cuenta/eliminar" class="group form" data-confirm="Se borrarán tu cuenta, los perfiles de tus niños, tus publicaciones y comentarios. Las placas dejarán de mostrar información. ¿Continuar?">
        ${csrfField(req)}
        <p class="hint">Borra de forma permanente tu cuenta y toda la información asociada.</p>
        <div class="field"><label for="pw">Confirma con tu contraseña</label>
          <input id="pw" name="password" type="password" autocomplete="current-password" maxlength="200" required></div>
        <button class="btn btn-danger" type="submit">Eliminar mi cuenta</button>
      </form>`,
  });
}

r.get('/cuenta', requireRole(), async (req, res) => res.send(await view(req)));

r.post('/cuenta/eliminar', requireRole(), async (req, res) => {
  const ok = await checkLogin(req.user.email, String(req.body.password ?? '').slice(0, 200));
  if (!ok || ok.id !== req.user.id) return res.status(400).send(await view(req, ['La contraseña no es correcta.']));
  await endSession(req, res);
  await sql`DELETE FROM users WHERE id = ${req.user.id}`; // cascades to sessions, children, posts, comments
  res.redirect(303, '/');
});

export default r;
