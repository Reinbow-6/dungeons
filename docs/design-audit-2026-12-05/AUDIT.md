# Auditoría visual — 2026-12-05

Primera pasada de diseño sobre la app corriendo (`localhost:3000`, tema claro y oscuro,
1440×900 y 390×844). No es una revisión de código: es lo que se ve, medido sobre píxeles
renderizados.

> **Estado 2026-12-05:** resueltos los hallazgos **1, 2, 3 y 8** en
> `apps/web/components/game/welcome-screen.tsx` — ver
> [`CAMBIOS-2026-12-05.md`](CAMBIOS-2026-12-05.md) para el antes/después medido.
> El resto sigue abierto.

**Método.** Capturas en `01`–`05`. Los contrastes se calcularon muestreando el PNG (color
del glifo contra el color de fondo dominante de la caja), no leyendo los tokens: lo que se
mide es lo que el usuario ve, con `color-mix`, opacidades y `bg-card/60` ya aplicados.

**Capturas**

| Archivo | Estado |
|---|---|
| `01-welcome-desktop-dark.png` | Portada, oscuro, 1440×900 |
| `02-welcome-desktop-light.png` | Portada, claro, 1440×900 (con hover en la 2ª fila) |
| `03-welcome-mobile-light.png` | Portada, claro, 390×844 @2x |
| `04-welcome-mobile-dark.png` | Portada, oscuro, 390×844 @2x |
| `05-welcome-desktop-light-clean.png` | Portada, claro, sin hover (mediciones limpias) |

---

## Lo que ya está bien (calibración)

No es una pantalla amateur. Antes de la lista de defectos, lo que está resuelto y no hay
que tocar:

- **La retícula recta se sostiene.** 604 `rounded-none` contra 4 desvíos reales. La regla
  de `radius: 0` se cumple en todo el producto.
- **Contraste en oscuro:** cuerpo 15.8:1, metadata 6.1–6.6:1, pasos del wizard 6.8:1.
  Nada falla AA en el tema oscuro.
- **Sin sombras ni glassmorphism.** La profundidad es borde + tono, como corresponde.
- **`tabular-nums` en 92 lugares**, `font-mono` en 254: los números ya se tratan como datos.
- **A11y de base:** skip link, `aria-label` por paso, `aria-current="step"`, focus ring de
  3px, `prefers-reduced-motion` cubierto.
- **El header mide 44px exactos** y hay un solo header.

El problema no es que falte oficio: es que el sistema no está escrito, entonces cada
pantalla lo reinventa. Los números de abajo lo muestran.

---

## P1 — Defectos que se ven a simple vista

### 1. El CTA principal no se lee como primario

| | |
|---|---|
| **Antes** | "Comenzar campaña" y "Unirse con código de sala" comparten fondo (`bg-card`), borde y ancho (510px). La única señal de primacía es un filo ámbar de 2–3px a la izquierda y el icono en ámbar. Debajo, dos acciones de igual peso ("¿Cómo se juega?" y "Changelog") cierran la tarjeta. |
| **Después** | La fila principal con `bg-primary` + `text-primary-foreground` (o borde completo `border-primary` y fondo `primary/10` con el texto en `foreground`), y las dos acciones inferiores sin borde, en `text-muted-foreground`. Una sola fila con peso propio. |
| **Por qué** | La portada tiene una decisión que tomar y hoy ofrece cuatro destinos visualmente parecidos. El ojo no encuentra el camino; el borde ámbar de 2px es un detalle, no una señal. |

### 2. Dos ítems del mismo listado con dos escalas distintas

| | |
|---|---|
| **Antes** | Fila 1: título `font-serif text-base font-semibold` (16px) + subtítulo 12px, alto 75px. Fila 2: título `text-xs font-semibold` (12px) + subtítulo 11px, alto 58px. |
| **Después** | O las dos son opciones pares (misma escala, misma altura), o la segunda deja de ser una fila y pasa a ser un link de texto debajo de la tarjeta. |
| **Por qué** | Dos escalas en dos filas contiguas no se lee como jerarquía: se lee como descuido. La diferencia de 17px de altura entre filas de una misma lista es el defecto más visible de la pantalla. |

### 3. El paso activo es el que menos contraste tiene

| | |
|---|---|
| **Antes** | Activo: `border-primary bg-primary/15 text-primary` → **4.15:1** medido sobre el render (12px, 600). Pendientes: `border-border bg-card/60 text-muted-foreground` → **6.71:1**. Completados: `border-primary/45 bg-card text-foreground`. |
| **Después** | Activo con `bg-primary text-primary-foreground` (contraste alto y forma llena, que es lo que distingue "estás acá" de "podés ir"), pendientes en outline con `text-muted-foreground`, completados con tilde en `text-primary`. |
| **Por qué** | 4.15:1 a 12px falla AA (mínimo 4.5) y, peor, invierte la jerarquía: el estado más importante es el menos legible. Además hay tres tratamientos para tres estados que deberían leerse como una progresión. |

### 4. En desktop la portada es la versión mobile estirada

| | |
|---|---|
| **Antes** | Bloque de 576×392 centrado en 1440×900: el contenido ocupa 43% del alto. `h1` 36px (30px en mobile), cuerpo 14px, filas 510px de ancho. |
| **Después** | A partir de `lg`: `h1` 48–56px, cuerpo 16px, contenedor 640–680px, más aire entre stepper y título. |
| **Por qué** | Los mismos valores en 390 y en 1440 hacen que la pantalla de escritorio se lea como un mockup de teléfono con márgenes enormes. En una portada, la escala tipográfica *es* el diseño. |

