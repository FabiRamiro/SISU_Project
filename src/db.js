import postgres from 'postgres';
import { readFileSync } from 'node:fs';

const url = process.env.DATABASE_URL;
if (!url) {
  throw new Error('Falta DATABASE_URL: la cadena de conexión de Supabase (Connect → Transaction pooler, puerto 6543).');
}
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);

// Supabase's transaction pooler (the right choice on Vercel) doesn't support prepared statements.
// Every query uses the sql`...` tag, so values are always sent as parameters, never pasted into SQL.
export const sql = postgres(url, {
  prepare: false,
  ssl: local ? false : 'require',
  max: Number(process.env.DB_POOL_MAX || 3),
  idle_timeout: 20,
  connect_timeout: 10,
  onnotice: () => {}, // hides "already exists, skipping" from re-running the schema
});

export const setupSchema = () => sql.unsafe(readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
