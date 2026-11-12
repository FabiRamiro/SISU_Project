import { html, raw, csrfField } from './html.js';
import { icons, logo } from './icons.js';

export function page(req, { title, body, back, home = false, publicPage = false }) {
  const u = req.user;
  const menu = u ? html`
    <details class="menu">
      <summary aria-label="Abrir menú">${icons.menu}</summary>
      <nav class="menu-panel" aria-label="Menú">
        <p class="menu-user">${u.name}</p>
        ${u.verified && u.role !== 'pending' ? html`<a href="/inicio">Inicio</a><a href="/cuenta">Mi cuenta</a>` : ''}
        ${u.role === 'admin' ? html`<a href="/admin/especialistas">Solicitudes de especialistas</a>` : ''}
        <form method="post" action="/salir">${csrfField(req)}<button type="submit">Cerrar sesión</button></form>
      </nav>
    </details>` : '';

  const header = home
    ? html`<header class="hero">${logo}${menu}</header>`
    : html`<header class="nav">
        ${back
          ? html`<a class="back" href="${back.href}">${icons.chevronLeft}<span>${back.label}</span></a>`
          : html`<a class="mini-logo" href="/">SISU</a>`}
        ${menu}</header>`;

  return '<!doctype html>' + html`<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="light dark">
${publicPage ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
<title>${title ? `${title} · SISU` : 'SISU'}</title>
<link rel="stylesheet" href="/styles.css">
<script src="/app.js" defer></script>
</head>
<body>
<a class="skip" href="#main">Saltar al contenido</a>
<div class="wrap">${header}<main id="main">${body}</main></div>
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
