# Rediseño de Repaso y de los desplegables

Fecha: 2026-12-09 · Rama: `mejoras-practica-curso`

## Por qué

Los desplegables de la app usan el estilo del navegador, con resaltado azul, esquinas rectas y letra del sistema. Son los únicos elementos que no siguen el diseño de Klang. La pantalla Repaso tampoco lo sigue. Sus dos tarjetas pesan lo mismo y tienen el mismo botón negro a todo el ancho, así que no queda claro qué hacer primero. Además, la elección de qué practicar queda escondida en un desplegable sin recuentos. Se busca que Repaso se lea de un vistazo y que todos los selectores parezcan de la misma app que Hoy y Curso.

## Objetivos

- Repaso tiene una acción principal clara, según haya tarjetas pendientes o no.
- La elección de qué practicar está a la vista y muestra cuántas palabras tiene cada opción.
- No queda ningún `<select>` nativo en la app.
- Todo funciona con teclado, con lector de pantalla y en el móvil.

## Fuera de alcance

- La pantalla de la ronda de práctica libre (`FreePractice`) y el flujo de repaso pendiente (`/review/pending`) no cambian.
- La navegación principal no cambia.

## Lo que haría fracasar el cambio

- Un desplegable propio que no se pueda usar con teclado o con lector de pantalla.
- Volver a esconder opciones importantes detrás de un desplegable.

## Enfoques considerados

1. **Desplegable propio en React (elegido).** Se ve igual en Chrome, en Safari y en el móvil. Requiere más código y obliga a implementar el teclado y la accesibilidad. Como solo se usa en Vocabulario, el trabajo queda acotado.
2. **`<select>` nativo con el estilo personalizable de Chrome (`appearance: base-select`).** Requiere menos código y el navegador se encarga de la accesibilidad. Pero en Safari y en el iPhone la lista seguiría saliendo con el estilo del sistema. Se descarta porque el objetivo es la coherencia visual.

## Diseño

### 1. Pantalla Repaso (`ReviewPage`)

- **Cabecera** con el patrón de Hoy y Curso: el título «Repaso» y, debajo, «N palabras estudiadas · M unidades completadas · K guardadas».
- **Con tarjetas pendientes**, una tarjeta protagonista con amarillo de fluidez, borde negro de 2 px y esquinas `rounded-[28px]`. Lleva la etiqueta «Toca hoy», el número grande y el texto «tarjetas pendientes · en X rondas de hasta 8». El botón principal «Empezar repaso» lleva a `/review/pending`.
- **Sin tarjetas pendientes**, una tarjeta compacta «Estás al día» con «Próximo repaso: mañana · 5 tarjetas». Si aún no hay tarjetas en el repaso, se omite la línea. En este caso, el botón principal es el de la práctica libre.
- **Practicar lo estudiado**
  - Las opciones son un grupo de botones redondeados con selección única (`radiogroup`). Cada opción muestra el código de la unidad, el título y el número de palabras. Las opciones son «Todo lo estudiado», cada unidad completada y «Guardadas», si hay palabras guardadas.
  - Los títulos largos se recortan con puntos suspensivos. El título completo está disponible para el lector de pantalla y al pasar el ratón.
  - El botón dice «Practicar N palabras», con N = mín(8, palabras de la opción). Debajo aparece «Ronda de 8 palabras al azar de las 34».
  - Si aún no hay nada estudiado, se mantiene el mensaje actual con el enlace al curso.
- **Herramientas**: Vocabulario y Oído pasan a ser dos tarjetas pequeñas con icono, nombre y una línea que explica cada una.

### 2. Desplegable propio (nuevo componente en `apps/web/src/components/`)

- **Botón de apertura** con el mismo estilo que el buscador: `h-12`, `rounded-xl` y borde. Al abrirse, el borde pasa a negro de 2 px. Muestra el código y el título de la opción elegida, junto con una flecha.
- **Lista**
  - Agrupa las opciones por módulo, con una cabecera por grupo.
  - Cada opción lleva la etiqueta con el código, el título, el número de palabras y una marca si la unidad está completada.
  - La opción elegida lleva fondo cálido (`--warm`). Al pasar el ratón o el foco, el fondo cambia a `--bg`.
- **Escritorio**: la lista se abre como una capa bajo el botón, con `rounded-[20px]` y sombra suave. Tiene altura máxima y desplazamiento propio.
- **Móvil** (por debajo de `md`): la lista se abre como una hoja inferior con fondo oscurecido, siguiendo el patrón de `NodeInspectorSheet`.
- **Accesibilidad**
  - Patrón WAI-ARIA *select-only combobox* o botón con `listbox`: `aria-expanded`, `aria-selected` y la opción activa anunciada.
  - Teclado: flechas, Inicio y Fin, Intro y Espacio para elegir, y Escape para cerrar y devolver el foco al botón.
  - Un clic fuera de la lista la cierra.
- **Uso**: el filtro de unidad de Vocabulario. Mantiene el parámetro `?unit=` de la URL.

### 3. Selectores cortos a la vista

- **Lector, «Versión de audio»**: un control segmentado «Ritmo normal / Ritmo cuidado», con el mismo estilo que el selector de velocidad.
- **Hoy, registro de práctica externa**: cuatro botones redondeados, «Escuchar», «Leer», «Hablar» y «Clase». Debajo, una línea describe la opción elegida, por ejemplo «Pódcast, radio, DRTV · cuenta como Comprender». Así se conserva la información de los textos actuales.

### 4. Previsión del próximo repaso (`packages/core`)

- Nueva función pura que recibe la proyección, las preferencias y la fecha actual. Devuelve el primer día futuro con tarjetas y cuántas vencen ese día, o `null`.
- Excluye las palabras marcadas como «Ya la sé», igual que `getDueCardsSorted`.
- Lleva pruebas unitarias en core.
- En pantalla se muestra «hoy más tarde», «mañana», el día de la semana si cae dentro de la semana, o la fecha.

## Verificación

- `bun run test`, `typecheck` y `build` pasan, con pruebas nuevas para la previsión.
- Se actualiza la comprobación en Chrome. Ya no usa `select_option`. Ahora elige con clics y con teclado en el nuevo desplegable y en los botones de Repaso. Se prueba en 390 px y en escritorio.

## Decisiones del implementador (propuestas por Claude)

- Se omite la estimación de minutos en la tarjeta de pendientes. Se muestran rondas porque es un dato exacto.
- Los nombres de los componentes y la elección entre combobox y `listbox` quedan a criterio de quien implemente, siempre que cumplan los requisitos de accesibilidad.
