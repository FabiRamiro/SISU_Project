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
const server = createApp({ baseUrl: 'http://localhost', adminEmail: 'admin@example.com', sendMail: async (m) => { mails.push(m); } }).listen(0);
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
      headers: { cookie, ...(form && !(form instanceof FormData) && { 'content-type': 'application/x-www-form-urlencoded' }), ...headers },
      body: form && (form instanceof FormData ? form : new URLSearchParams(form)),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, location: res.headers.get('location'), headers: res.headers, buf, text: buf.toString() };
  };
}
const csrfOf = (text) => text.match(/name="_csrf" value="([^"]+)"/)[1];
const LINK = /\/confirmar-correo\?t=[A-Za-z0-9_-]{43}/;

// Signs up and opens the confirmation link from the email, like a real parent would.
async function signup(c, form, path = '/registro') {
  const r = await c(path, form);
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

const multipart = (fields, files = []) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  for (const [field, data, type, name] of files) fd.append(field, new Blob([data], { type }), name);
  return fd;
};
const fileIds = (text) => [...new Set([...text.matchAll(/\/archivos\/([A-Za-z0-9_-]{22})/g)].map((m) => m[1]))];

test('foros: imágenes y PDF adjuntos, sin metadatos y solo para miembros', async () => {
  const sharp = (await import('sharp')).default;
  const photo = await sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#3366aa' } })
    .jpeg().withExif({ IFD0: { Copyright: 'UBICACION-SECRETA' } }).toBuffer();
  const c = client();
  await signup(c, { name: 'Iris', email: 'iris@example.com', password: 'contraseña-segura' });
  const csrf = csrfOf((await c('/comunidad/nueva')).text);

  let r = await c('/comunidad', multipart({ title: 'Sin token', body: 'x' }));
  assert.equal(r.status, 403, 'los formularios con archivos también piden CSRF');
  r = await c('/comunidad', multipart({ _csrf: csrf, title: 'Falso', body: 'x' }, [['adjuntos', 'no soy imagen', 'image/png', 'truco.png']]));
  assert.equal(r.status, 400);
  assert.match(r.text, /No pudimos leer/);

  r = await c('/comunidad', multipart({ _csrf: csrf, title: 'Con fotos', body: 'Mira' }, [
    ['adjuntos', photo, 'image/jpeg', 'foto.jpg'],
    ['adjuntos', '%PDF-1.4\n%%EOF', 'application/pdf', 'guía.pdf'],
  ]));
  assert.equal(r.status, 303);
  r = await c(r.location);
  assert.match(r.text, /guía\.pdf/);
  const [img, pdf] = fileIds(r.text);
  const feed = (await c('/comunidad')).text;
  assert.ok(feed.includes(`<img src="/archivos/${img}?mini=1"`), 'la imagen se ve en el listado, en miniatura');
  assert.ok(feed.includes(`data-pdf="/archivos/${pdf}" data-pages="1"`), 'vista previa del PDF en el listado');
  assert.ok(r.text.includes(`data-pdf="/archivos/${pdf}" data-pages="all"`), 'visor completo en la publicación');

  r = await c('/archivos/' + img);
  assert.equal(r.headers.get('content-type'), 'image/webp');
  const meta = await sharp(r.buf).metadata();
  assert.ok(meta.width <= 1600, 'se reduce');
  assert.equal(meta.exif, undefined, 'sin EXIF');
  assert.ok(!r.buf.includes('UBICACION-SECRETA'), 'sin metadatos ocultos');
  const mini = await c(`/archivos/${img}?mini=1`);
  assert.ok((await sharp(mini.buf).metadata()).width <= 640, 'miniatura para listados');
  r = await c('/archivos/' + pdf);
  assert.match(r.headers.get('content-disposition'), /attachment/);
  assert.equal((await client()('/archivos/' + img)).status, 404, 'sin sesión no se ve');
  await sql`DELETE FROM rate_limits`;
});

test('foto en la placa: solo pública si el padre la activa', async () => {
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#cc8844' } }).png().toBuffer();
  const p = client();
  await signup(p, { name: 'Pao', email: 'pao@example.com', password: 'contraseña-segura' });
  const csrf = csrfOf((await p('/ninos/nuevo')).text);
  let r = await p('/ninos', multipart({ _csrf: csrf, nombre: 'Leo', pub_nombre: 'on', consent: '1' }, [['foto', png, 'image/png', 'leo.png']]));
  assert.equal(r.status, 303);
  const childPath = r.location.split('?')[0];
  r = await p(childPath);
  const [photo] = fileIds(r.text);
  const pub = r.text.match(/\/n\/[A-Za-z0-9_-]{22}/)[0];
  const anon = client();
  assert.doesNotMatch((await anon(pub)).text, /hello-photo/, 'oculta por defecto');
  assert.equal((await anon('/archivos/' + photo)).status, 404);
  assert.equal((await p('/archivos/' + photo)).status, 200, 'el padre sí la ve');

  r = await p(childPath, multipart({ _csrf: csrf, nombre: 'Leo', pub_nombre: 'on', pub_foto: 'on' }));
  assert.equal(r.status, 303);
  assert.match((await anon(pub)).text, /hello-photo/);
  assert.equal((await anon('/archivos/' + photo)).status, 200);

  await p(childPath, multipart({ _csrf: csrf, nombre: 'Leo', pub_foto: 'on', quitar_foto: '1' }));
  assert.equal((await anon('/archivos/' + photo)).status, 404, 'quitarla la borra');
});