---

## P2 — Sistema y consistencia

### 5. 667 colores de la paleta de Tailwind en vez de tokens

**Medido:** 667 usos de `text|bg|border|ring-{amber,emerald,rose,…}-NNN` (541 en
`components/game/`, 103 en la raíz). El "verde de éxito" aparece en 6 tonos distintos
(`emerald-500/600/700/300/...`), el ámbar en 6, el rojo de daño en 5.

| | |
|---|---|
| **Antes** | `text-amber-700 dark:text-amber-300` (`chat-message.tsx:293`), `bg-emerald-500`, `border-rose-500`… |
| **Después** | `text-primary`, `bg-success`, `border-destructive`, `bg-dice`. Los tokens ya existen en `globals.css` y ya están afinados para claro y oscuro. |
| **Por qué** | Es la causa raíz de que las pantallas de juego no se sientan la misma app que la portada: cada una eligió su propio verde. Además duplica el trabajo de tema: cada literal necesita su variante `dark:`. |

### 6. Microtipografía fuera de escala

**Medido:** `text-[11px]` 206, `text-[10px]` 167, `text-[10.5px]` 75, `text-[9.5px]` 31,
`text-[9px]` 12, `text-[11.5px]` 10, `text-[13.5px]` 2. La propia portada usa **10.5px**
para "INICIO", un valor que no existe en ninguna escala.

| | |
|---|---|
| **Antes** | Seis tamaños que difieren en medio píxel. |
| **Después** | 10px / 11px / 12px / 14px / 16px (`DESIGN.md` §2). El valor intermedio se elige, no se inventa. |
| **Por qué** | Medio píxel no genera jerarquía, genera ruido: dos labels que deberían ser iguales miden distinto según el archivo donde se escribieron. Es el "por qué esta pantalla se siente improvisada" en una sola línea. |

### 7. Tracking de labels: cuatro valores para el mismo elemento

**Medido:** `0.12em` 27, `tracking-wider` (0.05em) 25, `0.14em` 15, `0.18em` 4, `0.16em` 3,
`tracking-wide` 1, y labels uppercase **sin tracking** (p. ej. `campaign-sidebar.tsx:593`).

| | |
|---|---|
| **Antes** | El mismo label uppercase con cinco espaciados distintos. |
| **Después** | `text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground` para todo label. |
| **Por qué** | El tracking en mayúsculas es lo que separa un label "tipográfico" de un grito. Variarlo por archivo es la diferencia entre un sistema y una colección de pantallas. |

### 8. Grilla inconsistente dentro de la tarjeta de acciones

| | |
|---|---|
| **Antes** | Filas de 75px y 58px con icono de 32px; debajo, una fila de 44px partida por un divisor vertical en x=720 que no coincide con ningún eje del bloque (icono en 468, texto en 548). |
| **Después** | Una sola grilla: mismo alto de fila, mismo padding, y si hay acciones secundarias, en una fila propia con borde superior — sin divisor vertical que no alinea con nada. |
| **Por qué** | La mirada sigue las líneas. Un divisor vertical que corta en un punto arbitrario es lo primero que delata una tarjeta armada a mano. |

---

## P3 — Detalles que suman

### 9. Botones del header de 28×28 en móvil

**Medido:** cuatro botones de 28×28 (menú, sonido, tema, ajustes). Pasa WCAG AA (24px),
no llega a los 44px de Apple HIG ni al mínimo cómodo en pulgar.

**Cambio:** contenedor de 36–40px con el icono igual; el área de toque crece sin cambiar la
densidad visual. **Por qué:** en un teléfono, cuatro blancos de 28px en una barra de 44px se
erran seguido, y errar el menú en plena partida cuesta una escena.

### 10. La identidad material no aparece en la pantalla más vista

**Medido:** `.tavern-backdrop` en claro es un radial ámbar al **5%** de opacidad; en oscuro,
seis motas de 1–1.25px. En las cinco capturas no se percibe.

| | |
|---|---|
| **Antes** | Textura casi invisible; la portada queda sobre un plano liso. |
| **Después** | O se sube a un valor que se vea (7–10% en claro, motas de 1.5px con más contraste en oscuro), o se saca del todo y la identidad se apoya en la tipografía. Las dos son válidas; lo que no funciona es la media tintura. |
| **Por qué** | "Papel y tinta" es la identidad declarada, y la portada —la única pantalla que puede permitirse decorar— no la muestra. |

---

## Orden de ataque sugerido

1. **P1.1 + P1.2 (la tarjeta de acciones).** Un solo cambio de componente, es lo que más
   se ve, y no toca nada más. `welcome-screen.tsx`.
2. **P1.3 (estados del stepper).** Cambio de tres clases condicionales.
3. **P2.5 progresivo.** No migrar los 667 de una vez: en cada archivo que se toque por otra
   razón, convertir sus literales a tokens. Empezar por `game-sidebar.tsx` (108 usos) y
   `character-creator-dialog.tsx` (72), que son los que más pantalla ocupan.
4. **P2.6 + P2.7.** Aplicar la escala y el tracking canónicos al archivo que se esté
   tocando; la deuda baja sola.
5. **P1.4 (escala desktop).** Al final: cambia la sensación de toda la portada y conviene
   decidirlo con las variantes a la vista (skill `prototype`).

---

_Para la próxima pasada: chat en partida, HUD de ficha, combat tracker y la entrada de
tiradas — las pantallas densas, que es donde el sistema se pone a prueba de verdad._
