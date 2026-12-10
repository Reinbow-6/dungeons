# Diseño — Rework UI/UX: Workbench estilo Chatbot Moderno

**Estado:** Propuesta de diseño integral (previa a implementación)  
**Referencias:** Capturas de arquitectura objetivo (shell 3 columnas tipo Grok/Canvas, rail colapsable tipo Gemini, modal de ajustes en 2 columnas) · [`DESIGN.md`](../../DESIGN.md) · [`AGENTS.md`](../../AGENTS.md) · [`Tablero Fase 1`](../design-tablero-fase-1/DESIGN.md)  
**Prototipo interactivo:** [`mockup-rework-app.html`](./mockup-rework-app.html)

---

## 1. Tesis del rework

Hoy Dungeons tiene funcionalidades maduras (motor 5e, modo híbrido, salas remotas, ficha completa, diario con PNJs, registro natural y el Tablero Fase 1 diseñado), pero la navegación creció por acumulación:

- El `<header>` de `44px` concentra 7 controles distintos (selector de campaña, auth, sala, avatares del grupo, sonido, tema, ajustes y toggle de ficha).
- El panel derecho (`GameSidebar`, `360px`) queda angosto para la ficha completa —obligando a abrir un modal encima (`CharacterSheetDialog`)— y no ofrece espacio real para el Tablero.
- El modal de ajustes (`settings-panel.tsx`, ~900 líneas) apila modelo, razonamiento, TTS multi-voz, desarrollador y atajos en una sola columna vertical larga.

**La solución:** adoptar el modelo mental de los **chatbots modernos con espacio de trabajo lateral** (rail izquierdo colapsable + escenario central de conversación + panel derecho de superficies vivas + modal de ajustes en 2 columnas), **conservando la identidad visual de Dungeons** (*papel y tinta*, tipografía `Geist / Newsreader / Geist Mono`, tokens `oklch` claro/oscuro, geometría recta `rounded-none` y un solo acento `primary`).

---

## 2. Arquitectura de 3 zonas

```
┌──────────────────┬───────────────────────────────────┬────────────────────────────────────┐
│ SIDEBAR IZQ.     │       ESCENARIO CENTRAL           │     PANEL LATERAL DERECHO          │
│ 248px ↔ 52px     │        flex-1 (min-w-0)           │    460px–54% (resizable / ⤢ full)  │
├──────────────────┼───────────────────────────────────┼────────────────────────────────────┤
│ [d20] Dungeons [◧]│ Aguas Quietas · Sala ABCD (3) [◨] │ [Ficha] [Diario] [Tablero]   [⤢][✕]│
├──────────────────┼───────────────────────────────────┼────────────────────────────────────┤
│ [+ Nueva campaña]│ ┌─ CombatRibbon (solo en combate)┐│                                    │
│                  │ │ R2 · [18 Alba] [15 G1] [Pasar] ││  Superficie activa a ancho pleno:  │
│ ▤ Cargar partida │ └────────────────────────────────┘│                                    │
│   · Aguas Quietas│                                   │  • FICHA COMPLETA                  │
│   · Cripta Roja  │   Hilo narrativo (max-w-[68ch])   │    (reemplaza sidebar 360px +      │
│   · Unirse a sala│   o Portada "Nueva campaña"       │     CharacterSheetDialog)          │
│                  │   cuando messages.length === 0    │                                    │
│ ── Mesa ───────  │                                   │  • DIARIO                          │
│ ◈ Ficha          │                                   │    Crónica · Pistas · PNJs ·       │
│ ☰ Diario         │                                   │    Registro (+ Log en modo dev)    │
│ ▦ Tablero        │                                   │                                    │
│                  │ ┌────────────────────────────────┐│  • TABLERO (Fase 1)                │
│                  │ │ [Alba ▾] ¿Qué hacés?   [🎤][↑] ││    Lado a lado con el chat +       │
│ ──────────────── │ │ Digital · Pausar · 12k tokens  ││    botón [⤢] pantalla completa     │
│ [E] Ezequiel [⚙] │ └────────────────────────────────┘│                                    │
│     Autorizado   │                                   │                                    │
└──────────────────┴───────────────────────────────────┴────────────────────────────────────┘
```

### 2.1 Sidebar izquierda (`248px` expandida ↔ `52px` rail colapsado)

Reemplaza a `CampaignSelector` en el header, a `AuthButton` flotante y al botón suelto de ajustes. Persiste su estado (`expanded | collapsed`) en `localStorage` vía `useSyncExternalStore`.

