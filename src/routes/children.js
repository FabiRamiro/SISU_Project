import { Router } from 'express';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { html, raw, csrfField, errorList, clean, fmtDate, idParam } from '../html.js';
import { page, notFound } from '../layout.js';
import { sql } from '../db.js';
import { requireRole, PARENT } from '../auth.js';
import { FIELDS, CONSENT_TEXT, CONSENT_VERSION, MAX_CONTACTS, PHONE } from '../child-fields.js';
import { readUploads, saveFiles, fileField } from '../files.js';

const r = Router();
const back = { href: '/ninos', label: 'Mis niños' };

export const publicUrl = (req, publicId) => `${req.app.locals.baseUrl}/n/${publicId}`;
export const qrSvg = (url) => QRCode.toString(url, {
  type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#000000', light: '#ffffff' },
});

function readForm(body) {
  const data = {};
  const visible = [];
  for (const f of FIELDS) {
    data[f.key] = clean(body[f.key], f.max);
    if (body['pub_' + f.key] === 'on') visible.push(f.key);
  }
  data.contactos = Array.from({ length: MAX_CONTACTS }, (_, i) => ({
    nombre: clean(body[`c${i}_nombre`], 60),
    relacion: clean(body[`c${i}_relacion`], 40),
    telefono: clean(body[`c${i}_tel`], 20),
  })).filter((c) => c.nombre || c.telefono);
  if (body.pub_contactos === 'on') visible.push('contactos');
  if (body.pub_foto === 'on') visible.push('foto');

  const errors = [];
  if (!data.nombre) errors.push('Escribe el nombre o apodo.');
  for (const c of data.contactos) {
    if (!PHONE.test(c.telefono)) errors.push(`Revisa el teléfono de ${c.nombre || 'un contacto'}: usa solo números, espacios, guiones y +.`);
  }
  return { data, visible, errors };
}

const sw = (name, on) => html`<label class="switch">
  <input type="checkbox" role="switch" name="${name}" ${on ? 'checked' : ''}>
  <span>Mostrar en la placa</span></label>`;

function childForm(req, { child, data = {}, visible = [], errors, consentAt, photo }) {
  const vis = new Set(visible);
  const contacts = data.contactos ?? [];
  const isNew = !child;
  const field = (f) => html`<div class="field">
    <label for="f-${f.key}">${f.label}</label>
    ${f.line
      ? html`<input id="f-${f.key}" name="${f.key}" maxlength="${f.max}" value="${data[f.key] ?? ''}" ${f.key === 'nombre' ? 'required' : ''} ${f.hint ? html`aria-describedby="h-${f.key}"` : ''}>`
      : html`<textarea id="f-${f.key}" name="${f.key}" rows="3" maxlength="${f.max}" ${f.hint ? html`aria-describedby="h-${f.key}"` : ''}>${data[f.key] ?? ''}</textarea>`}
    ${f.hint ? html`<p class="hint" id="h-${f.key}">${f.hint}</p>` : ''}
    ${sw('pub_' + f.key, vis.has(f.key))}
  </div>`;

  return html`
    ${errorList(errors)}
    <form method="post" action="${isNew ? '/ninos' : `/ninos/${child.id}`}" class="form${errors?.length && !isNew ? ' dirty' : ''}" ${isNew ? '' : 'data-track'} enctype="multipart/form-data">
      ${csrfField(req)}
      <p class="lead">Activa <strong>Mostrar en la placa</strong> solo en lo que quieras que vea quien escanee el QR. Lo demás queda privado.</p>

      <h2 class="group-title">Datos</h2>
      <div class="group">${field(FIELDS[0])}
        <div class="field photo-field">
          ${photo ? html`<img class="photo-thumb" src="/archivos/${photo}?mini=1" alt="Foto actual">` : ''}
          ${fileField({ id: 'foto', name: 'foto', label: photo ? 'Cambiar foto' : 'Foto (opcional)', pdf: false, multiple: false })}
          ${photo ? html`<label class="check"><input type="checkbox" name="quitar_foto" value="1"><span>Quitar la foto</span></label>` : ''}
          <p class="hint">Ayuda a reconocerle si se pierde. Si la muestras en la placa, cualquiera que escanee el QR la verá.</p>
          ${sw('pub_foto', vis.has('foto'))}
        </div>
      </div>

      <h2 class="group-title">Contactos de emergencia</h2>
      <div class="group">
        ${Array.from({ length: MAX_CONTACTS }, (_, i) => {
          const c = contacts[i] ?? {};
          return html`<fieldset class="field contact">
            <legend>Contacto ${i + 1}${i === 0 ? '' : ' (opcional)'}</legend>
            <div class="row">
              <div><label for="c${i}n">Nombre</label><input id="c${i}n" name="c${i}_nombre" maxlength="60" autocomplete="off" value="${c.nombre ?? ''}"></div>
              <div><label for="c${i}r">Parentesco</label><input id="c${i}r" name="c${i}_relacion" maxlength="40" placeholder="Mamá, papá, tía…" value="${c.relacion ?? ''}"></div>
            </div>
            <label for="c${i}t">Teléfono</label>
            <input id="c${i}t" name="c${i}_tel" type="tel" inputmode="tel" maxlength="20" autocomplete="off" value="${c.telefono ?? ''}">
          </fieldset>`;
        })}
        <div class="field">${sw('pub_contactos', vis.has('contactos'))}</div>
      </div>

      <h2 class="group-title">Cómo es y cómo ayudarle</h2>
      <div class="group">${FIELDS.slice(1).map(field)}</div>

      ${isNew
        ? html`<section class="consent" aria-labelledby="consent-t">
            <h2 id="consent-t">Aviso de privacidad</h2>
            <p>${CONSENT_TEXT}</p>
            <label class="check"><input type="checkbox" name="consent" value="1" required>
              <span>He leído y acepto el aviso de privacidad</span></label>
          </section>`
        : html`<p class="hint center">Aviso de privacidad aceptado el ${fmtDate(consentAt)}.</p>`}

      ${isNew
        ? html`<button class="btn" type="submit">Guardar información</button>`
        : html`<div class="savebar">
            <p class="savebar-status" role="status">${errors?.length ? 'Cambios sin guardar' : ''}</p>
            <button class="btn" type="submit">Guardar cambios</button>
          </div>`}
    </form>`;
}

