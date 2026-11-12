import { Router } from 'express';
import { waitUntil } from '@vercel/functions';
import { html, csrfField, errorList, clean } from '../html.js';
import { page as basePage } from '../layout.js';
import { icons } from '../icons.js';
import { sql } from '../db.js';
import { limiter } from '../rate-limit.js';
import {
  hashPassword, checkLogin, startSession, endSession, createResetToken, findResetUser, resetPassword,
  createVerifyToken, verifyEmail,
} from '../auth.js';

const page = (req, opts) => basePage(req, { width: 'narrow', ...opts });

const r = Router();

const loginLimiter = limiter('login', {
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  message: 'Demasiados intentos. Espera 15 minutos e inténtalo de nuevo.',
});

// Only same-site paths, so ?next= can't send people to another domain.
const safeNext = (n) => (typeof n === 'string' && /^\/(?![/\\])/.test(n) ? n : '/inicio');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const loginView = (req, { email = '', next = '/inicio', errors } = {}) => page(req, {
  title: 'Entrar',
  back: { href: '/', label: 'SISU' },
  body: html`
    <h1>Entrar</h1>
    ${errorList(errors)}
    <form method="post" action="/entrar" class="group form">
      <input type="hidden" name="next" value="${next}">
      <div class="field"><label for="email">Correo electrónico</label>
        <input id="email" name="email" type="email" autocomplete="username" maxlength="254" required value="${email}"></div>
      <div class="field"><label for="password">Contraseña</label>
        <input id="password" name="password" type="password" autocomplete="current-password" maxlength="200" required></div>
      <button class="btn" type="submit">Entrar</button>
    </form>
    <p class="center"><a href="/recuperar">¿Olvidaste tu contraseña?</a></p>
    <p class="center">¿Aún no tienes cuenta? <a href="/registro">Crear cuenta</a></p>`,
});

const CEDULA = /^\d{7,8}$/;

const registerView = (req, { kind = 'parent', name = '', email = '', specialty = '', credential = '', errors } = {}) => {
  const sp = kind === 'specialist';
  return page(req, {
    title: sp ? 'Cuenta de especialista' : 'Crear cuenta',
    back: sp ? { href: '/registro', label: 'Crear cuenta' } : { href: '/', label: 'SISU' },
    body: html`
      <h1>${sp ? 'Cuenta de especialista' : 'Crear cuenta'}</h1>
      <p class="lead">${sp
        ? 'Para psicólogos, terapeutas y otros profesionales. Revisaremos tu cédula profesional y te avisaremos por correo cuando puedas publicar.'
        : 'Para madres, padres y tutores.'}</p>
      ${errorList(errors)}
      <form method="post" action="${sp ? '/registro/especialista' : '/registro'}" class="group form">
        <div class="field"><label for="name">${sp ? 'Nombre completo' : 'Tu nombre'}</label>
          <input id="name" name="name" autocomplete="name" maxlength="60" required value="${name}" aria-describedby="name-h">
          <p class="hint" id="name-h">${sp ? 'Como aparece en tu cédula.' : 'Así te verán otras familias en la comunidad.'}</p></div>
        ${sp ? html`
        <div class="field"><label for="specialty">Especialidad</label>
          <input id="specialty" name="specialty" maxlength="80" required value="${specialty}" placeholder="Psicología, terapia de lenguaje…"></div>
        <div class="field"><label for="credential">Cédula profesional</label>
          <input id="credential" name="credential" inputmode="numeric" pattern="[0-9]{7,8}" maxlength="8" required value="${credential}" aria-describedby="ced-h">
          <p class="hint" id="ced-h">7 u 8 dígitos. La consultamos en el Registro Nacional de Profesionistas de la SEP.</p></div>` : ''}
        <div class="field"><label for="email">Correo electrónico</label>
          <input id="email" name="email" type="email" autocomplete="username" maxlength="254" required value="${email}"></div>
        <div class="field"><label for="password">Contraseña</label>
          <input id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" required aria-describedby="pw-h">
          <p class="hint" id="pw-h">Mínimo 10 caracteres.</p></div>
        <button class="btn" type="submit">${sp ? 'Enviar solicitud' : 'Crear cuenta'}</button>
      </form>
      ${sp ? '' : html`<p class="center">¿Eres especialista? <a href="/registro/especialista">Solicita una cuenta de especialista</a></p>`}
      <p class="center">¿Ya tienes cuenta? <a href="/entrar">Entrar</a></p>`,
  });
};