1. **Cabecera interna (`44px`):**
   - Expandida: marca `d20 Dungeons` + botón colapsar rail (`[◧]`, `Ctrl+B` / `Alt+C`).
   - Colapsada (`52px`): marca `d20` arriba + botón expandir justo debajo.
2. **Acción primaria:** **`+ Nueva campaña`**
   - Siempre arriba, con foco claro (`border-primary/40 bg-primary/[0.06]` o sólido según jerarquía; un único acento).
   - Navega al estado de bienvenida/creación dentro del escenario central (`messages.length === 0`), cumpliendo `UI-01` y `UI-02`.
3. **Sección Partidas (`Cargar partida`):**
   - Botón/encabezado **`Cargar partida`** con filtro rápido cuando hay 4+ campañas.
   - Lista compacta de campañas guardadas (título + escena corta + indicador de sala remota si está abierta + botón eliminar con confirmación).
   - Acciones secundarias integradas al pie de la lista: **`Unirse a sala`** y **`Módulos / Packs`**.
   - Cuando el rail está colapsado (`52px`): clic en el ícono de **Cargar partida** expande la sidebar y enfoca la lista.
4. **Sección Mesa (disparadores del Panel Lateral Derecho):**
   - **`Ficha`** (`Alt+1` / `Alt+H`)
   - **`Diario`** (`Alt+2`)
   - **`Tablero`** (`Alt+3` / `Alt+B`, muestra micro-punto `size-1.5` en `primary` cuando hay combate activo)
   - **Comportamiento toggle:** clic en una superficie cerrada abre el panel derecho en esa vista; clic en otra cambia de vista instantáneamente (sin animación por frecuencia); clic en la vista ya activa cierra el panel derecho y devuelve 100% de ancho al chat.
5. **Footer fijo inferior (anclado al fondo):**
   - **Usuario:** Avatar determinístico (`Avatar`) + nombre/email + etiqueta de acceso (`Autorizado` / `Invitado`). Clic abre `Ajustes → Cuenta y Acceso` (o el flujo de login si es invitado).
   - **Ajustes (`⚙`):** botón dedicado (`32×32`, `aria-label="Abrir ajustes (P)"`) que abre el Modal de Ajustes organizado en 2 columnas.

### 2.2 Escenario central (Chat + Portada)

El centro queda completamente despejado para leer la ficción y responder:

- **Top bar minimalista (`44px`):**
  - Izquierda: botón menú en `<1024px` + título de la campaña/escena actual (`Newsreader`, `text-sm font-semibold`) + progreso de escena discreto (`Escena 2/5`).
  - Derecha: únicamente chip de **Sala remota** (abrir/ver código y conectados) y botón **`◨`** para abrir/cerrar el panel derecho cuando está oculto.
  - **Fuera del top bar:** tema, sonido, ajustes, cuenta y selector de campaña salen del header hacia la sidebar/ajustes (eliminando el ruido visual).
- **Ribbon de combate (`CombatRibbon`):** se muestra pegado bajo el top bar solo durante combate activo, en orden fijo de iniciativa, con acceso directo a **`Tablero`** y **`Pasar turno`**.
- **Estado vacío (`Nueva campaña`):** composición centrada tipo chatbot moderno:
  - Título editorial en `Newsreader` (*"¿Qué historia abrimos hoy?"*).
  - Selector directo de aventura/módulo + grupo/PJ + modo (`Digital / Híbrido`) en una tarjeta limpia sin 4 pasos pesados, más accesos rápidos (*"Continuar Aguas Quietas"*, *"Unirse a sala remota"*).
- **Composer inferior moderno:**
  - Contenedor limpio de borde `1px` (`bg-card`) centrado al ancho de lectura (`max-w-[740px]`), con:
    - Textarea auto-expandible (`16px` en móvil para evitar zoom iOS).
    - Fila de controles compacta integrada adentro: selector de PJ activo (cuando `party.length > 1`), pill de modo (`Digital` / `Híbrido`), `Pausar` (en mesas multijugador), botón de micrófono STT y botón `Enviar`.
    - Medidor de contexto LLM encima/debajo **solo** si está activo en `Ajustes → Desarrollador`.

### 2.3 Panel lateral derecho (Superficies vivas: `Ficha` · `Diario` · `Tablero`)

Ancho adaptable en desktop (`clamp(420px, 44vw, 660px)`, opcionalmente redimensionable con un handle de `4px` en el borde izquierdo) + botón **`⤢` Expandir** (pasa a ancho completo del workspace para ver la Ficha completa o un Tablero grande `12×8`) + botón **`✕` Cerrar**.