const owned = async (req) => {
  const [child] = await sql`SELECT * FROM children WHERE id = ${idParam(req.params.id)} AND parent_id = ${req.user.id}`;
  return child;
};

r.get('/ninos', requireRole(...PARENT), async (req, res) => {
  const kids = await sql`SELECT id, data->>'nombre' AS nombre, updated_at FROM children
    WHERE parent_id = ${req.user.id} ORDER BY id`;
  res.send(page(req, {
    title: 'Información del Niño o Niña',
    back: { href: '/inicio', label: 'Inicio' },
    body: html`<h1>Información del Niño o Niña</h1>
      ${kids.length
        ? html`<ul class="group list">${kids.map((k) => html`<li><a class="row-link" href="/ninos/${k.id}">
            <span><strong>${k.nombre}</strong><span class="meta">Actualizado el ${fmtDate(k.updated_at)}</span></span>
            <span class="chev-wrap" aria-hidden="true">›</span></a></li>`)}</ul>
          <a class="btn btn-secondary" href="/ninos/nuevo">Registrar a otro niño o niña</a>`
        : html`<div class="empty"><p>Aún no registras a tu hija o hijo. Su información aparecerá aquí y en su placa.</p>
          <a class="btn" href="/ninos/nuevo">Registrar información</a></div>`}`,
  }));
});

r.get('/ninos/nuevo', requireRole(...PARENT), (req, res) => {
  res.send(page(req, { title: 'Registrar información', back, body: html`<h1>Registrar información</h1>${childForm(req, {})}` }));
});

// The child's photo: one per child, small, and only public while "Mostrar en la placa" is on.
const readPhoto = (req) => readUploads(req, 'foto', { maxSide: 800, pdf: false });
async function savePhoto(tx, req, childId, files) {
  if (files.length || req.body.quitar_foto === '1') await tx`DELETE FROM files WHERE child_id = ${childId}`;
  await saveFiles(tx, files.slice(0, 1), req.user.id, { child_id: childId });
}

