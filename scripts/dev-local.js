// Runs SISU fully offline: an embedded Postgres (PGlite) stored in .local-db/, no Supabase needed.
// Emails (password recovery) are printed to this console.
//   npm run local                                  → starts the app
//   npm run local -- especialista <correo> "<nombre>" <cédula>   → creates an account (app stopped)
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const port = Number(process.env.LOCAL_DB_PORT || 54329);
const pg = await PGlite.create({ dataDir: './.local-db' });
const pgServer = new PGLiteSocketServer({ db: pg, port, host: '127.0.0.1' });
await pgServer.start();

process.env.DATABASE_URL = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
process.env.DB_POOL_MAX = '1'; // PGlite serves one connection
delete process.env.NODE_ENV; // local mode: plain http cookies, emails to console

const { setupSchema } = await import('../src/db.js');
await setupSchema();

if (process.argv.length > 2) {
  await import(process.argv[2] === 'articulos' ? './seed-articles.js' : './admin.js'); // same arguments as `npm run admin`
  await pgServer.stop();
  await pg.close();
  process.exit(0);
}

await import('../src/server.js');
console.log('Base de datos local en .local-db/ (bórrala para empezar de cero).');