r.get('/entrar', (req, res) => (req.user
  ? res.redirect(safeNext(req.query.next))
  : res.send(loginView(req, { next: safeNext(req.query.next) }))));

r.post('/entrar', loginLimiter, async (req, res) => {
  const email = clean(req.body.email, 254);
  const next = safeNext(req.body.next);
  const user = await checkLogin(email, String(req.body.password ?? '').slice(0, 200));
  if (!user) {
    return res.status(401).send(loginView(req, { email, next, errors: ['Correo o contraseña incorrectos.'] }));
  }
  if (req.user) await endSession(req, res);
  await startSession(req, res, user.id);
  res.redirect(303, next);
});

// Without email the account could never be confirmed, so sign-up waits until SMTP is set up.
const registerUnavailable = (req, res) => res.status(503).send(page(req, {
  title: 'Crear cuenta',
  back: { href: '/', label: 'SISU' },
  body: html`<h1>Crear cuenta</h1>
    <p class="lead">El registro de cuentas nuevas aún no está disponible. Inténtalo más tarde.</p>
    <a class="btn btn-secondary" href="/entrar">Ya tengo cuenta</a>`,
}));

const showRegister = (kind) => (req, res) => {
  if (req.user) return res.redirect('/inicio');
  if (!req.app.locals.mailReady) return registerUnavailable(req, res);
  res.send(registerView(req, { kind }));
};

// Parents and specialists sign up the same way; specialists also send their license and wait for approval.
const register = (kind) => async (req, res) => {
  const sp = kind === 'specialist';
  const form = {
    kind,
    name: clean(req.body.name, 60),
    email: clean(req.body.email, 254).toLowerCase(),
    specialty: sp ? clean(req.body.specialty, 80) : '',
    credential: sp ? clean(req.body.credential, 8) : '',
  };
  const password = String(req.body.password ?? '');
  const errors = [];
  if (!form.name) errors.push('Escribe tu nombre.');
  if (sp && !form.specialty) errors.push('Escribe tu especialidad.');
  if (sp && !CEDULA.test(form.credential)) errors.push('La cédula profesional debe tener 7 u 8 dígitos.');
  if (!EMAIL.test(form.email)) errors.push('Escribe un correo electrónico válido.');
  if (password.length < 10 || password.length > 200) errors.push('La contraseña debe tener entre 10 y 200 caracteres.');
  if (errors.length) return res.status(400).send(registerView(req, { ...form, errors }));
  if (!req.app.locals.mailReady) return registerUnavailable(req, res);

  // Frees emails held by sign-ups nobody confirmed within a day (typos, or someone using another person's email).
  await sql`DELETE FROM users WHERE email = ${form.email} AND email_verified_at IS NULL AND created_at < now() - interval '1 day'`;
  const hash = await hashPassword(password);
  const [user] = await sql`INSERT INTO users (email, name, password_hash, role, specialty, credential)
    VALUES (${form.email}, ${form.name}, ${hash}, ${kind}, ${form.specialty || null}, ${form.credential || null})
    ON CONFLICT (email) DO NOTHING RETURNING id`;
  if (!user) {
    return res.status(400).send(registerView(req, { ...form, errors: ['No se pudo crear la cuenta con ese correo. Si ya tienes cuenta, entra con ella.'] }));
  }
  if (req.user) await endSession(req, res);
  await startSession(req, res, user.id);
  await sendVerification(req, { id: user.id, name: form.name, email: form.email });
  res.redirect(303, '/verificar');
};

