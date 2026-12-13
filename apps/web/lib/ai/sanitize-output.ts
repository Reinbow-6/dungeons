import type { StreamTextTransform, TextStreamPart, ToolSet } from "ai";

/**
 * Algunos modelos (DeepSeek vía OpenRouter) filtran su formato interno de
 * tool-calling como texto plano cuando el proveedor no lo parsea:
 *
 *   <|DSML|invoke name="update_npc">
 *   <|DSML|parameter name="npcId" string="true">...</|DSML|parameter>
 *   </|DSML|invoke>
 *
 * Esos bloques nunca son narración: contaminan el historial, se muestran al
 * jugador y el modelo los vuelve a leer en el siguiente turno.
 */

const DSML_BLOCK =
  /<\s*[|｜]{1,2}\s*DSML\s*[|｜]\s*invoke[^>]*>[\s\S]*?<\s*\/\s*[|｜]{1,2}\s*DSML\s*[|｜]\s*invoke\s*>/gi;
const DSML_UNCLOSED =
  /<\s*[|｜]{1,2}\s*DSML\s*[|｜]\s*invoke[^>]*>[\s\S]*$/i;
const LEFTOVER_CONTROL_TAG = /<\s*\/?\s*[|｜]{1,2}\s*[A-Za-z_][^>]*>/g;

/** Quita bloques DSML y etiquetas de control sueltas de un texto completo. */
export function stripModelControlTokens(text: string): string {
  if (!text || !/[|｜]/.test(text)) return text;
  const cleaned = text
    .replace(DSML_BLOCK, "")
    .replace(DSML_UNCLOSED, "")
    .replace(LEFTOVER_CONTROL_TAG, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return cleaned.trim();
}

const OPEN_MARKER = /<\s*[|｜]{1,2}\s*DSML\s*[|｜]\s*invoke[^>]*>/i;
const CLOSE_MARKER = /<\s*\/\s*[|｜]{1,2}\s*DSML\s*[|｜]\s*invoke\s*>/i;
/** Prefijo parcial de un marcador al final del buffer (`<`, `<|`, `<|D`...). */
const PARTIAL_MARKER = /<\s*[|｜]*\s*(?:D(?:S(?:M(?:L)?)?)?)?\s*$/i;

/**
 * Transform de stream que descarta los bloques DSML mientras llegan los
 * deltas, sin cortar la narración que los rodea. Mantiene un buffer corto
 * para no emitir medio marcador.
 */
export function createControlTokenTransform<
  TOOLS extends ToolSet,
>(): StreamTextTransform<TOOLS> {
  return () => {
    let buffer = "";
    let dropping = false;
    let lastDeltaId = "";

    return new TransformStream<TextStreamPart<TOOLS>, TextStreamPart<TOOLS>>({
      transform(part, controller) {
        if (part.type !== "text-delta") {
          controller.enqueue(part);
          return;
        }

        lastDeltaId = part.id || lastDeltaId;
        buffer += part.text;
        let visible = "";

        for (;;) {
          if (dropping) {
            const close = CLOSE_MARKER.exec(buffer);
            if (!close || close.index === undefined) {
              // Conservamos la cola del buffer por si `</|DSML|invoke>` llega partido entre chunks.
              if (buffer.length > 40) {
                buffer = buffer.slice(-40);
              }
              break;
            }
            buffer = buffer.slice(close.index + close[0].length);
            dropping = false;
            continue;
          }

          const open = OPEN_MARKER.exec(buffer);
          if (open && open.index !== undefined) {
            visible += buffer.slice(0, open.index);
            const rest = buffer.slice(open.index);
            const close = CLOSE_MARKER.exec(rest);
            if (close && close.index !== undefined) {
              buffer = rest.slice(close.index + close[0].length);
              continue;
            }
            dropping = true;
            buffer = rest.length > 40 ? rest.slice(-40) : rest;
            break;
          }

          const partial = PARTIAL_MARKER.exec(buffer);
          if (partial && partial.index !== undefined) {
            visible += buffer.slice(0, partial.index);
            buffer = buffer.slice(partial.index);
            break;
          }

          visible += buffer;
          buffer = "";
          break;
        }

        if (visible.length > 0) {
          controller.enqueue({ ...part, text: visible });
        }
      },
      flush(controller) {
        if (!dropping && buffer.length > 0 && lastDeltaId) {
          controller.enqueue({
            type: "text-delta",
            id: lastDeltaId,
            text: buffer,
          });
        }
        buffer = "";
        dropping = false;
      },
    });
  };
}

/** Sanitiza las partes de texto de un mensaje antes de persistirlo o mostrarlo. */
export function stripControlTokensFromParts<
  T extends { type: string; text?: unknown },
>(parts: readonly T[]): T[] {
  return parts.map((part) => {
    if (part.type !== "text" || typeof part.text !== "string") return part;
    const cleaned = stripModelControlTokens(part.text);
    return { ...part, text: cleaned };
  });
}