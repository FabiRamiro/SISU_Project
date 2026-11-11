import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

// In-memory Postgres (PGlite) speaking the real wire protocol, so tests need no Supabase account.
const pg = await PGlite.create();
const port = 55000 + Math.floor(Math.random() * 5000);
const pgServer = new PGLiteSocketServer({ db: pg, port, host: '127.0.0.1' });
await pgServer.start();
process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
process.env.DB_POOL_MAX = '1';

const { sql, setupSchema } = await import('../src/db.js');
const { createApp } = await import('../src/create-app.js');
await setupSchema();

const mails = [];
const server = createApp({ baseUrl: 'http://localhost', sendMail: async (m) => { mails.push(m); } }).listen(0);
await once(server, 'listening');
after(async () => {
  server.close();
  await sql.end();
  await pgServer.stop();
  await pg.close();
});
const base = `http://127.0.0.1:${server.address().port}`;

function client() {
  let cookie = '';
  return async (path, form, headers = {}) => {
    const res = await fetch(base + path, {
      method: form ? 'POST' : 'GET',
      redirect: 'manual',
      headers: { cookie, ...(form && { 'content-type': 'application/x-www-form-urlencoded' }), ...headers },
      body: form && new URLSearchParams(form),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, location: res.headers.get('location'), text: await res.text() };
  };
}
const csrfOf = (text) => text.match(/name="_csrf" value="([^"]+)"/)[1];
const LINK = /\/confirmar-correo\?t=[A-Za-z0-9_-]{43}/;

// Signs up and opens the confirmation link from the email, like a real parent would.
async function signup(c, form) {
  const r = await c('/registro', form);
  if (r.status === 303) await c(mails.at(-1).text.match(LINK)[0]);
  return r;
}

test('perfil del niño: aviso obligatorio, visibilidad, aislamiento y CSRF', async () => {
  const a = client();
  let r = await signup(a, { name: 'Ana', email: 'ana@example.com', password: 'contraseña-segura' });
  assert.equal(r.status, 303);
  r = await signup(client(), { name: 'Otra', email: 'ANA@example.com', password: 'contraseña-segura' });
  assert.equal(r.status, 400, 'correo repetido, sin importar mayúsculas');

  r = await a('/ninos/nuevo');
  const csrf = csrfOf(r.text);
  const form = {
    _csrf: csrf, nombre: '<script>x</script>Mateo', pub_nombre: 'on',
    alergias: 'Cacahuate', pub_alergias: 'on', detonantes: 'SECRETO-PRIVADO',
    c0_nombre: 'Ana', c0_relacion: 'Mamá', c0_tel: '+52 55 1234 5678', pub_contactos: 'on',
  };

  r = await a('/ninos', form);
  assert.equal(r.status, 400, 'sin aceptar el aviso no se guarda');
  assert.match(r.text, /aviso de privacidad/i);

  r = await a('/ninos', { ...form, consent: '1' });
  assert.equal(r.status, 303);
  const childPath = r.location.split('?')[0];

  r = await a(childPath);
  const pub = r.text.match(/\/n\/[A-Za-z0-9_-]{22}/)[0];

  const anon = client();
  r = await anon(pub);
  assert.equal(r.status, 200);
  assert.match(r.text, /Cacahuate/);
  assert.match(r.text, /tel:\+525512345678/);
  assert.doesNotMatch(r.text, /SECRETO-PRIVADO/, 'lo privado no sale en la placa');
  assert.doesNotMatch(r.text, /<script>x/, 'el contenido se escapa');

  // Editing updates the public page with no new QR.
  r = await a(childPath, { ...form, pub_alergias: '' });
  assert.equal(r.status, 303);
  assert.doesNotMatch((await anon(pub)).text, /Cacahuate/);

  r = await a(childPath, { ...form, _csrf: 'x'.repeat(csrf.length) });
  assert.equal(r.status, 403, 'token CSRF incorrecto');
  r = await a(childPath, { ...form }, { origin: 'https://evil.example' });
  assert.equal(r.status, 403, 'origen ajeno');

  const b = client();
  await signup(b, { name: 'Beto', email: 'beto@example.com', password: 'otra-contraseña' });
  assert.equal((await b(childPath)).status, 404, 'otro padre no ve el perfil');
  r = await b(childPath, { ...form, _csrf: csrfOf((await b('/inicio')).text) });
  assert.equal(r.status, 404, 'otro padre no edita el perfil');
  assert.equal((await b('/ninos/99999999999')).status, 404, 'id fuera de rango no rompe');

  assert.equal((await a('/especialistas/nuevo')).status, 403, 'padres solo leen el foro de especialistas');
  assert.equal((await anon('/inicio')).status, 303, 'el QR de padres pide iniciar sesión');
  assert.equal((await anon('/n/no-existe')).status, 404);
});

test('comunidad: publicar y comentar', async () => {
  const c = client();
  await signup(c, { name: 'Eva', email: 'eva@example.com', password: 'contraseña-segura' });
  const csrf = csrfOf((await c('/inicio')).text);
  let r = await c('/comunidad', { _csrf: csrf, title: 'Primer día', body: 'Nos fue bien.' });
  assert.equal(r.status, 303);
  r = await c(r.location + '/comentarios', { _csrf: csrf, body: '¡Qué bien!' });
  r = await c(r.location);
  assert.match(r.text, /Comentarios \(1\)/);
  assert.match((await c('/comunidad')).text, /1 comentario</);
});