r.get('/registro', showRegister('parent'));
r.post('/registro', loginLimiter, register('parent'));
r.get('/registro/especialista', showRegister('specialist'));
r.post('/registro/especialista', loginLimiter, register('specialist'));

r.post('/salir', async (req, res) => {
  await endSession(req, res);
  res.redirect(303, '/');
});

// ---------- Email verification ----------
async function sendVerification(req, user) {
  const { baseUrl, sendMail } = req.app.locals;
  const link = `${baseUrl}/confirmar-correo?t=${await createVerifyToken(user.id)}`;
  waitUntil(sendMail({
    to: user.email,
    subject: 'Confirma tu correo de SISU',
    text: `Hola, ${user.name}:\n\nGracias por crear tu cuenta de SISU. Para activarla, abre este enlace en las próximas 24 horas:\n\n${link}\n\nSi no creaste esta cuenta, ignora este correo.\n\nSISU`,
  }).catch((err) => console.error('No se pudo enviar el correo de verificación:', err.message)));
}

function notifyAdmin(req, who) {
  const { adminEmail, baseUrl, sendMail } = req.app.locals;
  if (!adminEmail) return;
  waitUntil(sendMail({
    to: adminEmail,
    subject: `Nueva solicitud de especialista: ${who.name}`,
    text: `${who.name} (${who.specialty}, cédula ${who.credential}) pidió una cuenta de especialista en SISU.\n\nRevisa su cédula y apruébala o recházala aquí:\n${baseUrl}/admin/especialistas\n\nSISU`,
  }).catch((err) => console.error('No se pudo avisar al administrador:', err.message)));
}

// Specialists who confirmed their email but aren't approved yet land here.
r.get('/especialista/revision', (req, res) => {
  if (!req.user) return res.redirect(303, '/entrar');
  if (req.user.role !== 'pending') return res.redirect(303, '/inicio');
  if (!req.user.verified) return res.redirect(303, '/verificar');
  res.send(page(req, {
    title: 'Solicitud en revisión',
    body: html`<section class="verify">
      <div class="verify-art">${icons.specialist}</div>
      <h1>Estamos revisando tu cédula</h1>
      <p class="lead">Te escribiremos a <strong>${req.user.email}</strong> en cuanto tu cuenta esté aprobada. Después podrás publicar en el Foro de Especialistas.</p>
      <dl class="group kv">
        <div><dt>Especialidad</dt><dd>${req.user.specialty}</dd></div>
        <div><dt>Cédula profesional</dt><dd>${req.user.credential}</dd></div>
      </dl>
      <p class="hint">Si algún dato está mal, responde al correo de SISU y lo corregimos.</p>
    </section>`,
  }));
});

// Signed in but not yet confirmed: these are the only pages they can use.
const unverified = (req, res, next) => {
  if (!req.user) return res.redirect(303, '/entrar');
  if (req.user.verified) return res.redirect(303, '/inicio');
  next();
};

const verifyLimiter = limiter('verify', {
  windowMs: 15 * 60 * 1000,
  limit: 3,
  keyGenerator: (req) => 'u' + req.user.id,
  message: 'Ya te enviamos varios correos. Espera 15 minutos antes de pedir otro.',
});

const waitView = (req, notice) => page(req, {
  title: 'Confirma tu correo',
  body: html`<section class="verify">
    <div class="verify-art">${icons.mail}</div>
    <h1>Revisa tu correo</h1>
    <p class="lead">Te enviamos un enlace a <strong>${req.user.email}</strong>. Ábrelo para activar tu cuenta.</p>
    ${notice ? html`<p class="notice ${notice.info ? 'notice-info' : ''}" role="status">${notice.text}</p>` : ''}
    <a class="btn" href="/verificar?revisar=1">Ya confirmé mi correo</a>
    <form method="post" action="/verificar/reenviar">${csrfField(req)}
      <button class="btn btn-secondary" type="submit">Reenviar correo</button></form>
    <p class="hint">El enlace vence en 24 horas. Si no lo ves, revisa las carpetas de spam y promociones.</p>
    <form method="post" action="/verificar/cancelar" data-confirm="Se borrará esta cuenta para que puedas crear otra con el correo correcto.">
      ${csrfField(req)}<button class="link-plain" type="submit">¿Correo equivocado? Usar otro correo</button></form>
  </section>`,
});

