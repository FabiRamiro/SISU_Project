import { html, raw, csrfField } from './html.js';
import { icons, logo } from './icons.js';

// Changes on every deploy, so browsers can keep styles.css and app.js cached for a long time (see vercel.json).
const V = (process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || Date.now().toString(36)).slice(0, 10);

// width: 'text' (readable column, default), 'narrow' (sign-in forms), 'wide' (grids and split views on tablets/PCs).
export function page(req, { title, body, back, home = false, publicPage = false, width = home ? 'wide' : 'text' }) {
  const u = req.user;
  // On tablets and PCs the sections sit in the header (like an iPad tab bar); on phones the cards and menu do that job.
  const member = u && u.verified && u.role !== 'pending';
  const sections = member ? [
    u.role !== 'specialist' && ['/comunidad', 'Comunidad'],
    ['/especialistas', 'Especialistas'],
    u.role !== 'specialist' && ['/ninos', 'Mis niños'],
  ].filter(Boolean) : [];
  const here = (href) => req.path === href || req.path.startsWith(href + '/');
  const topnav = sections.length ? html`<nav class="topnav" aria-label="Secciones">${sections.map(([href, label]) => html`
    <a href="${href}" ${here(href) ? raw('aria-current="page"') : ''}>${label}</a>`)}</nav>` : '';
  const menu = u ? html`
    <details class="menu">
      <summary aria-label="Abrir menú">${icons.menu}</summary>
      <nav class="menu-panel" aria-label="Menú">
        <p class="menu-user">${u.name}</p>
        ${u.verified && u.role !== 'pending' ? html`<a href="/inicio">Inicio</a><a href="/cuenta">Mi cuenta</a>` : ''}
        ${u.role === 'admin' ? html`<a href="/admin/ninos">Niños registrados</a><a href="/admin/especialistas">Solicitudes de especialistas</a>` : ''}
        <form method="post" action="/salir">${csrfField(req)}<button type="submit">Cerrar sesión</button></form>
      </nav>
    </details>` : '';

  const header = home
    ? html`<header class="hero">${logo}${menu}</header>`
    : html`<header class="nav">
        ${back ? html`<a class="back ${topnav ? 'compact-only' : ''}" href="${back.href}">${icons.chevronLeft}<span>${back.label}</span></a>` : ''}
        ${!back || topnav ? html`<a class="mini-logo ${back ? 'wide-only' : ''}" href="/">SISU</a>` : ''}
        ${topnav}${menu}</header>`;

  return '<!doctype html>' + html`<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
${publicPage ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
<title>${title ? `${title} · SISU` : 'SISU'}</title>
<link rel="stylesheet" href="/styles.css?v=${V}">
<script src="/app.js?v=${V}" defer></script>
</head>
<body>
<a class="skip" href="#main">Saltar al contenido</a>
<div class="wrap">${header}<main id="main" class="${width}">${body}</main></div>
</body>
</html>`;
}

export const notFound = (req, res, msg = 'No encontramos lo que buscas.') =>
  res.status(404).send(page(req, {
    title: 'No encontrado',
    back: req.user ? { href: '/inicio', label: 'Inicio' } : null,
    body: html`<h1>No encontrado</h1><p>${msg}</p>`,
  }));

export const forbidden = (req, res) =>
  res.status(403).send(page(req, {
    title: 'Sin acceso',
    back: { href: '/inicio', label: 'Inicio' },
    body: html`<h1>Sin acceso</h1><p>Tu cuenta no tiene permiso para ver esta sección.</p>`,
  }));
