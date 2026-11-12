# SISU

Plataforma web ligada a una placa con código QR para niñas y niños con TEA (nivel de apoyo 1 y 2).
Corre en **Vercel** (la app) y **Supabase** (la base de datos Postgres).

## Los dos QR

| QR | Dirección | Qué hace |
| --- | --- | --- |
| **Padres** (en *Mi cuenta*) | `BASE_URL/inicio` | Pide iniciar sesión (la sesión dura 30 días) y muestra las tres secciones: Comunidad de Padres, Foro de Especialistas e Información del Niño o Niña. |
| **Placa** (en el perfil de cada niño) | `BASE_URL/n/<id>` | Público. Muestra solo lo que el padre marcó con *Mostrar en la placa*. El `id` es aleatorio (128 bits), así que no se puede adivinar. Los cambios se ven al instante y no hace falta cambiar la placa. |

## Puesta en marcha

### 1. Supabase (base de datos)

1. Crea un proyecto en [supabase.com](https://supabase.com) y guarda la contraseña de la base de datos.
2. En el proyecto: **Connect → Transaction pooler**. Copia esa cadena (puerto `6543`) y reemplaza `[YOUR-PASSWORD]`. Es tu `DATABASE_URL`.
3. Crea las tablas de una de estas dos formas:
   - En tu computadora: copia `.env.example` como `.env`, pon tu `DATABASE_URL` y corre `npm install` y `npm run db:setup`.
   - O pega el contenido de [db/schema.sql](db/schema.sql) en **SQL Editor → Run**.

### 2. Vercel (la app)

1. Sube la carpeta a un repositorio de GitHub (el `.env` no se sube, está en `.gitignore`).
2. En [vercel.com/new](https://vercel.com/new) importa el repositorio. No hace falta configurar nada de compilación: Vercel detecta Express en `src/server.js`.
3. En **Settings → Environment Variables** agrega:
   - `DATABASE_URL`: la de Supabase.
   - `BASE_URL`: `https://tu-proyecto.vercel.app` (o tu dominio).
   - Para la recuperación de contraseña: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.
4. Despliega (**Redeploy** si agregaste las variables después).

**Importante:** `BASE_URL` es la dirección que llevan los QR impresos. Fíjala antes de imprimir placas. Si cambia, las placas ya impresas dejan de funcionar.

### 3. Especialistas verificados

1. En Vercel agrega la variable `ADMIN_EMAIL` con tu correo y haz Redeploy. La cuenta de SISU con ese correo (ya confirmado) es la administradora: puede moderar la comunidad y aprobar especialistas.
2. Los especialistas se registran en *Crear cuenta → Solicita una cuenta de especialista* con su especialidad y cédula. Tras confirmar su correo, esperan en la pantalla *Estamos revisando tu cédula*.
3. Te llega un correo por cada solicitud. En *Menú → Solicitudes de especialistas* busca la cédula en el [Registro Nacional de Profesionistas](https://www.cedulaprofesional.sep.gob.mx/) y presiona **Aprobar** o **Rechazar**. Al especialista le llega un correo con el resultado; rechazar borra su cuenta.

También puedes crear cuentas ya aprobadas desde tu computadora (con el `.env` apuntando a Supabase):

```bash
npm run admin -- especialista correo@ejemplo.com "Nombre Apellido" 1234567
```

## Imágenes y archivos

- En los dos foros cada publicación puede llevar hasta 4 imágenes (JPG, PNG, WebP, GIF) o PDF, que sumen 4 MB. Vercel no acepta más de 4.5 MB por envío; el navegador reduce las fotos grandes antes de subirlas.
- Cada niño puede tener una foto. Solo aparece en la placa si el padre activa *Mostrar en la placa*; si no, nadie más puede abrirla.
- Las imágenes se vuelven a codificar en el servidor: se les quita la ubicación GPS y otros datos ocultos, y un archivo que solo finge ser imagen se rechaza.
- Los archivos se guardan en la base de datos de Supabase (500 MB en el plan gratis). Si se llena, hay que moverlos a Supabase Storage.

## Desarrollo local

```bash
npm install
npm run local  # sin Supabase ni internet: http://localhost:3000, datos en .local-db/
npm start      # contra tu Supabase: usa la DATABASE_URL de tu .env
npm test       # usa un Postgres en memoria (PGlite); no toca Supabase
```

Con `npm run local` los correos de recuperación de contraseña aparecen en la consola: copia el enlace de ahí. Para empezar de cero, borra la carpeta `.local-db/`.

Para crear un especialista en modo local, con la app detenida (la base local acepta una sola conexión):

```bash
npm run local -- especialista correo@ejemplo.com "Nombre Apellido" 1234567
```

## Límites del plan gratuito

- **Supabase pausa los proyectos gratis tras 7 días sin actividad.** Mientras esté pausado, la placa no carga; se reactiva desde el panel de Supabase. Para placas en uso real, considera el plan Pro o revisar el proyecto cada semana.
- Supabase gratis: 500 MB de base de datos, de sobra para este proyecto.
- Vercel Hobby: solo para uso personal y no comercial (un proyecto universitario entra).

## Verificación de correo

Al crear una cuenta, SISU envía un enlace de confirmación (vale 24 horas). Hasta abrirlo, la persona solo ve la pantalla *Revisa tu correo*, donde puede reenviar el enlace o borrar la cuenta si escribió mal su correo. Las cuentas sin confirmar se liberan después de un día para que el correo se pueda volver a registrar. Las cuentas creadas con `npm run admin` y las que existían antes de esta función cuentan como verificadas.

**Sin SMTP configurado, en producción el registro muestra "no disponible"**, porque nadie podría confirmar su cuenta.

## Recuperar contraseña

En *Entrar → ¿Olvidaste tu contraseña?* el usuario recibe un enlace válido por 1 hora y de un solo uso. Al crear la contraseña nueva se cierran sus sesiones en todos los dispositivos. Con Gmail usa una [contraseña de aplicación](https://myaccount.google.com/apppasswords), no tu contraseña normal. Sin SMTP configurado, en producción la página dice que la opción no está disponible (nunca se escriben enlaces en los registros).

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