r.get('/verificar', unverified, (req, res) => res.send(waitView(req, req.query.revisar
  ? { info: true, text: 'Aún no vemos tu correo confirmado. Abre el enlace del correo que te enviamos y vuelve a intentarlo.' }
  : null)));

r.post('/verificar/reenviar', unverified, verifyLimiter, async (req, res) => {
  await sendVerification(req, req.user);
  res.send(waitView(req, { text: 'Te enviamos un enlace nuevo. El anterior ya no funciona.' }));
});

r.post('/verificar/cancelar', unverified, async (req, res) => {
  await sql`DELETE FROM users WHERE id = ${req.user.id} AND email_verified_at IS NULL`;
  await endSession(req, res);
  res.redirect(303, '/registro');
});

// Target of the emailed link. Works on any device, signed in or not.
r.get('/confirmar-correo', async (req, res) => {
  res.set('Referrer-Policy', 'no-referrer');
  const userId = await verifyEmail(String(req.query.t ?? ''));
  const [who] = userId ? await sql`SELECT name, email, role, specialty, credential, approved_at FROM users WHERE id = ${userId}` : [];
  const applicant = who?.role === 'specialist' && !who.approved_at;
  if (applicant) notifyAdmin(req, who);
  if ((userId && req.user?.id === userId) || (!userId && req.user?.verified)) return res.redirect(303, '/inicio');
  const next = req.user ? { href: '/verificar', label: 'Pedir otro enlace' } : { href: '/entrar', label: 'Entrar' };
  res.status(userId ? 200 : 400).send(page(req, {
    title: userId ? 'Correo confirmado' : 'Enlace no válido',
    body: userId
      ? html`<section class="verify">
          <div class="verify-art">${icons.mailOk}</div>
          <h1>Correo confirmado</h1>
          <p class="lead">${applicant
            ? 'Ahora revisaremos tu cédula profesional. Te escribiremos en cuanto tu cuenta esté aprobada.'
            : 'Tu cuenta está lista. Entra para registrar la información de tu hija o hijo.'}</p>
          <a class="btn" href="/entrar">Entrar</a></section>`
      : html`<section class="verify">
          <h1>Este enlace ya no sirve</h1>
          <p class="lead">Venció o ya se usó. Entra a tu cuenta y pide un enlace nuevo desde ahí.</p>
          <a class="btn" href="${next.href}">${next.label}</a></section>`,
  }));
});

// ---------- Password recovery ----------
// Counts every request (not just failures) to stop people flooding someone's inbox.
const resetLimiter = limiter('reset', {
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: 'Demasiadas solicitudes. Espera 15 minutos e inténtalo de nuevo.',
});
const maybeCsrf = (req) => (req.user ? csrfField(req) : '');
const backToLogin = { href: '/entrar', label: 'Entrar' };

const unavailable = (req, res) => res.status(503).send(page(req, {
  title: 'Recuperar contraseña',
  back: backToLogin,
  body: html`<h1>Recuperar contraseña</h1>
    <p class="lead">La recuperación por correo aún no está disponible. Escríbele al equipo de SISU para restablecer tu acceso.</p>`,
}));

