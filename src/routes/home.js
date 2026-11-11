import { Router } from 'express';
import { html } from '../html.js';
import { page } from '../layout.js';
import { icons } from '../icons.js';
import { requireRole } from '../auth.js';

const r = Router();

const card = (href, tone, icon, title) => html`
  <a class="card-link ${tone}" href="${href}">
    <span class="card-icon">${icon}</span>
    <span class="card-title">${title}</span>
    ${icons.chevron}
  </a>`;

r.get('/', (req, res) => {
  if (req.user) return res.redirect('/inicio');
  res.send(page(req, {
    home: true,
    body: html`<section class="welcome">
      <p class="lead">Una placa con código QR para que quien acompañe a tu hija o hijo sepa cómo ayudarle. Tú decides qué se muestra y lo cambias cuando quieras.</p>
      <a class="btn" href="/entrar">Entrar</a>
      <a class="btn btn-secondary" href="/registro">Crear cuenta</a>
    </section>`,
  }));
});

// Destination of the parents' QR code: after sign-in it lands on the three sections.
r.get('/inicio', requireRole(), (req, res) => {
  const isAuthor = req.user.role === 'specialist';
  res.send(page(req, {
    home: true,
    title: 'Inicio',
    body: html`<h1 class="visually-hidden">Inicio</h1>
      <nav class="cards" aria-label="Secciones">
        ${isAuthor ? '' : card('/comunidad', 'tone-blue', icons.community, 'Comunidad de Padres SISU')}
        ${card('/especialistas', 'tone-mint', icons.specialist, 'Foro de Especialistas')}
        ${isAuthor ? '' : card('/ninos', 'tone-lav', icons.child, 'Información del Niño o Niña')}
      </nav>`,
  }));
});

export default r;
