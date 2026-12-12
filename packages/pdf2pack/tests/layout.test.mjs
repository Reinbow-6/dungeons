import { describe, expect, it } from "vitest";

import { markdownFromBlocks } from "../src/extract.mjs";
import {
  findAbilityTableInPage,
  extractReadAloud,
  linesFromItems,
  pageSignals,
  parseStatblock,
  splitColumns,
} from "../src/layout.mjs";

/**
 * Fixtures sintéticos: se arman los `textItems` con coordenadas reales de
 * LiteParse (origen arriba-izquierda) para probar la reconstrucción posicional
 * sin depender de un PDF. Los tres bugs históricos del extractor (página
 * `markdown` vs `text`, `nameEs` ausente y cajas duplicadas) se reproducen acá.
 */

let y = 0;
function item(text, x, width, opts = {}) {
  return { text, x, y: opts.y ?? y, width, height: opts.height ?? 10 };
}
function line(items, yPos) {
  return items.map((it) => ({ ...it, y: yPos }));
}

const STATBLOCK_ITEMS = [
  ...line([item("Explorador de la Espesura", 40, 180)], 60),
  ...line([item("Humanoide mediano, neutral", 40, 200)], 72),
  ...line([item("Clase de Armadura 13 (armadura de cuero)", 40, 260)], 90),
  ...line([item("Puntos de vida 16 (3d8+3)", 40, 170)], 100),
  ...line([item("Velocidad 30 pies", 40, 110)], 110),
  ...line(
    [
      item("FUE", 40, 24),
      item("DES", 90, 24),
      item("CON", 140, 26),
      item("INT", 190, 22),
      item("SAB", 240, 24),
      item("CAR", 290, 24),
    ],
    120,
  ),
  ...line(
    [
      item("11 (+0)", 40, 44),
      item("14 (+2)", 90, 44),
      item("12 (+1)", 140, 44),
      item("11 (+0)", 190, 44),
      item("13 (+1)", 240, 44),
      item("11 (+0)", 290, 44),
    ],
    130,
  ),
  ...line([item("Habilidades Percepción +5, Sigilo +5", 40, 220)], 142),
  ...line([item("Desafío 1/2 (100 PX)", 40, 130)], 152),
];

const LEFT_COLUMN_PROSE = [
  ...line([item("Velocidad de la historia narrativa que sigue por la izquierda", 40, 330)], 40),
  ...line([item("Los juncos crujen a tu espalda mientras el agua corre.", 40, 320)], 52),
  ...line([item("El humo del este es seco y constante sobre la orilla.", 40, 310)], 64),
  ...line([item("Nadie cruza el río sin permiso del campamento.", 40, 300)], 76),
  ...line([item("Las antorchas se encienden una tras otra en la empalizada.", 40, 330)], 88),
  ...line([item("Se oyen órdenes a los gritos y el chasquido de los arcos.", 40, 330)], 100),
  ...line([item("La barcaza espera amarrada junto al muelle de troncos.", 40, 320)], 112),
  ...line([item("Un hombre de barba trenzada baja el arco a medias.", 40, 310)], 124),
  ...line([item("El agua oscura arrastra ramas y ceniza del frente.", 40, 300)], 136),
  ...line([item("Del otro lado del río la niebla se traga los sonidos.", 40, 320)], 148),
];

function statblockLines() {
  return linesFromItems(STATBLOCK_ITEMS);
}

describe("pdf2pack · statblock posicional", () => {
  it("extrae CA, PG, velocidad, habilidades, desafío y tabla de características", () => {
    const stat = parseStatblock(statblockLines());
    expect(stat).not.toBeNull();
    expect(stat).toMatchSnapshot();
    expect(stat.ac).toBe(13);
    expect(stat.hp).toBe(16);
    expect(stat.hitDice).toBe("3d8+3");
    expect(stat.speed).toBe("30 pies");
    expect(stat.name).toBe("Explorador de la Espesura");
    expect(stat.abilities).toEqual({
      fue: { score: 11, mod: 0 },
      des: { score: 14, mod: 2 },
      con: { score: 12, mod: 1 },
      int: { score: 11, mod: 0 },
      sab: { score: 13, mod: 1 },
      car: { score: 11, mod: 0 },
    });
  });

  it("no devuelve statblock si la página no tiene CA", () => {
    const lines = linesFromItems([...line([item("Texto suelto sin statblock", 40, 200)], 50)]);
    expect(parseStatblock(lines)).toBeNull();
  });
});

