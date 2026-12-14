# Personalización total

SharIA se puede cambiar entera desde la propia app: nombre, avatar, logotipo,
personalidad, color, iluminación, tipografía, menú y CSS propio. Lo que guardes
se aplica en el PC y en el móvil, porque la configuración vive en el servidor.

## Cómo abrirlo

- Icono de controles en la barra superior (junto al panel del PC).
- Enlace **Personalizar** de la barra lateral.
- El cambio se ve al instante; **Guardar cambios** lo conserva.

## Qué se puede cambiar

| Sección | Ajustes |
| --- | --- |
| Diseñar con IA | Chat aparte: describes tu idea o adjuntas una foto de referencia y propone los cambios |
| Identidad | Nombre, frase corta, mensaje de bienvenida, avatar y logotipo (emoji o imagen) |
| Personalidad | Interruptor, ejemplos (gatito, pirata, mentor…) y prompt libre |
| Aspecto | Color de acento, luz de fondo, resplandor, redondeo, densidad y ancho de la barra |
| Fondo | Imagen propia, opacidad, desenfoque, oscurecido, ajuste (cubrir, entera o patrón), posición y fondo fijo |
| Tipografía | Ocho familias del sistema, tamaño de 13 a 19 px e interlineado de 1,4 a 2 |
| La IA | Modelo, temperatura, longitud máxima, estilo de respuesta, emojis, sugerencias, voz, sonido y avisos |
| Menú | Botón de nuevo chat, buscador, recientes, enlaces visibles, nombres y orden |
| CSS propio | Estilos avanzados, sin `@import` ni recursos externos |

Las imágenes se recortan en el navegador a 256 × 256 px y se guardan como WebP.
El fondo se reduce a un máximo de 1920 px y se comprime hasta caber en 600 KB.
No se sube nada a Internet.

## Diseñar con IA

La primera pestaña del estudio es un chat de diseño. Escribes lo que quieres
(«fondo de niebla, acento violeta y háblame como un gatito») o adjuntas una foto
de referencia. El modelo devuelve una propuesta de configuración, no HTML, y la
app la valida con el mismo saneado de siempre. Nada cambia hasta que pulsas
**Aplicar esta propuesta** y después **Guardar cambios**.

El diseñador no puede incrustar imágenes: si quieres usar una foto como fondo,
avatar o logo, súbela en las pestañas **Fondo** o **Identidad**. La foto de
referencia le sirve para inspirarse en colores y estilo.


## En el móvil

El estudio se abre a pantalla completa. Las pestañas, los campos y los botones
miden al menos 44 px de alto para que se puedan tocar con comodidad; **Guardar
cambios** ocupa todo el ancho y la barra superior se adapta hasta 320 px sin
desbordarse.

## Dónde se guarda

- `ui.json` dentro de `SHARIA_DATA_DIR` (por defecto `%LOCALAPPDATA%\SharIA`).
- Endpoint autenticado `GET /v1/ui` y `PUT /v1/ui`.
- El diseñador usa `POST /v1/ui/design`; no guarda nada por sí solo.
- Escritura atómica (archivo temporal + `rename`), igual que la memoria y las tareas.

## Cómo llega la personalidad al modelo

La interfaz envía la cabecera `x-sharia-ui: 1` en el chat y en el agente. Solo
entonces el servidor añade el bloque de identidad y personalidad al sistema.
Así, una llamada externa a la API (por ejemplo desde un script) no cambia de
personalidad por sorpresa.

El bloque siempre termina recordando que la personalidad cambia **cómo habla**,
nunca la verdad, las reglas de seguridad ni lo que el agente puede hacer.

## Límites y seguridad

El servidor sanea todo lo que recibe (`src/ui-config.mjs`):

- Nombres y textos: longitud limitada y sin caracteres de control.
- Colores: solo `#rgb` o `#rrggbb`; el resto vuelve al valor de fábrica.
- Números: se recortan a rangos razonables.
- Avatares y logos: solo emoji corto o `data:image/...` de hasta 220 KB.
- Fondo: solo `data:image/...` de hasta 600 KB; números y opciones cerradas.
- Preferencias de la IA: modelo con caracteres seguros, temperatura 0–2, tokens 0–8192.
- CSS: se elimina `@import`, `expression()`, `javascript:` y cualquier cierre de `<style>`.
- El HTML nunca interpreta el CSS ni los textos como código.

`Restaurar` vuelve a los valores de fábrica; `Cancelar` descarta los cambios no
guardados y repinta la última configuración guardada.

## Pruebas

- `test.mjs`: saneado, rangos, imágenes, fondo, preferencias de la IA, diseñador, menú, prompt y persistencia.
- `test-endpoints.mjs`: autenticación, guardado real, reinicio, fondo, IA y descarte de avatares falsos.
