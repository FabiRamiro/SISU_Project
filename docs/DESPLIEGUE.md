# Desplegar SISU en Vercel y Supabase

## Puesta en marcha

### 1. Supabase (base de datos)

1. Crea un proyecto en [supabase.com](https://supabase.com) y guarda la contraseña de la base de datos.
2. En el proyecto: **Connect → Transaction pooler**. Copia esa cadena (puerto `6543`) y reemplaza `[YOUR-PASSWORD]`. Es tu `DATABASE_URL`.
3. Crea las tablas de una de estas dos formas:
   - En tu computadora: copia `.env.example` como `.env`, pon tu `DATABASE_URL` y corre `npm install` y `npm run db:setup`.
   - O pega el contenido de [db/schema.sql](../db/schema.sql) en **SQL Editor → Run**.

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

## Verificación de correo

Al crear una cuenta, SISU envía un enlace de confirmación (vale 24 horas). Hasta abrirlo, la persona solo ve la pantalla *Revisa tu correo*, donde puede reenviar el enlace o borrar la cuenta si escribió mal su correo. Las cuentas sin confirmar se liberan después de un día para que el correo se pueda volver a registrar. Las cuentas creadas con `npm run admin` y las que existían antes de esta función cuentan como verificadas.

**Sin SMTP configurado, en producción el registro muestra "no disponible"**, porque nadie podría confirmar su cuenta.

## Recuperar contraseña

En *Entrar → ¿Olvidaste tu contraseña?* el usuario recibe un enlace válido por 1 hora y de un solo uso. Al crear la contraseña nueva se cierran sus sesiones en todos los dispositivos. Con Gmail usa una [contraseña de aplicación](https://myaccount.google.com/apppasswords), no tu contraseña normal. Sin SMTP configurado, en producción la página dice que la opción no está disponible (nunca se escriben enlaces en los registros).

## Límites del plan gratuito

- **Supabase pausa los proyectos gratis tras 7 días sin actividad.** Mientras esté pausado, la placa no carga; se reactiva desde el panel de Supabase. Para placas en uso real, considera el plan Pro o revisar el proyecto cada semana.
- Supabase gratis: 500 MB de base de datos, de sobra para este proyecto.
- Vercel Hobby: solo para uso personal y no comercial (un proyecto universitario entra).
