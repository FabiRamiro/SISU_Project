// Draws PDFs into the page with PDF.js (the browser's own viewer can't be embedded on Android,
// and iPhone shows only the first page). Each [data-pdf] box renders when it scrolls into view:
// data-pages="1" → first page as a preview (forum list), "all" → every page (the post).
import * as pdfjs from '/vendor/pdfjs/pdf.min.mjs';

pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
const MAX_PAGES = 40; // more than this, download it

async function render(box) {
  const pagesEl = box.querySelector('.pdf-pages');
  const status = box.closest('.pdf').querySelector('.pdf-status');
  try {
    const doc = await pdfjs.getDocument({
      url: box.dataset.pdf,
      isEvalSupported: false, // keeps the CSP strict (no eval)
      standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
    }).promise;
    const count = box.dataset.pages === 'all' ? Math.min(doc.numPages, MAX_PAGES) : 1;
    for (let i = 1; i <= count; i++) {
      const page = await doc.getPage(i);
      const fit = (pagesEl.clientWidth || 600) / page.getViewport({ scale: 1 }).width;
      const viewport = page.getViewport({ scale: fit * Math.min(window.devicePixelRatio || 1, 2) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      pagesEl.append(canvas);
      await page.render({ canvas, viewport }).promise;
      if (i === 1) box.classList.add('ready');
    }
    const label = doc.numPages === 1 ? '1 página' : `${doc.numPages} páginas`;
    status.textContent = box.dataset.pages === 'all' && doc.numPages > MAX_PAGES
      ? `Se muestran las primeras ${MAX_PAGES} de ${doc.numPages} páginas. Descárgalo para verlo completo.` : label;
  } catch {
    box.classList.add('failed');
    status.textContent = 'No pudimos mostrar la vista previa. Puedes descargarlo.';
  }
}

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    render(e.target);
  }
}, { rootMargin: '300px' });
for (const box of document.querySelectorAll('[data-pdf]')) seen.observe(box);
