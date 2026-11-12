// Creates verified specialist or admin accounts. Specialists can't self-register:
// verify their professional license (cédula) first, then run:
//   npm run admin -- especialista correo@ejemplo.com "Nombre Apellido" 1234567
//   npm run admin -- admin correo@ejemplo.com "Nombre Apellido"
import crypto from 'node:crypto';
import { sql } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

const [kind, email, name, credential] = process.argv.slice(2);
const role = { especialista: 'specialist', admin: 'admin' }[kind];
if (!role || !email || !name || (role === 'specialist' && !credential)) {
  console.error('Uso: npm run admin -- especialista <correo> "<nombre>" <cédula>\n     npm run admin -- admin <correo> "<nombre>"');
  process.exit(1);
}

const password = crypto.randomBytes(12).toString('base64url');
const [user] = await sql`INSERT INTO users (email, name, password_hash, role, credential, email_verified_at, approved_at)
  VALUES (${email.toLowerCase()}, ${name}, ${await hashPassword(password)}, ${role}, ${credential ?? null}, now(), now())
  ON CONFLICT (email) DO NOTHING RETURNING id`;
await sql.end();
if (!user) {
  console.error('Ya existe una cuenta con ese correo.');
  process.exit(1);
}
console.log(`Cuenta creada (${role}). Contraseña temporal, entrégala por un canal seguro: ${password}`);