| Superficie | Qué renderiza | Mejora clave frente al diseño actual |
| --- | --- | --- |
| **Ficha** | **Ficha completa directamente acoplada**: barra superior de grupo (cambiar PJ + botón `+ Añadir PJ`), bloque vital (PG con barra, CA efectiva, Iniciativa, Velocidad, Dados de golpe, Oro, XP y botón `Subir nivel` si aplica), grilla de los **6 atributos** (`FUE..CAR` con modificador `tabular-nums`), pestañas internas limpias (`Resumen · Habilidades · Conjuros · Equipo`) y acciones rápidas (`Descanso corto`, `Descanso largo`, `Tienda`). | Elimina la duplicación entre mini-ficha apretada de `360px` y modal `CharacterSheetDialog`. |
| **Diario** | Barra de sub-vistas: **`Crónica`** (escena actual + resúmenes de sesión + exportar/copiar), **`Pistas`** (desbloqueadas + hechos de memoria editables), **`PNJs`** (disposición, afinidad, recuerdos y voz por NPC), **`Registro`** (eventos en lenguaje natural agrupados por ronda, sin LLM) y **`Log`** (solo visible si `showDevEventLog` está activo en Desarrollador). | Consolida toda la memoria y registro de campaña en una sola superficie coherente. |
| **Tablero** | El **Tablero Fase 1 (`HUD-03`)** completo: grilla por coordenadas, fichas arquitectónicas arrastrables + tap-to-move, regla 5e Chebyshev con línea SVG, tiza visual opcional y pie de iniciativa. Con **`⤢`** se expande a pantalla completa (`100dvh`) y vuelve al panel dividido al presionar `⤢` o `Esc`. | Permite mover fichas y medir **mientras leés al DM y redactás tu acción** en la misma pantalla. |

---

## 3. Modal de Ajustes reorganizado (2 columnas)

Reemplaza el scroll único de `907` líneas de `apps/web/components/settings-panel.tsx` por un modal centrado de **`min(94vw, 780px)` × `min(84svh, 580px)`** dividido en dos paneles:

- **Columna izquierda (`208px`, `bg-sidebar`):**
  - Buscador en vivo (`Buscar ajuste…`): filtra instantáneamente todas las opciones por título o descripción (ej. escribir *"voz"* o *"tokens"* salta directo a los controles relevantes).
  - 6 categorías con ícono y borde activo izquierdo (`border-l-2 border-l-primary bg-primary/[0.06]`):

| Categoría | Controles incluidos (100% paridad con la app actual) |
| --- | --- |
| **1. Cuenta y acceso** | Perfil del usuario (avatar, nombre, email), estado de acceso (`Autorizado / Whitelist` vs `Invitado`), botón iniciar/cerrar sesión, resumen de tier y capacidades habilitadas (modelos de pago, Dice v2, voz TTS). |
| **2. Apariencia y sonido** | Tema (`Claro / Oscuro / Sistema`), efectos de sonido de interfaz (Sensory UI on/off), velocidad del streaming de texto (`Lenta / Normal / Rápida / Sin pausa`), atajo rápido a `Restablecer preferencias`. |
| **3. Motor DM e IA** | Selector de modelo de texto (`Whale`, `Dice v2 · Beta`, modelos gratuitos/whitelist con candado claro para invitados), esfuerzo de razonamiento (`Apagado / Bajo / Medio / Alto` con descripción de impacto en latencia/créditos), aviso cuando el modelo no usa razonamiento o cuando el motor v2 fija Pass 1/Pass 2 en servidor. |
| **4. Voz y narración (TTS)** | Switch maestro `Activar voz del DM`, selector de motor (`Fish / Drama 3 / HeyGen`), velocidad (`0.9x / 1.0x / 1.15x`), `Auto-reproducir al terminar turno`, y sub-bloque plegable/limpio de **Casting multi-voz** (Narrador `speaker 0` + restaurar por defecto + los 5 arquetipos de NPC). Gate limpio para invitados con CTA directo a Cuenta. |
| **5. Atajos de teclado** | Tabla limpia por grupo: Navegación (`Ctrl+B` sidebar, `Alt+1/2/3` Ficha/Diario/Tablero, `P` o `Ctrl+,` Ajustes), Mesa (`Alt+M` dictado, `D` sonido, `N` tema) y Tablero (`V/M/T`, `↑↓←→`, `+/-`, `0`, `Esc`). |
| **6. Desarrollador** | Switch maestro `Mostrar herramientas de desarrollador` + los 5 switches individuales (`Medidor de contexto LLM`, `Termómetro de tensión`, `Cronómetro de respuesta`, `Vista de razonamiento en mensajes`, `Historial técnico Log y seq`) + botón `Restablecer todos los ajustes`. |