const requestView = (req, { sent = false } = {}) => page(req, {
  title: 'Recuperar contraseña',
  back: backToLogin,
  body: sent
    ? html`<h1>Revisa tu correo</h1>
      <p class="notice" role="status">Si hay una cuenta con ese correo, te enviamos un enlace para crear una contraseña nueva.</p>
      <p class="lead">El enlace vence en 1 hora. Si no lo ves, revisa la carpeta de spam o <a href="/recuperar">pide otro</a>.</p>`
    : html`<h1>Recuperar contraseña</h1>
      <p class="lead">Escribe el correo de tu cuenta y te enviaremos un enlace para crear una contraseña nueva.</p>
      <form method="post" action="/recuperar" class="group form">${maybeCsrf(req)}
        <div class="field"><label for="email">Correo electrónico</label>
          <input id="email" name="email" type="email" autocomplete="username" maxlength="254" required></div>
        <button class="btn" type="submit">Enviar enlace</button>
      </form>`,
});

const invalidLink = (req, res) => res.status(400).send(page(req, {
  title: 'Enlace no válido',
  back: backToLogin,
  body: html`<h1>Este enlace ya no sirve</h1>
    <p class="lead">Venció o ya se usó. Los enlaces duran 1 hora y solo funcionan una vez.</p>
    <a class="btn" href="/recuperar">Pedir un enlace nuevo</a>`,
}));

const resetView = (req, t, errors) => page(req, {
  title: 'Nueva contraseña',
  back: backToLogin,
  body: html`<h1>Nueva contraseña</h1>
    ${errorList(errors)}
    <form method="post" action="/restablecer" class="group form">${maybeCsrf(req)}
      <input type="hidden" name="t" value="${t}">
      <div class="field"><label for="password">Contraseña nueva</label>
        <input id="password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" required aria-describedby="pw-h">
        <p class="hint" id="pw-h">Mínimo 10 caracteres. Se cerrará la sesión en todos tus dispositivos.</p></div>
      <button class="btn" type="submit">Guardar contraseña</button>
    </form>`,
});

r.get('/recuperar', (req, res) => (req.app.locals.mailReady ? res.send(requestView(req)) : unavailable(req, res)));

r.post('/recuperar', resetLimiter, async (req, res) => {
  const { baseUrl, sendMail, mailReady } = req.app.locals;
  if (!mailReady) return unavailable(req, res);
  const email = clean(req.body.email, 254).toLowerCase();
  const [user] = EMAIL.test(email) ? await sql`SELECT id, name, email FROM users WHERE email = ${email}` : [];
  if (user) {
    const link = `${baseUrl}/restablecer?t=${await createResetToken(user.id)}`;
    // Not awaited, so the reply takes the same time whether or not the account exists.
    // waitUntil keeps the Vercel function alive until the email is out.
    waitUntil(sendMail({
      to: user.email,
      subject: 'Restablece tu contraseña de SISU',
      text: `Hola, ${user.name}:\n\nRecibimos una solicitud para cambiar la contraseña de tu cuenta de SISU. Para crear una nueva, abre este enlace en la próxima hora:\n\n${link}\n\nSi no fuiste tú, ignora este correo. Tu contraseña seguirá igual.\n\nSISU`,
    }).catch((err) => console.error('No se pudo enviar el correo de recuperación:', err.message)));
  }
  // Same answer either way, so nobody can find out which emails have an account.
  res.send(requestView(req, { sent: true }));
});

r.get('/restablecer', async (req, res) => {
  res.set('Referrer-Policy', 'no-referrer');
  const t = String(req.query.t ?? '');
  if (!(await findResetUser(t))) return invalidLink(req, res);
  res.send(resetView(req, t));
});

r.post('/restablecer', resetLimiter, async (req, res) => {
  res.set('Referrer-Policy', 'no-referrer');
  const t = String(req.body.t ?? '');
  const userId = await findResetUser(t);
  if (!userId) return invalidLink(req, res);
  const password = String(req.body.password ?? '');
  if (password.length < 10 || password.length > 200) {
    return res.status(400).send(resetView(req, t, ['La contraseña debe tener entre 10 y 200 caracteres.']));
  }
  await resetPassword(userId, password);
  await startSession(req, res, userId);
  res.redirect(303, '/inicio');
});

export default r;
