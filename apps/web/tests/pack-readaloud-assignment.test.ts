import { describe, expect, it } from "vitest";

// El CLI es ESM puro: se importa el .mjs tal cual (TS resuelve JS del monorepo).
import {
  assignReadAloudBoxes,
  buildReadAloudClassifyInput,
  resolveReadAloudChoice,
} from "../../../scripts/chapter-synthesis.mjs";

type Scene = { id: string; titleEs: string; summaryEs: string; readAloudEs?: string | null; readAloudPage?: number | null };
type Box = { page: number; text: string };

const scenes = (): Scene[] => [
  { id: "orilla", titleEs: "La orilla del río Brumoso", summaryEs: "El grupo llega a un embarcadero envuelto en niebla.", readAloudEs: null },
  { id: "empalizada", titleEs: "La empalizada", summaryEs: "Troncos atados con sogas y un portón negro de hollín.", readAloudEs: null },
  { id: "barcaza", titleEs: "La barcaza", summaryEs: "Una barcaza amarrada espera a los viajeros.", readAloudEs: null },
];

const boxes: Box[] = [
  { page: 12, text: "El río Brumoso se extiende como una lámina de estaño bajo un cielo sin sol." },
  { page: 13, text: "La empalizada aparece entre la niebla como una mandíbula de troncos atados con sogas." },
];

describe("PACK-01 · asignación de cajas por llamada dedicada", () => {
  it("resuelve el número 1-based que devuelve el modelo", () => {
    expect(resolveReadAloudChoice({ sceneNumber: 2, confidence: 0.9 }, scenes()).index).toBe(1);
  });

  it("rechaza números fuera de rango y respuestas vacías", () => {
    expect(resolveReadAloudChoice({ sceneNumber: 0 }, scenes()).index).toBeNull();
    expect(resolveReadAloudChoice({ sceneNumber: 4 }, scenes()).index).toBeNull();
    expect(resolveReadAloudChoice(null, scenes()).index).toBeNull();
  });

  it("acepta un título con prefijo único aunque cambien acentos o mayúsculas", () => {
    expect(
      resolveReadAloudChoice({ sceneTitle: "la orilla del rio brumoso", confidence: 1 }, scenes()).index,
    ).toBe(0);
    expect(resolveReadAloudChoice({ sceneTitle: "La barcaza" }, scenes()).index).toBe(2);
  });

  it("copia el texto literal de la fuente y no el que devuelve el modelo", async () => {
    const list = scenes();
    const { assigned, unassigned } = await assignReadAloudBoxes({
      scenes: list,
      boxes,
      classify: async (box: Box) => ({
        sceneNumber: box.page === 12 ? 1 : 2,
        // El modelo "parafrasea": lo que importa es que ese texto no se guarde.
        textEs: "El río Brumoso se extiende como una lámina de estaño... (reescrito)",
      }),
    });

    expect(assigned).toHaveLength(2);
    expect(unassigned).toHaveLength(0);
    expect(list[0].readAloudEs).toBe(boxes[0].text);
    expect(list[0].readAloudPage).toBe(12);
    expect(list[1].readAloudEs).toBe(boxes[1].text);
    expect(list[1].readAloudPage).toBe(13);
    expect(list[0].readAloudEs).not.toContain("reescrito");
  });

  it("concatena las cajas que caen en la misma escena sin perder texto", async () => {
    const list = scenes();
    const { assigned, unassigned } = await assignReadAloudBoxes({
      scenes: list,
      boxes: [...boxes, { page: 14, text: "Otra descripción que también cae en la orilla." }],
      classify: async (box: Box) => ({ sceneNumber: box.page === 13 ? 2 : 1, confidence: 0.8 }),
    });

    expect(assigned).toHaveLength(3);
    expect(unassigned).toHaveLength(0);
    expect(list[0].readAloudEs).toContain(boxes[0].text);
    expect(list[0].readAloudEs).toContain("Otra descripción que también cae en la orilla.");
    expect((assigned[2] as { merged?: boolean }).merged).toBe(true);
  });

  it("si el modelo responde null, la caja queda sin asignar (no se inventa)", async () => {
    const { assigned, unassigned } = await assignReadAloudBoxes({
      scenes: scenes(),
      boxes,
      classify: async () => ({ sceneNumber: null, confidence: 0.2 }),
    });
    expect(assigned).toHaveLength(0);
    expect(unassigned).toHaveLength(2);
  });

  it("un error de red en una caja no aborta el resto", async () => {
    const list = scenes();
    const { assigned, unassigned } = await assignReadAloudBoxes({
      scenes: list,
      boxes,
      classify: async (box: Box) => {
        if (box.page === 12) throw new Error("timeout");
        return { sceneNumber: 2 };
      },
    });
    expect(assigned).toHaveLength(1);
    expect(unassigned[0].reason).toContain("timeout");
  });

  it("arma el prompt con las escenas numeradas y el párrafo", () => {
    const input = buildReadAloudClassifyInput(scenes(), boxes[0]);
    expect(input).toContain("1. La orilla del río Brumoso");
    expect(input).toContain("3. La barcaza");
    expect(input).toContain("PÁRRAFO (página 12)");
    expect(input).toContain(boxes[0].text);
  });
});