r.post('/ninos', requireRole(...PARENT), async (req, res) => {
  const { data, visible, errors } = readForm(req.body);
  const photo = await readPhoto(req);
  errors.push(...photo.errors);
  if (req.body.consent !== '1') errors.push('Para guardar, acepta el aviso de privacidad.');
  if (errors.length) {
    return res.status(400).send(page(req, {
      title: 'Registrar información', back, body: html`<h1>Registrar información</h1>${childForm(req, { data, visible, errors })}`,
    }));
  }
  const child = await sql.begin(async (tx) => {
    const [c] = await tx`INSERT INTO children (parent_id, public_id, data, visible, consent_at, consent_version)
      VALUES (${req.user.id}, ${crypto.randomBytes(16).toString('base64url')}, ${sql.json(data)}, ${sql.json(visible)}, now(), ${CONSENT_VERSION})
      RETURNING id`;
    await savePhoto(tx, req, c.id, photo.files);
    return c;
  });
  res.redirect(303, `/ninos/${child.id}?guardado=1`);
});

async function detail(req, res, { data, visible, errors, status = 200 }) {
  const child = await owned(req);
  if (!child) return notFound(req, res);
  const url = publicUrl(req, child.public_id);
  data ??= child.data;
  visible ??= child.visible;
  const [photo] = await sql`SELECT public_id FROM files WHERE child_id = ${child.id}`;
  res.status(status).send(page(req, {
    title: data.nombre || 'Perfil', back, width: 'wide',
    body: html`<h1>${data.nombre}</h1>
      ${req.query.guardado ? html`<p class="notice" role="status">Guardado. La placa ya muestra esta información.</p>` : ''}
      <div class="split"><aside class="split-side">
      <section class="group plate" aria-labelledby="plate-t">
        <h2 id="plate-t">Código QR de la placa</h2>
        <div class="qr">${raw(await qrSvg(url))}</div>
        <p class="hint">Este código es público: cualquiera que lo escanee verá solo lo marcado con <strong>Mostrar en la placa</strong>. Los cambios se reflejan al instante, sin cambiar la placa.</p>
        <div class="actions">
          <a class="btn btn-secondary" href="/n/${child.public_id}" target="_blank" rel="noopener">Ver lo que ve el público</a>
          <a class="btn btn-secondary" href="/ninos/${child.id}/qr.svg" download>Descargar QR</a>
        </div>
      </section></aside>
      <div class="split-main">
      ${childForm(req, { child, data, visible, errors, consentAt: child.consent_at, photo: photo?.public_id })}
      <form method="post" action="/ninos/${child.id}/eliminar" class="danger-zone" data-confirm="¿Eliminar el perfil de ${data.nombre}? La placa dejará de mostrar información. Esta acción no se puede deshacer.">
        ${csrfField(req)}
        <button class="btn btn-danger" type="submit">Eliminar perfil</button>
      </form></div></div>`,
  }));
}

r.get('/ninos/:id', requireRole(...PARENT), (req, res) => detail(req, res, {}));

r.post('/ninos/:id', requireRole(...PARENT), async (req, res) => {
  const child = await owned(req);
  if (!child) return notFound(req, res);
  const { data, visible, errors } = readForm(req.body);
  const photo = await readPhoto(req);
  errors.push(...photo.errors);
  if (errors.length) return detail(req, res, { data, visible, errors, status: 400 });
  await sql.begin(async (tx) => {
    await tx`UPDATE children SET data = ${sql.json(data)}, visible = ${sql.json(visible)}, updated_at = now()
      WHERE id = ${child.id} AND parent_id = ${req.user.id}`;
    await savePhoto(tx, req, child.id, photo.files);
  });
  res.redirect(303, `/ninos/${child.id}?guardado=1`);
});

r.post('/ninos/:id/eliminar', requireRole(...PARENT), async (req, res) => {
  await sql`DELETE FROM children WHERE id = ${idParam(req.params.id)} AND parent_id = ${req.user.id}`;
  res.redirect(303, '/ninos');
});

r.get('/ninos/:id/qr.svg', requireRole(...PARENT), async (req, res) => {
  const child = await owned(req);
  if (!child) return notFound(req, res);
  res.type('image/svg+xml').attachment(`sisu-placa-${child.id}.svg`).send(await qrSvg(publicUrl(req, child.public_id)));
});

export default r;
