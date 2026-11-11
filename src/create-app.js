import express from 'express';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import { loadSession, csrfGuard } from './auth.js';
import { page, notFound } from './layout.js';
import { html } from './html.js';
import { sendMail as defaultSendMail } from './mail.js';
import authRoutes from './routes/auth.js';
import homeRoutes from './routes/home.js';
import childRoutes from './routes/children.js';
import publicRoutes from './routes/public.js';
import forumRoutes from './routes/forum.js';
import articleRoutes from './routes/articles.js';
import accountRoutes from './routes/account.js';

export function createApp({ baseUrl, secure = false, trustProxy = false, sendMail = defaultSendMail, mailReady = true }) {
  const app = express();
  app.set('trust proxy', trustProxy);
  // new URL() drops stray spaces/line breaks pasted into BASE_URL, which would otherwise end up inside the printed QR.
  const base = new URL(baseUrl);
  Object.assign(app.locals, { baseUrl: base.href.replace(/\/$/, ''), origin: base.origin, secure, sendMail, mailReady });

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: secure ? [] : null,
      },
    },
    strictTransportSecurity: secure ? { maxAge: 31536000, includeSubDomains: true } : false,
    referrerPolicy: { policy: 'same-origin' },
  }));

  // Locally Express serves public/; on Vercel the CDN serves it before requests reach this app.
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url)), { maxAge: '1h' }));
  app.use(express.urlencoded({ extended: false, limit: '64kb', parameterLimit: 100 }));
  app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.use(loadSession);
  app.use(csrfGuard);

  app.use(authRoutes, homeRoutes, childRoutes, publicRoutes, forumRoutes, articleRoutes, accountRoutes);

  app.use((req, res) => notFound(req, res));
  app.use((err, req, res, next) => {
    console.error(err);
    if (res.headersSent) return next(err);
    res.status(err.status === 413 ? 413 : 500).send(page(req, {
      title: 'Error',
      back: { href: '/inicio', label: 'Inicio' },
      body: html`<h1>Algo salió mal</h1><p>No pudimos completar la acción. Inténtalo de nuevo en un momento.</p>`,
    }));
  });

  return app;
}
