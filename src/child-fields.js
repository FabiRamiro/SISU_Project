export const CONSENT_VERSION = '2026-11';
export const CONSENT_TEXT = 'Declaro que soy padre, madre o tutor legal del menor registrado en SISU y autorizo el tratamiento de la información proporcionada para la creación y funcionamiento de su perfil digital. Entiendo que yo decidiré qué información será visible mediante el código QR público de la placa y que dicha información podrá ser consultada por cualquier persona que escanee el código. Asimismo, podré solicitar la actualización, modificación o eliminación de la información conforme a los mecanismos establecidos por SISU.';

// Order here is the order on the form and on the public page.
export const FIELDS = [
  { key: 'nombre', label: 'Nombre o apodo', max: 80, line: true, hint: 'Como le gusta que le llamen.' },
  { key: 'como_ayudar', label: 'Cómo ayudarle', publicLabel: 'Cómo puedes ayudarme', max: 800,
    hint: 'Ej.: háblale con calma, dale espacio, ofrécele su objeto favorito.' },
  { key: 'comunicacion', label: 'Forma de comunicación', publicLabel: 'Cómo me comunico', max: 800,
    hint: 'Ej.: habla poco, usa pictogramas, entiende mejor frases cortas.' },
  { key: 'detonantes', label: 'Situaciones que pueden alterarle', publicLabel: 'Lo que me puede alterar', max: 800,
    hint: 'Ej.: ruidos fuertes, multitudes, que le toquen sin avisar.' },
  { key: 'sensibilidades', label: 'Sensibilidades', publicLabel: 'Mis sensibilidades', max: 800,
    hint: 'Luces, texturas, olores, sonidos…' },
  { key: 'alergias', label: 'Alergias', publicLabel: 'Mis alergias', max: 600,
    hint: 'Alimentos, medicamentos, picaduras…' },
  { key: 'salud', label: 'Condiciones médicas y medicamentos', publicLabel: 'Mi salud', max: 800 },
  { key: 'otros', label: 'Otros datos importantes', publicLabel: 'Más sobre mí', max: 1200 },
];

export const MAX_CONTACTS = 3;
export const PHONE = /^\+?[0-9 ()-]{7,20}$/;
export const telHref = (p) => 'tel:' + p.replace(/[^0-9+]/g, '');
