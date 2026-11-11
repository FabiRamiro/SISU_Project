// Creates the tables in Supabase (safe to run again). Needs DATABASE_URL in .env.
import { sql, setupSchema } from '../src/db.js';

await setupSchema();
await sql.end();
console.log('Tablas listas en la base de datos.');