test('recuperar contraseña por correo', async () => {
  const d = client();
  await signup(d, { name: 'Dani', email: 'dani@example.com', password: 'contraseña-vieja' });
  mails.length = 0;

  const anon = client();
  const unknown = await anon('/recuperar', { email: 'nadie@example.com' });
  const known = await anon('/recuperar', { email: 'DANI@example.com' });
  assert.equal(unknown.text, known.text, 'misma respuesta exista o no la cuenta');
  assert.equal(mails.length, 1, 'solo se envía a cuentas existentes');
  assert.equal(mails[0].to, 'dani@example.com');

  const path = mails[0].text.match(/\/restablecer\?t=[A-Za-z0-9_-]{43}/)[0];
  const t = path.split('=')[1];
  assert.equal((await anon(path)).status, 200);
  assert.equal((await anon('/restablecer', { t, password: 'corta' })).status, 400);

  const r = await anon('/restablecer', { t, password: 'contraseña-nueva' });
  assert.equal(r.status, 303);
  assert.equal((await anon('/inicio')).status, 200, 'queda con sesión iniciada');
  assert.equal((await d('/inicio')).status, 303, 'cierra las sesiones anteriores');
  assert.equal((await client()('/restablecer', { t, password: 'otra-mas-larga' })).status, 400, 'el enlace es de un solo uso');

  assert.equal((await client()('/entrar', { email: 'dani@example.com', password: 'contraseña-vieja' })).status, 401);
  assert.equal((await client()('/entrar', { email: 'Dani@Example.com', password: 'contraseña-nueva' })).status, 303);
});

test('login: next no redirige a otro dominio', async () => {
  const c = client();
  await signup(c, { name: 'Caro', email: 'caro@example.com', password: 'contraseña-larga' });
  await c('/salir', { _csrf: csrfOf((await c('/inicio')).text) });
  const r = await c('/entrar', { email: 'caro@example.com', password: 'contraseña-larga', next: '//evil.example' });
  assert.equal(r.location, '/inicio');
});

test('límite de intentos guardado en la base de datos', async () => {
  const c = client();
  let last;
  for (let i = 0; i < 11; i++) last = await c('/entrar', { email: 'x@example.com', password: 'incorrecta-' + i });
  assert.equal(last.status, 429);
  await sql`DELETE FROM rate_limits`; // don't leak into other tests
});

test('BASE_URL con espacios o salto de línea pegado no rompe el QR', () => {
  const app = createApp({ baseUrl: ' https://sisu.example.app\n/ ' });
  assert.equal(app.locals.baseUrl, 'https://sisu.example.app');
  assert.equal(app.locals.origin, 'https://sisu.example.app');
});

test('verificación de correo: sin confirmar no se entra', async () => {
  const c = client();
  let r = await c('/registro', { name: 'Vero', email: 'vero@example.com', password: 'contraseña-segura' });
  assert.equal(r.location, '/verificar');
  assert.equal(mails.at(-1).to, 'vero@example.com');
  const first = mails.at(-1).text.match(LINK)[0];

  assert.equal((await c('/inicio')).location, '/verificar', 'sin confirmar no ve el inicio');
  assert.equal((await c('/ninos')).location, '/verificar');
  r = await c('/verificar?revisar=1');
  assert.match(r.text, /vero@example\.com/);
  assert.match(r.text, /Aún no vemos tu correo confirmado/);

  r = await c('/verificar/reenviar', { _csrf: csrfOf(r.text) });
  assert.equal(r.status, 200);
  const second = mails.at(-1).text.match(LINK)[0];
  assert.notEqual(first, second);
  assert.equal((await client()(first)).status, 400, 'el enlace anterior deja de servir');

  r = await client()(second); // opened on another device, e.g. the phone's mail app
  assert.equal(r.status, 200);
  assert.match(r.text, /Correo confirmado/);
  assert.equal((await c('/inicio')).status, 200, 'ya confirmado, entra');
  assert.equal((await client()(second)).status, 400, 'el enlace es de un solo uso');

  // A typo in the email: drop the unconfirmed account and sign up again.
  const t = client();
  await t('/registro', { name: 'Tere', email: 'tere@exmple.com', password: 'contraseña-segura' });
  r = await t('/verificar/cancelar', { _csrf: csrfOf((await t('/verificar')).text) });
  assert.equal(r.location, '/registro');
  assert.equal((await sql`SELECT count(*)::int AS n FROM users WHERE email = 'tere@exmple.com'`)[0].n, 0);
  assert.equal((await client()('/registro', { name: 'Tere', email: 'tere@exmple.com', password: 'contraseña-segura' })).status, 303);
  await sql`DELETE FROM rate_limits`;
});

test('sin correo configurado no se pueden crear cuentas', async () => {
  const s = createApp({ baseUrl: 'http://localhost', mailReady: false }).listen(0);
  await once(s, 'listening');
  const r = await fetch(`http://127.0.0.1:${s.address().port}/registro`);
  s.close();
  assert.equal(r.status, 503);
});
