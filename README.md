# SISU

Placa con código QR para niñas y niños con TEA. Quien la escanea ve cómo ayudar y a quién llamar; la familia decide qué se muestra y puede cambiarlo sin reemplazar la placa. Incluye una comunidad para padres y un foro de especialistas verificados.

| Lo que ve quien escanea | Lo que administra la familia | Comunidad de padres |
| --- | --- | --- |
| ![Perfil público de la placa con contacto y formas de ayudar](docs/sisu-placa.png) | ![Pantalla de la familia con el QR de la placa](docs/sisu-perfil.png) | ![Listado de publicaciones de la comunidad](docs/sisu-comunidad.png) |

*Capturas del modo local con datos ficticios.*

## Qué hace

- **Placa pública** (`/n/<id>`): muestra solo los campos que la familia marcó, sin pedir cuenta. El `id` es aleatorio, de 128 bits.
- **Portal de la familia:** perfiles de los niños, contactos de emergencia, foto opcional y descarga del QR.
- **Comunidad y foro:** publicaciones con imágenes y PDF. Los especialistas se registran con su cédula y un administrador los aprueba.
- **Cuentas:** confirmación de correo, recuperación de contraseña y eliminación completa de los datos.

## Tecnología

Node.js 24 · Express 5 · PostgreSQL (Supabase) · HTML renderizado en el servidor, CSS y JavaScript sin framework · Vercel

## Decisiones técnicas

- **HTML desde el servidor.** Son formularios y lectura en el celular: no hace falta un framework de cliente.
- **Límite de intentos en PostgreSQL.** En Vercel cada instancia tiene su propia memoria; un contador en memoria no serviría entre instancias.
- **Archivos en la base de datos.** Evita otro servicio mientras el volumen sea pequeño. El límite es de 500 MB en el plan gratuito; después conviene pasar a Supabase Storage.
- **Pruebas con PostgreSQL embebido (PGlite).** Usan SQL real sin depender de una cuenta ni de internet.

## Seguridad

- Contraseñas con scrypt y sal; el login tarda lo mismo aunque el correo no exista.
- Sesiones con token aleatorio, guardado solo como hash. Cookie `HttpOnly`, `SameSite=Lax`, `Secure` y prefijo `__Host-` en producción.
- CSRF: token por sesión en cada formulario, más verificación de `Origin` / `Sec-Fetch-Site`.
- Cabeceras con Helmet. La CSP no permite scripts ni estilos en línea, y HSTS se activa en producción.
- Todo el texto del usuario se escapa al mostrarse (`src/html.js`). Las consultas SQL usan parámetros (`sql` de la librería `postgres`).
- **RLS activado en todas las tablas sin políticas:** la API pública de Supabase no puede leer nada; solo el servidor, conectado como `postgres`.
- Autorización en cada ruta: cada padre solo ve y edita a sus niños; los padres solo leen el foro de especialistas.
- Límite de intentos en login, registro, recuperación de contraseña y página pública, guardado en Postgres para que funcione con varias instancias de Vercel.
- Recuperación de contraseña: el enlace se guarda solo como hash, vence en 1 hora y sirve una sola vez. La respuesta es igual exista o no la cuenta.
- Página pública con `noindex`, `no-referrer` y `no-store`.
- Aviso de privacidad obligatorio al registrar a un niño. Se guardan la fecha y la versión aceptadas. El padre puede eliminar el perfil o toda su cuenta (borrado en cascada).

## Probarlo en tu computadora

Requiere Node.js 24. No necesita Supabase ni configuración:

```bash
npm install
npm run local   # http://localhost:3000, datos en .local-db/
npm test
```

En modo local los correos de confirmación y recuperación aparecen en la consola: copia el enlace de ahí. Para empezar de cero, borra `.local-db/`.

Para crear un especialista ya aprobado, con la app detenida:

```bash
npm run local -- especialista correo@ejemplo.com "Nombre Apellido" 1234567
```

Para publicarlo, sigue [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

## Estructura

| Carpeta | Contenido |
| --- | --- |
| `src/routes/` | Rutas por sección: cuentas, niños, foros, administración y placa pública |
| `src/` | Sesiones, archivos, correo, límites de intentos y plantillas HTML |
| `db/` | Esquema SQL y artículos iniciales |
| `test/` | Pruebas de los flujos completos por HTTP |
