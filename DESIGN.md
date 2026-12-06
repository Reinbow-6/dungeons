# DESIGN.md — Contrato visual de Dungeons

Este archivo manda sobre el gusto de cualquier agente. Si `AGENTS.md` dice cómo se
construye, `DESIGN.md` dice **cómo se ve y por qué**. Ante un conflicto entre una skill de
diseño, una librería nueva o la intuición del modelo, gana este archivo.

Última medición del código: **2026-12-05** (los números de la sección "Deuda conocida" son
reales, no estimados; se recalculan con los comandos de esa sección).

---

## 1. Identidad en una frase

**Un escritorio de campaña, no una app de consumo.** Papel y tinta: geometría recta, bordes
finos, densidad de HUD, tipografía con oficio, un solo acento por pantalla. La interfaz
desaparece detrás de la mesa; nada celebra su propio diseño.

Lo que esto descarta de entrada: tarjetas flotantes con sombra difusa, gradientes de marca,
botones píldora, ilustraciones decorativas, glassmorphism, emojis como iconografía, y
cualquier animación que se vea más de una vez por sesión.

---

## 2. Tipografía

Tres voces, cada una con un trabajo y nada más:

| Rol | Familia | Dónde | Nunca |
|---|---|---|---|
| **UI** | Geist (`--font-sans`) | Todo el chrome, formularios, botones, tablas, HUD | Texto narrativo largo |
| **Narrativa** | Newsreader (`--font-serif`) | Prosa del DM, nombres de PJ/PNJ, títulos de diálogo, epílogo, títulos de panel | Cifras, labels, botones, tablas |
| **Datos** | Geist Mono (`--font-mono`) | Dados, modificadores, CA, PG, oro, códigos de sala, badges numéricos | Párrafos |

Reglas duras:

- **Toda cifra de reglas usa `tabular-nums`** (ya hay 92 usos; es la norma, no la excepción).
  Un número que cambia de ancho mientras sube de valor se lee como amateur.
- Los títulos serif llevan `tracking-tight` siempre. Los headers de sección en serif van en
  `text-sm` o `text-base` con `font-semibold`; reservá `text-xl`+ para el título de un
  diálogo o del bloque narrativo, no para "Opciones".
- **Un label en mayúsculas lleva tracking explícito y un tamaño de la escala.** Canónico:
  `text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground`.
  `tracking-wider` (0.05em) es demasiado poco para mayúsculas; no usarlo en labels.

### Escala canónica

| Tamaño | Uso |
|---|---|
| `text-[10px]` | Micro-label uppercase, badges, unidades de medida |
| `text-[11px]` | Metadata densa: hora, estado, conteo, helper text |
| `text-xs` (12px) | Cuerpo denso de HUD, celdas de tabla, texto secundario |
| `text-sm` (14px) | Cuerpo estándar de UI, ítems de menú, inputs |
| `text-base` (16px) | Prosa del DM (`.typeset`), textos de lectura larga |
| `text-lg` / `text-xl` | Títulos de diálogo, encabezados narrativos |
| `text-3xl`+ | Solo portada / epílogo / pantalla de entrada |

**Prohibido:** `text-[9px]`, `text-[9.5px]`, `text-[10.5px]`, `text-[11.5px]`,
`text-[13.5px]`, `text-[16.5px]`. Si un valor cae entre dos pasos, elegí el paso, no el
medio píxel: seis tamaños que se diferencian en 0.5px no se perciben como jerarquía, se
perciben como desprolijidad.

---

## 3. Espaciado y densidad

Base de 4px con medios pasos de 2px (Tailwind `0.5`). La app es un HUD, no una landing:
el default es apretado y se abre solo cuando el contenido lo pide.

- Relleno vertical típico de fila de datos: `py-0.5` / `py-1`.
- Separación entre elementos de un grupo: `gap-1` / `gap-1.5`. Entre grupos: `gap-2`.
- Entre bloques de una vista: `gap-3` / `gap-4`. Nada de `gap-6`+ dentro de paneles.
- `px-2` o `px-3` para contenedores de lista; `px-4`+ reservado a diálogos.

Un panel que necesita aire para funcionar está mostrando demasiada información, no
demasiado poco espacio.

---

## 4. Geometría y bordes

- **`--radius: 0`. Todo recto.** `rounded-none` en botones, tarjetas, inputs, modales,
  toasts. Única excepción: indicadores circulares de estado (`size-1.5`) y avatares.