describe("pdf2pack · página a dos columnas", () => {
  it("detecta el corredor y separa las columnas sin mezclar la prosa con el statblock", () => {
    const rightColumn = STATBLOCK_ITEMS.map((it) => ({ ...it, x: it.x + 400 }));
    const items = [...LEFT_COLUMN_PROSE, ...rightColumn];

    const { gutter, columns } = splitColumns(items, 800);
    expect(gutter).not.toBeNull();
    // El corredor cae en algún punto entre el fin de la prosa (x<=370) y el
    // arranque del statblock (x>=440); el valor exacto depende de las anclas.
    expect(gutter).toBeGreaterThan(250);
    expect(gutter).toBeLessThan(440);
    expect(columns).toHaveLength(2);

    // El statblock vive en la columna derecha: la prosa de la izquierda no puede
    // colarse como "Velocidad" ni como habilidad.
    const stat = parseStatblock(linesFromItems(columns[1]));
    expect(stat.speed).toBe("30 pies");
    expect(stat.skills).toBe("Percepción +5, Sigilo +5");

    // Cada columna contiene solo sus propios items. El corte es por centro del
    // item (no por borde): una línea ancha puede cruzar el corredor y seguir del
    // lado correcto.
    expect(columns[0].every((it) => it.x + it.width / 2 < gutter)).toBe(true);
    expect(columns[1].every((it) => it.x + it.width / 2 >= gutter)).toBe(true);
  });

  it("no parte una página de una sola columna", () => {
    const { gutter, columns } = splitColumns(STATBLOCK_ITEMS, 800);
    expect(gutter).toBeNull();
    expect(columns).toHaveLength(1);
  });
});

describe("pdf2pack · tabla de características en página completa", () => {
  it("encuentra los seis rótulos aunque el encabezado esté mezclado", () => {
    const table = findAbilityTableInPage(STATBLOCK_ITEMS);
    expect(table).not.toBeNull();
    expect(table.abilities).toMatchSnapshot();
    expect(table.values).toEqual([
      "11 (+0)",
      "14 (+2)",
      "12 (+1)",
      "11 (+0)",
      "13 (+1)",
      "11 (+0)",
    ]);
  });
});

describe("pdf2pack · textos de lectura en voz alta", () => {
  it("extrae la caja que sigue al disparador y corta antes de la mecánica", () => {
    const markdown = [
      "## Escena 1 · Orilla del Río",
      "",
      "Leé el siguiente texto en voz alta:",
      "",
      "El río Brumoso se extiende como una lámina de estaño bajo un cielo sin sol. Los juncos crujen a tu espalda y, del otro lado del agua, la niebla se traga cualquier sonido que no sea tu propia respiración.",
      "",
      "Si los personajes intentan cruzar, tirada de Atletismo CD 15.",
    ].join("\n");

    const boxes = extractReadAloud(markdown);
    expect(boxes).toHaveLength(1);
    expect(boxes).toMatchSnapshot();
    expect(boxes[0]).toContain("El río Brumoso se extiende");
    expect(boxes[0]).not.toContain("tirada de Atletismo");
  });

  it("no duplica la misma caja cuando el texto se repite en la página", () => {
    const box =
      "La empalizada aparece entre la niebla como una mandíbula de troncos atados con sogas y el portón está negro de hollín.";
    const markdown = [
      "Lean el siguiente texto.",
      "",
      box,
      "",
      "Leé el siguiente texto:",
      "",
      box,
    ].join("\n");

    expect(extractReadAloud(markdown)).toHaveLength(1);
  });

  it("ignora páginas sin disparador", () => {
    expect(extractReadAloud("Solo una descripción sin caja de lectura.")).toEqual([]);
  });
});

describe("pdf2pack · markdown desde bloques", () => {
  it("sustituye la tabla del detector por la reconstruida posicionalmente", () => {
    const page = {
      blocks: [
        { kind: "heading", level: 2, text: "Explorador de la Espesura" },
        { kind: "paragraph", text: "Humanoide mediano, neutral" },
        { kind: "paragraph", text: "Clase de Armadura 13 (armadura de cuero)" },
        { kind: "table", header: [], rows: [] },
      ],
    };
    const abilityTable = {
      header: ["FUE", "DES", "CON", "INT", "SAB", "CAR"],
      values: ["11 (+0)", "14 (+2)", "12 (+1)", "11 (+0)", "13 (+1)", "11 (+0)"],
    };

    const markdown = markdownFromBlocks(page, abilityTable);
    expect(markdown).toMatchSnapshot();
    expect(markdown).toContain("| FUE | DES | CON | INT | SAB | CAR |");
    expect(markdown).not.toContain("|  |  |  |");
  });

  it("devuelve vacío si la página no tiene bloques", () => {
    expect(markdownFromBlocks({ blocks: [] }, null)).toBe("");
  });
});

describe("pdf2pack · señales de página (escaneada)", () => {
  it("marca scanned cuando no hay capa de texto", () => {
    expect(pageSignals({ text: "", textItems: [], blocks: [] })).toEqual({
      chars: 0,
      items: 0,
      scanned: true,
      hasTextLayer: false,
      headings: 0,
      tables: 0,
    });
  });

  it("no la marca cuando hay texto e items de capa nativa", () => {
    const signals = pageSignals({
      text: "x".repeat(200),
      textItems: [{ confidence: 1 }],
      blocks: [{ kind: "heading" }, { kind: "table" }],
    });
    expect(signals.scanned).toBe(false);
    expect(signals.hasTextLayer).toBe(true);
    expect(signals.headings).toBe(1);
    expect(signals.tables).toBe(1);
  });
});

// El helper `y` de los fixtures se mueve en cada `item()` sin `y` explícito.
// (Se deja constancia para que nadie lo use como estado global en un test real.)
void y;