- **Regla de fila de ajuste:** cada opción usa una fila horizontal limpia (`label` + `description` a la izquierda, control a la derecha) dentro de grupos con borde `1px` `border-border` y separadores `border-border/60` — sin tarjetas anidadas dentro de tarjetas.

---

## 4. Comportamiento Responsive (Desktop · Tablet · Móvil `390px`)

| Breakpoint | Sidebar izquierda | Escenario central | Panel derecho (`Ficha/Diario/Tablero`) | Modal de Ajustes |
| --- | --- | --- | --- | --- |
| **Desktop (`≥1200px`)** | Fija, colapsable (`248px` ↔ `52px`) | `flex-1` (min `420px`) | Acoplado a la derecha (`460px–560px`) + `⤢` pantalla completa | 2 columnas (`780×580px`) |
| **Tablet (`768px–1199px`)** | Rail colapsado `52px` por defecto (expande como overlay) | `flex-1` | Acoplado `420px` o overlay si <1024px | 2 columnas (`92vw`) |
| **Móvil (`<768px`, `390×844`)** | Drawer modal izquierdo abierto desde botón `☰` del top bar | 100% ancho, composer en safe-area inferior (`16px` font-size) | Overlay `100dvh` con selector superior `Ficha · Diario · Tablero` + `✕` | Full-height sheet con tabs horizontales arriba + buscador |

---

## 5. Mapa de migración desde el código actual

| Archivo actual | Cambio propuesto en el rework |
| --- | --- |
| `apps/web/components/chat.tsx` | Refactorizar el shell externo a grid/flex de 3 zonas (`AppSidebar` + `ChatStage` + `WorkspacePanel`) con estado unificado `rightSurface: "ficha" \| "diario" \| "tablero" \| null` y `rightExpanded: boolean`. |
| `apps/web/components/game/chat-header.tsx` | Simplificar radicalmente a un top bar central mínimo (menú móvil, título de campaña/escena, chip de sala remota y botón toggle del panel derecho). |
| `apps/web/components/game/campaign-selector.tsx` | Absorber su lista de campañas, búsqueda, borrado e importación de packs dentro del nuevo `apps/web/components/game/app-sidebar.tsx` (rail colapsable). |
| `apps/web/components/game/game-sidebar.tsx` + `character-sheet-dialog.tsx` | Unificar en `apps/web/components/game/workspace-panel.tsx` renderizando **Ficha completa** (sin modal duplicado), **Diario** (Crónica/Pistas/PNJs/Registro/Log) y **Tablero** (`tactical-board.tsx`). |
| `apps/web/components/settings-panel.tsx` | Rediseñar al modal de 2 columnas con búsqueda y 6 categorías, absorbiendo `ThemeToggle`, `SoundToggle` y el resumen de `AuthButton` (manteniendo sus atajos `D`, `N`, `P`). |
| `apps/web/components/game/welcome-screen.tsx` | Adaptar la portada al escenario central estilo chatbot moderno (disparada por `+ Nueva campaña` o al iniciar sin conversación activa). |
| `AGENTS.md` §2 y `DESIGN.md` §8 | Actualizar las referencias de shell cuando se apruebe e implemente el rework (manteniendo intactas las invariantes de reglas, `rollAuthority`, Zod v3/v4 y papel/tinta). |

---

## 6. Nota sobre geometría (`rounded-none` vs píldoras de las capturas)

En las capturas de referencia (Grok y Gemini), los inputs y botones usan bordes redondeados (`rounded-full` / `rounded-xl`). En [`DESIGN.md`](../../DESIGN.md) §4 la identidad de Dungeons define `--radius: 0rem` (*todo recto, papel y tinta*).

El prototipo [`mockup-rework-app.html`](./mockup-rework-app.html) aplica la **nueva arquitectura completa** manteniendo la **geometría recta de Dungeons** por defecto, e incluye un interruptor rápido (**Recto `0px`** vs **Suave `10px`**) en la barra de revisión para que puedas comparar ambos sabores en vivo y decidir cuál sentís mejor antes de pasar a código.