- Bordes de **1px**. La jerarquía se expresa con el **color** del borde, no con el grosor:
  - `border-border` → estructura (panel, tarjeta, separador de sección).
  - `border-border/70` → separación interna entre filas o bloques.
  - `border-border/40` → divisor inerte (no interactivo).
  - `border-primary/40` → elemento seleccionado o activo.
- `border-l-2`/`border-t-2` solo para marcar el borde activo de un panel lateral o el filo
  de una tarjeta seleccionada. Nunca decorativo.
- Prohibido: `rounded` a secas (equivale a 4px y rompe la retícula), `rounded-lg`,
  `rounded-md`, sombras duras, y bordes de 2px en contenedores.

---

## 5. Color

Un solo origen de verdad: los tokens de `apps/web/app/globals.css` (oklch, light y dark).
Nada de hex, nada de `rgb()`, **nada de la paleta de Tailwind**.

| Token | Rol | No usar para |
|---|---|---|
| `primary` | Acción principal, foco, selección, oro/dinero cuando es dinero de reglas | Decoración, todos los botones de una pantalla |
| `dice` | Todo lo que sea tirada o dado | Otros estados |
| `success` | Curación, éxito de una acción, estado positivo | Texto genérico de ayuda |
| `destructive` | Daño, peligro, borrar | Errores de validación menores |
| `muted` / `muted-foreground` | Jerarquía secundaria: labels, metadata, disabled | Texto de cuerpo principal |
| `card` / `popover` | Elevación real (modal, popover, tarjeta) | Filas de una lista |

- **Un solo acento visible por pantalla.** Si el botón primario, el badge y el borde están
  los tres en `primary`, no hay acento.
- **El ámbar no rellena superficies grandes.** Un botón compacto en `bg-primary` (≤40px de
  alto) es la señal correcta para "avanzar"; una fila o tarjeta entera de 75px rellena de
  ámbar es una alarma. Las filas grandes se marcan con tinte
  `bg-primary/[0.06]` + `border-l-2 border-l-primary` + icono y flecha en `primary`
  (en oscuro el tinte sube a `dark:bg-primary/[0.14]`, porque al 5% desaparece sobre
  near-black). El estado activo del stepper usa `primary/15`. *Por qué:* un bloque sólido
  obliga a `primary-foreground` y techa el texto en ~5:1; el ámbar como tinte deja leer
  19:1 y conserva el aire de papel.
- Opacidades canónicas para fondos de estado: `/10` (fondo suave), `/15`–`/20` (hover o
  chip). Nada de inventar `/12` o `/17`.
- Contraste mínimo: 4.5:1 para texto de cuerpo, 3:1 para texto ≥18px y elementos de
  interfaz. `muted-foreground` sobre `background` ya cumple: no lo aclares más.

---

## 6. Elevación

La profundidad se construye con **borde + cambio de tono**, no con blur:

1. Fondo (`background`) → 2. `card` → 3. `popover`.

Sombra solo en lo que se superpone al flujo: modales, popovers, toasts del sistema. Una
sombra grande (`shadow-lg`+, `shadow-xl`, blur > 24px) en una tarjeta en reposo está
prohibida: en un HUD se lee como error.

---

## 7. Motion

- Entradas: `ease-out`, 150–200ms. Salidas: 120–150ms, `ease-in`. **Nunca `ease-in` en una
  entrada**, nunca `ease-in-out` como default.
- Animar `transform` y `opacity`. Nunca `width`, `height`, `top`, `left` ni `box-shadow`.
- Origen correcto: un popover nace de su trigger (`transform-origin`), no del centro.
- Lo que se ve en cada turno no se anima: los mensajes del chat aparecen sin transición,
  el streaming no parpadea, el scroll no se suaviza si el usuario está escribiendo.
- Delays: solo el primer tooltip de un grupo espera; los siguientes abren instantáneos.
- `prefers-reduced-motion` ya está cubierto en `globals.css`: cualquier animación nueva
  tiene que respetarlo sin agregar código propio.

---

## 8. Shell y layout

- Un solo `<header>` de 44px. Sin footers ni cabeceras duplicadas.
- `CampaignSidebar` como drawer hamburguesa en todos los tamaños; `GameSidebar` como HUD
  derecho colapsable (`Ficha | Diario`) acoplado en `lg+` y overlay por debajo de 1024px.
- El área de mensajes nunca scrollea el body: scrollea su scroller.
- En móvil el composer queda pegado al borde inferior respetando el safe area; un input con
  `font-size` < 16px hace zoom en iOS y rompe la sensación de app.
- Target táctil mínimo 44×44 en móvil, 28×28 en desktop (los `size-6`/`size-7` actuales son
  aceptables solo en barras de herramientas con densidad alta).

