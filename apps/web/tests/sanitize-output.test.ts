import type { TextStreamPart, ToolSet } from "ai";
import { describe, expect, it } from "vitest";

import {
  createControlTokenTransform,
  stripControlTokensFromParts,
  stripModelControlTokens,
} from "@/lib/ai/sanitize-output";

const DSML_BLOCK = [
  '<|DSML|invoke name="update_npc">',
  '<|DSML|parameter name="npcId" string="true">explorador_espesura_2</|DSML|parameter>',
  '<|DSML|parameter name="name" string="true">Vigía Rendido</|DSML|parameter>',
  "</|DSML|invoke>",
].join("\n");

async function collectText(
  chunks: readonly string[],
): Promise<string> {
  const input = new ReadableStream<TextStreamPart<ToolSet>>({
    start(controller) {
      for (const text of chunks) {
        controller.enqueue({ type: "text-delta", id: "t1", text });
      }
      controller.close();
    },
  });
  const transform = createControlTokenTransform<ToolSet>()({
    tools: {} as ToolSet,
    stopStream: () => {},
  });
  const reader = input.pipeThrough(transform).getReader();
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.type === "text-delta") out += value.text;
  }
  return out;
}

describe("sanitize-output · marcado DSML filtrado por el proveedor", () => {
  it("quita el bloque DSML y conserva la narración alrededor", () => {
    const raw = `La espada cae al barro.\n\n${DSML_BLOCK}\n\nLa mujer susurra una tregua.`;
    const clean = stripModelControlTokens(raw);
    expect(clean).toContain("La espada cae al barro.");
    expect(clean).toContain("La mujer susurra una tregua.");
    expect(clean).not.toContain("DSML");
    expect(clean).not.toContain("update_npc");
  });

  it("soporta la barra vertical fullwidth (｜) que emite el modelo", () => {
    const raw =
      "Antes.\n<｜DSML｜invoke name=\"update_npc\">\n<｜DSML｜parameter name=\"x\">1</｜DSML｜parameter>\n</｜DSML｜invoke>\nDespués.";
    const clean = stripModelControlTokens(raw);
    expect(clean).toBe("Antes.\n\nDespués.");
  });

  it("descarta un bloque DSML que quedó sin cerrar", () => {
    const raw = "Narración válida.\n<|DSML|invoke name=\"update_npc\">\n<|DSML|parameter name=\"x\">1";
    expect(stripModelControlTokens(raw)).toBe("Narración válida.");
  });

  it("no toca texto normal y devuelve vacío si solo había marcado", () => {
    const normal = "El río arrastra ceniza y el barro cruje bajo las botas.";
    expect(stripModelControlTokens(normal)).toBe(normal);
    expect(stripModelControlTokens(DSML_BLOCK)).toBe("");
  });

  it("sanitiza solo las partes de texto de un mensaje", () => {
    const parts = [
      { type: "text", text: `Hola.\n${DSML_BLOCK}` },
      { type: "tool-suggest_actions", output: { actions: [] } },
    ];
    const cleaned = stripControlTokensFromParts(parts);
    expect(cleaned[0]).toEqual({ type: "text", text: "Hola." });
    expect(cleaned[1]).toBe(parts[1]);
  });

  it("el transform corta el bloque aunque llegue partido entre deltas", async () => {
    const chunks = [
      "La niebla ",
      "<|DS",
      'ML|invoke name="update_npc">\n<|DSML|parameter name="x" string="true">1</|DSML|parameter>\n</|DSML|invoke>',
      "se cierra.",
    ];
    await expect(collectText(chunks)).resolves.toBe("La niebla se cierra.");
  });

  it("el transform emite la narración normal sin cambios", async () => {
    const chunks = ["El agua ", "sube ", "sin ruido."];
    await expect(collectText(chunks)).resolves.toBe("El agua sube sin ruido.");
  });

  it("el transform detecta el cierre </|DSML|invoke> aunque llegue partido entre chunks", async () => {
    const chunks = [
      "Antes ",
      '<|DSML|invoke name="update_npc">\n<|DSML|parameter name="x">',
      "contenido largo dentro del bloque DSML </|DS",
      "ML|invoke> Después.",
    ];
    await expect(collectText(chunks)).resolves.toBe("Antes  Después.");
  });
});