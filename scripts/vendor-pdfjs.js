// Copies the PDF.js viewer files into public/vendor/pdfjs so they are served from our own domain
// (the CSP only allows our own scripts). Run after updating pdfjs-dist:  npm run vendor:pdfjs
import { cpSync, rmSync } from 'node:fs';

const from = new URL('../node_modules/pdfjs-dist/', import.meta.url);
const to = new URL('../public/vendor/pdfjs/', import.meta.url);
rmSync(to, { recursive: true, force: true });
// Legacy build: works on older iPhones and Androids too.
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) cpSync(new URL('legacy/build/' + f, from), new URL(f, to));
cpSync(new URL('standard_fonts/', from), new URL('standard_fonts/', to), { recursive: true }); // PDFs without embedded fonts
cpSync(new URL('LICENSE', from), new URL('LICENSE', to));
console.log('PDF.js copiado a public/vendor/pdfjs/');
