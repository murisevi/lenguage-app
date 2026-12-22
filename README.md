<img src="assets/icon.svg" width="64" height="64" alt="">

# Klang · Sistema de aprendizaje de idiomas

Sistema multi-idioma *local-first* (PWA para iPhone y escritorio) basado en evidencia científica de adquisición de segundas lenguas (SLA), empezando por **danés (`da-DK`) desde nivel A0**.

## Documentación

- [docs/ESTADO.md](docs/ESTADO.md) — Estado verificable del proyecto, benchmark y siguientes hitos.
- [docs/01-arquitectura-y-stack.md](docs/01-arquitectura-y-stack.md) — Stack óptimo, Grafo de Conocimiento, Event Sourcing + FSRS-6/7 y contrato de `LanguagePack`.
- [docs/02-plan-de-implementacion.md](docs/02-plan-de-implementacion.md) — Currículo A0, pruebas de Fase 0 y hoja de ruta por fases.
- [docs/03-investigacion-de-mejoras.md](docs/03-investigacion-de-mejoras.md) — Investigación de mejoras y anexo con lo implementado.

## Arrancar en local

```bash
# Instalar dependencias
bun install

# Arrancar API de sincronización (SQLite local por defecto) + PWA Web en paralelo
bun run dev
```

- **Web (PWA):** `http://localhost:5173` (accesible desde tu iPhone en la misma Wi-Fi vía IP local)
- **API de sync y feedback:** `http://localhost:8787/api/health`

## Audio danés

Los cinco diálogos A0, el vocabulario y los números del 0 al 99 traen archivos MP3 generados localmente con Supertonic 3. Se descargan al instalar la caché de la PWA de producción y se pueden reproducir sin conexión después. Para los textos importados sin archivo de audio, el lector ofrece la voz danesa del dispositivo.

El ejercicio de *stød* usa una grabación humana de «hun / hund». En Oído se indican los contrastes que aún necesitan grabaciones. [Créditos y licencia](apps/web/public/audio/da/creditos.txt)

## Laboratorio de escucha

- **Oído** prioriza contrastes nuevos, con menos aciertos o con respuestas más lentas cuando coinciden los aciertos. La práctica alterna las voces nativas disponibles y registra el resultado y el tiempo de respuesta.
- **Dictado** permite completar un hueco o transcribir la frase entera, con 12 frases A0 y progreso guardado. **Números, horas y precios** usa los MP3 del paquete para practicar con cifras, horas del reloj y coronas danesas con céntimos.
- **Lector → Shadowing** repite la frase seleccionada en bucle y permite comparar el modelo con una toma del micrófono. Cada frase A0 incluye dos audios sintéticos, de ritmo normal y cuidado. La toma se conserva mientras practicas esa frase.

