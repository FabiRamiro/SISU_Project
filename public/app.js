// Confirm destructive actions; close the menu when tapping outside it.
document.addEventListener('submit', (e) => {
  const msg = e.target.dataset.confirm;
  if (msg && !window.confirm(msg)) e.preventDefault();
});

// Edit forms: once something changes, the save bar sticks to the bottom and leaving asks first.
for (const form of document.querySelectorAll('form[data-track]')) {
  const status = form.querySelector('.savebar-status');
  const markDirty = () => {
    if (form.classList.contains('dirty')) return;
    form.classList.add('dirty');
    status.textContent = 'Cambios sin guardar';
  };
  form.addEventListener('input', markDirty);
  form.addEventListener('change', markDirty);
  form.addEventListener('submit', (e) => {
    if (e.defaultPrevented) return;
    form.classList.remove('dirty'); // don't warn on our own submit
    status.textContent = 'Guardando…';
  });
  window.addEventListener('beforeunload', (e) => { if (form.classList.contains('dirty')) { e.preventDefault(); e.returnValue = ''; } });
}

// File inputs: phone photos are often 3–8 MB and Vercel accepts ~4.5 MB per request,
// so big images are shrunk here first (the server re-encodes them anyway) and the total is checked before sending.
async function shrink(file) {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * s);
    canvas.height = Math.round(bmp.height * s);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file; // unreadable here (e.g. HEIC on some browsers): the server decides
  }
}
for (const input of document.querySelectorAll('input[type=file][data-max-total]')) {
  input.addEventListener('change', async () => {
    const files = [...input.files];
    if (window.DataTransfer && files.some((f) => f.type.startsWith('image/') && f.size > 1024 * 1024)) {
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(f.type.startsWith('image/') && f.size > 1024 * 1024 ? await shrink(f) : f);
      input.files = dt.files;
    }
    const total = [...input.files].reduce((sum, f) => sum + f.size, 0);
    const maxFiles = Number(input.dataset.maxFiles);
    input.setCustomValidity(input.files.length > maxFiles ? `Elige máximo ${maxFiles} archivos.`
      : total > Number(input.dataset.maxTotal) ? 'Los archivos pesan más de 4 MB en total. Quita alguno o elige otros más ligeros.' : '');
    input.reportValidity();
  });
}

// The PDF viewer (~2 MB with its worker) only loads on pages that show a PDF.
if (document.querySelector('[data-pdf]')) import('/pdf-viewer.js' + new URL(document.currentScript.src).search);

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-print]')) window.print();
  for (const d of document.querySelectorAll('details.menu[open]')) if (!d.contains(e.target)) d.open = false;
});
