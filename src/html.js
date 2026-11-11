// Every interpolated value is HTML-escaped unless it is already a Safe fragment.
class Safe {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const render = (v) =>
  v == null || v === false ? ''
    : v instanceof Safe ? v.s
      : Array.isArray(v) ? v.map(render).join('')
        : String(v).replace(/[&<>"']/g, (c) => ESC[c]);

export const html = (strings, ...vals) =>
  new Safe(strings.reduce((out, s, i) => out + s + (i < vals.length ? render(vals[i]) : ''), ''));

// Only for markup we generate ourselves (icons, QR SVG). Never for user input.
export const raw = (s) => new Safe(s);

export const csrfField = (req) => html`<input type="hidden" name="_csrf" value="${req.csrf}">`;

export const errorList = (errors) => errors?.length
  ? html`<div class="alert" role="alert"><ul>${errors.map((e) => html`<li>${e}</li>`)}</ul></div>`
  : '';

export const fmtDate = (d) => new Date(d)
  .toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' });

// Trims and caps user text; the matching maxlength is set on every input.
export const clean = (v, max) => String(v ?? '').trim().slice(0, max);

// Route ids → a valid Postgres integer, or 0 (which matches nothing).
export const idParam = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0;
};
