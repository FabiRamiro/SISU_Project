import { Router } from 'express';
import { html, fmtDate } from '../html.js';
import { page, notFound } from '../layout.js';
import { icons } from '../icons.js';
import { sql } from '../db.js';
import { limiter } from '../rate-limit.js';
import { FIELDS, telHref } from '../child-fields.js';

const r = Router();
// Slows down anyone trying to guess plate IDs.
const plateLimiter = limiter('plate', { windowMs: 60 * 1000, limit: 60 });

// Destination of the plate QR. Shows only what the parent marked visible.
r.get('/n/:pid', plateLimiter, async (req, res) => {
  res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
  const pid = req.params.pid;
  const [row] = /^[A-Za-z0-9_-]{22}$/.test(pid)
    ? await sql`SELECT c.data, c.visible, c.updated_at, f.public_id AS photo
        FROM children c LEFT JOIN files f ON f.child_id = c.id WHERE c.public_id = ${pid} LIMIT 1`
    : [];
  if (!row) return notFound(req, res, 'Esta placa no está registrada o su perfil fue eliminado.');

  const d = row.data;
  const vis = new Set(row.visible);
  const name = vis.has('nombre') && d.nombre;
  const contacts = vis.has('contactos') ? d.contactos : [];
  const photo = vis.has('foto') && row.photo;
  const sections = FIELDS.filter((f) => f.publicLabel && vis.has(f.key) && d[f.key]);

  res.send(page(req, {
    publicPage: true,
    title: name ? `Hola, soy ${name}` : 'Hola',
    body: html`
      <section class="hello${photo ? ' has-photo' : ''}">
        ${photo ? html`<img class="hello-photo" src="/archivos/${photo}?mini=1" alt="${name ? `Foto de ${name}` : 'Foto'}">` : ''}
        <h1><span class="hello-kicker">Hola${name ? ', soy' : ''}</span>${name ? html`<span class="hello-name">${name}</span>` : ''}</h1>
        <p>Si me encontraste o necesito ayuda, esto es lo que mi familia quiere que sepas.</p>
      </section>
      ${contacts.length ? html`<section aria-labelledby="call-t">
        <h2 id="call-t" class="group-title">Llama a mi familia</h2>
        ${contacts.map((c) => html`<a class="call" href="${telHref(c.telefono)}">
          ${icons.phone}
          <span><strong>${c.nombre || 'Contacto'}</strong>${c.relacion ? html` · ${c.relacion}` : ''}
          <span class="call-num">${c.telefono}</span></span></a>`)}
      </section>` : ''}
      ${sections.map((f) => html`<section class="group info" aria-labelledby="s-${f.key}">
        <h2 id="s-${f.key}">${f.publicLabel}</h2><p class="pre">${d[f.key]}</p></section>`)}
      ${!contacts.length && !sections.length ? html`<p class="empty">Mi familia aún no ha compartido información en esta placa.</p>` : ''}
      <p class="hint center">Información actualizada el ${fmtDate(row.updated_at)} · SISU</p>`,
  }));
});

export default r;
