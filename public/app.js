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

document.addEventListener('click', (e) => {
  for (const d of document.querySelectorAll('details.menu[open]')) if (!d.contains(e.target)) d.open = false;
});
