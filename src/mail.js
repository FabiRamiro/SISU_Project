import nodemailer from 'nodemailer';

const { SMTP_HOST, SMTP_PORT = '587', SMTP_USER, SMTP_PASS, MAIL_FROM, NODE_ENV } = process.env;
export const mailConfigured = Boolean(SMTP_HOST);

const transport = mailConfigured && nodemailer.createTransport({
  host: SMTP_HOST,
  port: Number(SMTP_PORT),
  secure: SMTP_PORT === '465', // 587 uses STARTTLS
  requireTLS: SMTP_PORT !== '465',
  auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
});

// Plain-text emails only. Without SMTP in development the message is printed to the console;
// in production it refuses, so reset links never end up in logs.
export async function sendMail({ to, subject, text }) {
  if (!transport) {
    if (NODE_ENV === 'production') throw new Error('SMTP no configurado');
    console.log(`\n[correo de desarrollo] Para: ${to}\nAsunto: ${subject}\n\n${text}\n`);
    return;
  }
  await transport.sendMail({ from: MAIL_FROM || SMTP_USER, to, subject, text });
}
