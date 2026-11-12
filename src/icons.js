import { raw } from './html.js';

// Colors come from CSS classes so the icons follow light and dark mode.
const spark = '<g class="spark"><path d="M78 6l-4 8"/><path d="M90 14l-8 4"/></g>';

export const icons = {
  community: raw(`<svg class="ic" viewBox="0 0 96 76" aria-hidden="true">${spark}
    <circle class="c3" cx="74" cy="36" r="9"/><path class="c3" d="M58 72c0-12 7-19 16-19s16 7 16 19z"/>
    <circle class="c1" cx="22" cy="36" r="9"/><path class="c1" d="M6 72c0-12 7-19 16-19s16 7 16 19z"/>
    <circle class="c2" cx="48" cy="30" r="12"/><path class="c2" d="M26 72c0-16 10-25 22-25s22 9 22 25z"/></svg>`),
  specialist: raw(`<svg class="ic" viewBox="0 0 96 76" aria-hidden="true">${spark}
    <path class="hair" d="M18 44c-4-24 6-36 22-36s26 12 22 36z"/>
    <circle class="skin" cx="40" cy="30" r="13"/>
    <path class="coat" d="M12 74c0-15 12-25 28-25s28 10 28 25z"/>
    <path class="c1" d="M36 50l4 12 4-12z"/>
    <circle class="c1" cx="72" cy="54" r="16"/>
    <text class="on-c1" x="72" y="61" text-anchor="middle" font-size="20" font-weight="700">Ψ</text></svg>`),
  child: raw(`<svg class="ic" viewBox="0 0 96 76" aria-hidden="true">${spark}
    <circle class="skin" cx="44" cy="42" r="27"/>
    <path class="hair" d="M17 40c0-20 12-30 28-30 15 0 26 9 26 25-9-2-17-8-21-15-7 9-19 17-33 20z"/>
    <circle class="eye" cx="35" cy="46" r="2.8"/><circle class="eye" cx="54" cy="46" r="2.8"/>
    <path class="smile" d="M36 56q9 8 18 0"/></svg>`),
  mail: raw(`<svg class="ic" viewBox="0 0 96 76" aria-hidden="true">${spark}
    <rect class="c2" x="8" y="16" width="72" height="52" rx="10"/><path class="flap" d="M14 24l30 22 30-22"/></svg>`),
  mailOk: raw(`<svg class="ic" viewBox="0 0 96 76" aria-hidden="true">${spark}
    <rect class="c2" x="8" y="16" width="72" height="52" rx="10"/><path class="flap" d="M14 24l30 22 30-22"/>
    <circle class="c3" cx="76" cy="56" r="17"/><path class="flap" d="M68 56l6 6 10-11"/></svg>`),
  doc: raw('<svg class="doc-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h8l5 5v13a2 2 0 01-2 2H6a2 2 0 01-2-2V4a2 2 0 012-2zm7 1.5V8h4.5"/></svg>'),
  chevron: raw('<svg class="chev" viewBox="0 0 12 20" aria-hidden="true"><path d="M2 2l8 8-8 8"/></svg>'),
  chevronLeft: raw('<svg class="chev" viewBox="0 0 12 20" aria-hidden="true"><path d="M10 2L2 10l8 8"/></svg>'),
  menu: raw('<svg class="menu-ic" viewBox="0 0 28 22" aria-hidden="true"><path d="M2 3h24M2 11h24M2 19h24"/></svg>'),
  phone: raw('<svg class="phone-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 10.8a15.1 15.1 0 006.6 6.6l2.2-2.2a1 1 0 011-.25 11.4 11.4 0 003.6.57 1 1 0 011 1V20a1 1 0 01-1 1A17 17 0 013 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.25.2 2.45.57 3.57a1 1 0 01-.25 1z"/></svg>'),
};

export const logo = raw(`<a class="logo" href="/inicio" aria-label="SISU, ir al inicio">
  <span class="logo-word" aria-hidden="true">SISU</span>
  <span class="tagline">Un mundo que se adapta contigo.</span>
  <svg class="swoosh" viewBox="0 0 200 14" aria-hidden="true"><path d="M6 10Q100 1 194 10"/></svg></a>`);
