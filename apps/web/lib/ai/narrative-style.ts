/**
 * Estilo de narración del DM (ajuste de mesa, por jugador).
 *
 * - `standard`: narración atmosférica completa (comportamiento histórico).
 * - `concise`:  modo corto y directo pensado para mesas con poca paciencia /
 *               TDAH-friendly: 2-3 oraciones en exploración y, en combate, una
 *               sola línea con el resultado del turno (sin descripciones).
 *
 * El estilo solo afecta al Narrador (v1 / Pass 2 de Dice v2): el Árbitro
 * Mecánico (Pass 1) nunca lo recibe, así que no cambia ninguna regla.
 */

export type NarrativeStyle = "standard" | "concise";

export const NARRATIVE_STYLES: ReadonlyArray<{
  id: NarrativeStyle;
  label: string;
  hint: string;
}> = [
  {
    id: "standard",
    label: "Estándar",
    hint: "Narración atmosférica completa, con diálogos y descripción de escena.",
  },
  {
    id: "concise",
    label: "Conciso",
    hint: "Respuestas cortas y directas; en combate, solo una línea con el resultado del turno.",
  },
];

export const DEFAULT_NARRATIVE_STYLE: NarrativeStyle = "standard";

export function normalizeNarrativeStyle(raw: unknown): NarrativeStyle {
  return raw === "concise" ? "concise" : DEFAULT_NARRATIVE_STYLE;
}

/**
 * Bloque de directiva que se inyecta en el prompt del Narrador. Devuelve "" para
 * el estilo estándar (no cambia el prompt ni la caché existente).
 */
export function buildNarrativeStyleDirective(style: NarrativeStyle): string {
  if (style !== "concise") return "";
  return `## Estilo de narración: CONCISO (TDAH-friendly)
- Priorizá claridad, ritmo y datos accionables. En exploración: máximo 2 oraciones por turno (35 palabras o menos), sin descripciones sensoriales ni de clima, y sin recapitular lo ya narrado.
- Cada turno: qué cambió (un hecho concreto) y qué puede hacer el jugador ahora.
- Diálogos: una sola línea por PNJ (15 palabras o menos). Sin monólogos.
- En combate activo (el estado muestra Combate activo): NO describas el entorno ni repitas lo que hicieron los PJ. Escribí UNA sola línea (20 palabras o menos) con el resultado concreto del turno (quién actuó y qué le pasó a quién). Nombra al combatiente activo SOLO si la resolución del turno confirma un cambio de turno (combat_next_turn); si no lo confirma, no anuncies ningún turno. Nada más: sin citas, sin diálogos, sin cierres poéticos.
- Usá solo hechos presentes en la resolución del turno: nunca agregues efectos, objetivos ni nombres que no figuren ahí (si nadie quedó afectado, no digas que sí).`;
}
