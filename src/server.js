// Entry point. Vercel imports the default export (Express zero-config); locally it also listens on PORT.
import 'express'; // Vercel detects the Express entry point by this import
import { createApp } from './create-app.js';
import { mailConfigured } from './mail.js';

const { PORT = '3000', NODE_ENV, TRUST_PROXY, VERCEL } = process.env;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const secure = NODE_ENV === 'production';
if (secure && !BASE_URL.startsWith('https://')) {
  throw new Error('En producción BASE_URL debe empezar con https:// (es la dirección que llevan los QR).');
}

// Vercel puts one proxy hop in front of the app; it overwrites X-Forwarded-For with the real client IP.
const trustProxy = VERCEL ? 1 : TRUST_PROXY ? (Number.isNaN(Number(TRUST_PROXY)) ? TRUST_PROXY : Number(TRUST_PROXY)) : false;

const app = createApp({
  baseUrl: BASE_URL,
  secure,
  trustProxy,
  // In production without SMTP, password recovery shows a notice instead of printing links to logs.
  mailReady: mailConfigured || !secure,
  // The SISU account with this email (once confirmed) approves specialists from /admin/especialistas.
  adminEmail: process.env.ADMIN_EMAIL ?? '',
});

if (!VERCEL) app.listen(Number(PORT), () => console.log(`SISU escuchando en ${BASE_URL}`));

export default app;