test('especialistas: se registran en la página y el admin los aprueba', async () => {
  const s = client();
  const form = { name: 'Dra. Ruiz', specialty: 'Psicología', credential: '1234567', email: 'ruiz@example.com', password: 'contraseña-segura' };
  assert.equal((await s('/registro/especialista', { ...form, credential: '12' })).status, 400, 'cédula inválida');
  assert.equal((await signup(s, form, '/registro/especialista')).status, 303);
  assert.ok(mails.some((m) => m.to === 'admin@example.com' && /Dra\. Ruiz/.test(m.subject)), 'avisa al admin');
  assert.equal((await s('/inicio')).location, '/especialista/revision', 'espera la aprobación');
  assert.equal((await s('/especialistas/nuevo')).location, '/especialista/revision');
  assert.match((await s('/especialista/revision')).text, /1234567/);

  const parent = client();
  await signup(parent, { name: 'Papá', email: 'papa@example.com', password: 'contraseña-segura' });
  assert.equal((await parent('/admin/especialistas')).status, 403, 'solo el admin');

  const adm = client();
  await signup(adm, { name: 'Admin', email: 'admin@example.com', password: 'contraseña-segura' });
  let r = await adm('/admin/especialistas');
  assert.match(r.text, /Dra\. Ruiz/);
  assert.match((await adm('/inicio')).text, /1 solicitud/);
  const [{ id }] = await sql`SELECT id FROM users WHERE email = 'ruiz@example.com'`;
  r = await adm(`/admin/especialistas/${id}/aprobar`, { _csrf: csrfOf(r.text) });
  assert.equal(r.status, 303);
  assert.equal(mails.at(-1).to, 'ruiz@example.com');

  r = await s('/especialistas/nuevo');
  assert.equal(r.status, 200, 'aprobada, ya puede publicar');
  r = await s('/especialistas', { _csrf: csrfOf(r.text), title: 'Rutinas visuales', body: 'Consejos.' });
  assert.equal(r.status, 303);
  assert.match((await parent(r.location)).text, /Psicología · Cédula 1234567/);

  const x = client();
  await signup(x, { ...form, name: 'Falso', credential: '7654321', email: 'falso@example.com' }, '/registro/especialista');
  const [{ id: fid }] = await sql`SELECT id FROM users WHERE email = 'falso@example.com'`;
  r = await adm(`/admin/especialistas/${fid}/rechazar`, { _csrf: csrfOf((await adm('/admin/especialistas')).text) });
  assert.equal(r.status, 303);
  assert.equal((await sql`SELECT count(*)::int AS n FROM users WHERE id = ${fid}`)[0].n, 0, 'rechazar borra la cuenta');
  await sql`DELETE FROM rate_limits`;
});

test('admin: ve los niños registrados, quién los registró y descarga su QR', async () => {
  const p = client();
  await signup(p, { name: 'Mamá Sol', email: 'sol@example.com', password: 'contraseña-segura' });
  const csrf = csrfOf((await p('/ninos/nuevo')).text);
  await p('/ninos', { _csrf: csrf, nombre: 'Nico', consent: '1', detonantes: 'DATO-PRIVADO' });
  const [{ id }] = await sql`SELECT id FROM children WHERE data->>'nombre' = 'Nico'`;

  const adm = client();
  await adm('/entrar', { email: 'admin@example.com', password: 'contraseña-segura' });
  let r = await adm('/admin/ninos?q=sol');
  assert.equal(r.status, 200);
  assert.match(r.text, /Nico/);
  assert.match(r.text, /sol@example\.com/);
  assert.doesNotMatch(r.text, /DATO-PRIVADO/, 'lo privado sigue privado');
  assert.match(r.text, /<svg/);
  assert.match((await adm('/admin/ninos/imprimir?q=sol')).text, /Nico/);

  r = await adm(`/admin/ninos/${id}/qr.png`);
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.match(r.headers.get('content-disposition'), /attachment/);
  assert.equal((await adm(`/admin/ninos/${id}/qr.svg`)).headers.get('content-type'), 'image/svg+xml; charset=utf-8');
  assert.equal((await p('/admin/ninos')).status, 403, 'un padre no entra');
  assert.equal((await p(`/admin/ninos/${id}/qr.png`)).status, 403);
  await sql`DELETE FROM rate_limits`;
});