El estado de las pruebas, el banco nativo y la medición de dos semanas están en [docs/ESTADO.md](docs/ESTADO.md#fase-2--laboratorio-de-oído-y-shadowing).

## Escritura, tutor e importación

- **Escritura.** Sesión y Lector corrigen al momento las respuestas en danés: forma corregida, explicación breve en español, nota gramatical y palabras para reforzar, que se añaden al repaso solo si lo pides. Sin conexión, la respuesta queda guardada y se corrige sola al reconectar. Progreso muestra el historial.
- **Tutor.** En el Lector, al tocar una palabra, **¿Por qué aquí dice…?** explica esa forma dentro de su frase.
- **Importar danés real.** Desde Biblioteca puedes pegar un texto, traer un artículo por URL o subir un audio con su transcripción. Antes de guardar verás qué porcentaje de palabras conoces. Las palabras nuevas aparecen subrayadas con puntos y puedes guardarles tu propio significado. En los audios, **Ajustar tiempos** marca el inicio de cada frase mientras escuchas.

Sin clave de IA, la corrección y el tutor usan reglas locales (orden V2, en/et, presente, æ/ø/å y las notas gramaticales del paquete). Detalles y pendientes en [docs/ESTADO.md](docs/ESTADO.md#fase-3--producción-con-feedback-y-contenido-real).

### Velocidad de escucha

El Lector, la ficha de vocabulario, Sesión y Oído comparten el ajuste de **0,7×, 0,8×, 0,9× o 1,0×**, guardado en cada dispositivo. En un archivo de audio el ajuste cambia al instante sin reiniciar la frase y con corrección de tono. La voz del dispositivo para textos importados aplica el ajuste al empezar cada frase o repetición. [MDN sobre velocidad y tono](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/playbackRate) · [Especificación de Web Speech](https://webaudio.github.io/web-speech-api/#dom-speechsynthesis-speak)

El control individual ayudó a la comprensión en un experimento de segunda lengua de Zhao. Un estudio de danés con oyentes noruegos y suecos encontró un efecto de la velocidad en habla experimental. Sugai y colaboradores hallaron beneficios al alargar pausas en aprendices de inglés de nivel intermedio bajo, con resultados menos claros al ralentizar la propia articulación. Los cuatro pasos de la app son una decisión de diseño para ajustar el ritmo según la frase. [Zhao, 1997](https://doi.org/10.1093/applin/18.1.49) · [Estudio sobre inteligibilidad del danés, 2016](https://doi.org/10.1016/j.specom.2016.02.001) · [Sugai et al., 2016](https://doi.org/10.20581/arele.27.0_97)

Para practicar una frase difícil, bájala lo suficiente para distinguir las sílabas, repítela y vuelve a 1,0× para practicar el ritmo original. En danés, alargar un clip conserva las reducciones que ya se produjeron en esa grabación. Si el material trae también una versión cuidada, el Lector permite elegirla y aplicar el ajuste de velocidad a esa versión. [Trecca et al., 2021](https://doi.org/10.1111/lang.12450)

Para regenerar los clips sintéticos tras editar el currículo, usa Bun y `uv` desde la raíz. La primera ejecución descarga el modelo y las dependencias de generación.

```bash
bun run scripts/generate-danish-audio.ts --force
```

## Pruebas, tipos y build

```bash
bun run typecheck
bun run test
bun run build
```

## Opcional: PostgreSQL y feedback por IA

Copia `.env.example` a `.env`:
- Si defines `DATABASE_URL` (Supabase, Neon o `docker compose up -d`), `apps/api` usa PostgreSQL automáticamente con Drizzle ORM.
- Si defines `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` u `OPENAI_API_KEY`, la corrección de escritura, el tutor del Lector y la traducción de frases importadas usan IA. `GEMINI_MODEL`, `ANTHROPIC_MODEL` y `OPENAI_MODEL` cambian el modelo de cada proveedor (por defecto `gemini-2.5-flash`, `claude-haiku-5-5` y `gpt-4o-mini`).
- Con PostgreSQL, crea o actualiza las tablas con `bun run --cwd packages/db db:push` (incluye `media_files`, `pairing_codes`, `paired_devices` y `deleted_contents`).
- Para vincular otro dispositivo sin exponer el token maestro en el cliente, genera un código de 8 caracteres válido 10 minutos desde **Progreso → Emparejar otro dispositivo** (`POST /api/devices/pair-code` → `POST /api/devices/pair`) y revócalo cuando quieras (`DELETE /api/devices/:id`).

### Seguridad y publicación de la API

- **Token obligatorio con claves de IA:** si configuras cualquier clave de IA (`GEMINI_API_KEY`, `ANTHROPIC_API_KEY` u `OPENAI_API_KEY`), el servidor exige definir también `API_AUTH_TOKEN` para arrancar (puedes desactivar esta comprobación solo en desarrollo local de confianza con `ALLOW_UNAUTHENTICATED_AI=1`). La verificación del encabezado `Authorization: Bearer …` usa comparación de tiempo constante.
- **Dirección de escucha:** sin `API_AUTH_TOKEN` la API solo atiende a este equipo (`127.0.0.1`); con él, a toda la red. `API_HOST` permite fijar otra dirección.
- **`VITE_API_AUTH_TOKEN` no es un secreto:** Vite incrusta las variables `VITE_*` en el JavaScript público de la PWA. Cualquiera que cargue una copia pública del frontend puede leer ese token. Si publicas la API por HTTPS para usarla desde el iPhone, no dependas solo de `VITE_API_AUTH_TOKEN`: restringe el acceso a nivel de red o proxy inverso (por ejemplo Tailscale/VPN, Cloudflare Access o un despliegue privado).
- **Límite de peticiones:** los endpoints de corrección (`/api/feedback/*`, `/api/ai/feedback`), tutor (`/api/tutor/*`), traducción (`/api/translate`) e importación por URL (`/api/import/*`) aplican un límite por ventana deslizante en memoria (30 peticiones/minuto por IP y usuario por defecto; configurable con `API_RATE_LIMIT_MAX` y `API_RATE_LIMIT_WINDOW_MS`).