---

## 9. Copy

- Español rioplatense, voseo: "Tirá", "Elegí", "Revisá tu ficha".
- Los dados se escriben en notación estándar: `1d20+3`, `2d6`, `CD 14`.
- Un botón dice lo que hace, no "Aceptar" genérico: "Tirar iniciativa", "Confirmar subida de
  nivel", "Volver a la taberna".
- Los labels de estado van en mayúsculas; las acciones, en minúscula con capital inicial.

---

## 10. Deuda conocida (medida, no opinada)

Estos son los desvíos reales del Código, en orden de impacto visual. No hace falta
arreglarlos todos hoy: se corrige el archivo que se está tocando.

| Desvío | Magnitud | Ejemplo |
|---|---|---|
| Colores de la paleta Tailwind en vez de tokens | **667** usos (541 en `components/game/`, 103 en la raíz) | `text-amber-700 dark:text-amber-300` en `chat-message.tsx:293` |
| Tamaños de texto ad hoc | 10 valores distintos; 206× `11px`, 167× `10px`, 75× `10.5px`, 31× `9.5px` | `game-sidebar.tsx` (121 usos) |
| Tracking de labels | 0.12em / 0.14em / 0.16em / 0.18em / `wider` / sin tracking | `campaign-sidebar.tsx:593` (sin tracking) |
| Opacidad de bordes | /30 /35 /40 /55 /60 /70 /80 | — |
| Radio | 9 `rounded-full` (dudosos pero plausibles: dots y avatares) + 4 `rounded` que son propiedades JS de `ui/sensory-ui`, no clases | `chat-header.tsx:147` |

Primera auditoría visual con evidencia (capturas y contrastes medidos sobre el render):
[`docs/design-audit-2026-12-05/AUDIT.md`](docs/design-audit-2026-12-05/AUDIT.md). Ahí está
el detalle por pantalla y el orden de ataque sugerido.

Los tres primeros son los que se ven: **el mismo "verde de éxito" escrito de ocho maneras**
y **seis tamaños que difieren en medio píxel** es exactamente lo que hace que una interfaz
densa se sienta improvisada, más que cualquier decisión de paleta.

Recalcular con:

```bash
cd apps/web
# 667 esperado
rg -o '\b(text|bg|border|ring|from|to|via|fill|stroke)-(amber|zinc|stone|slate|gray|neutral|red|green|blue|indigo|violet|purple|pink|rose|orange|yellow|lime|emerald|teal|cyan|sky|fuchsia)-[0-9]{2,3}\b' components app | wc -l
# 11px 206, 10px 167, 10.5px 75, 9.5px 31
rg -o --no-filename 'text-\[[0-9.]+px\]' components app | sort | uniq -c | sort -rn
# 0.12em 27, wider 25, tight 17, 0.14em 15, 0.18em 4, 0.16em 3
rg -o --no-filename 'tracking-(\[[0-9.]+em\]|\w+)' components app | sort | uniq -c | sort -rn
```

---

## 11. Checklist antes de cerrar un cambio de UI

1. ¿Todo `rounded` es `rounded-none` salvo dots y avatares?
2. ¿Algún color literal de la paleta Tailwind, hex o `rgb()`? → token.
3. ¿Algún tamaño de texto fuera de la escala (§2)?
4. ¿Las cifras de reglas tienen `tabular-nums` y `font-mono`?
5. ¿Un solo acento visible en la pantalla?
6. ¿Funciona con: nombre de PJ de 28 caracteres, oro de 6 dígitos, party de 1 miembro,
   lista de hechizos vacía, y en 390px de ancho?
7. ¿Alguna animación se dispara más de una vez por turno? → sacarla.

Los puntos 1–4 y 6 son verificables por una persona en dos minutos o por un test de grep;
los puntos 5 y 7 no. El punto 6 es el que más se olvida y el que más rompe partidas.

---

## 12. Cómo se mantiene este archivo

- Al final de una sesión de diseño, correr la skill **`learn-taste`** (`.agents/skills/`):
  convierte cada corrección del usuario en una regla con su motivo, acá.
- Toda regla nueva necesita su *por qué* en la misma línea. Una regla sin motivo se
  extiende sola a casos donde no aplica.
- Si una regla se puede verificar con un patrón de código, además de la frase conviene un
  check (script o test). Una frase en un archivo largo se saltea cuando el contexto está
  lleno; un check corre siempre.
- Este archivo lo leen Antigravity, Claude Code, Codex y Hermes. No duplicar reglas en
  `AGENTS.md`: ahí va el puntero, acá el detalle.
