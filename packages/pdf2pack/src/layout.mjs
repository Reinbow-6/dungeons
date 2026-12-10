/**
 * Reconstrucción posicional de tablas y bloques de estadísticas.
 *
 * El markdown que produce LiteParse es excelente para prosa pero reparte mal las
 * celdas de tablas (parte "9 (-1)" en dos celdas, fusiona columnas). Como cada
 * item de texto trae x/y, acá se rearma la grilla desde las coordenadas: es
 * determinista y no depende de que el modelo de tablas acierte.
 */

const ABILITY_KEYS = ["fue", "des", "con", "int", "sab", "car"];
const ABILITY_LABELS = /^(FUE|FUERZA)\b.*\b(DES|DESTREZA)\b.*\b(CON|CONSTITUCI[OÓ]N)\b/i;
const CREATURE_TYPE =
  /^(Humanoide|No-muerto|Muerto viviente|Bestia|Drag[oó]n|Aberrante|Gigante|Infernal|Celestial|Elemental|Fe[eé]rico|Monstruosidad|Cieno|Planta|Aut[oó]mata|Constructo|Aparato|Objeto)\b/i;
const AC_LINE = /^Clase de Armadura\s+(\d+)/i;
const HP_LINE = /^Puntos de (?:vida|golpe)\s+(\d+)\s*(?:\(([^)]*)\))?/i;
const SPEED_LINE = /^Velocidad\s+(.+?)\.?$/i;
const SAVES_LINE = /^Tiradas de salvaci[oó]n\s+(.+?)\.?$/i;
const CR_LINE = /^(?:Desaf[ií]o|VD|CR)\s+([0-9/]+)\s*(?:\(([^)]*)\))?/i;
const SKILLS_LINE = /^Habilidades\s+(.+?)\.?$/i;

export function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

const centerX = (item) => item.x + (item.width ?? 0) / 2;
const centerY = (item) => item.y + (item.height ?? 0) / 2;

/**
 * Agrupa items en filas por cercanía vertical y los ordena de izquierda a
 * derecha. Las coordenadas de LiteParse tienen origen arriba-izquierda, así que
 * y crece hacia abajo: ascendente = de arriba hacia abajo.
 */
export function groupIntoRows(items, tolerance) {
  const usable = items.filter((item) => typeof item.text === "string" && item.text.trim());
  if (usable.length === 0) return [];

  const tol = tolerance ?? Math.max(2.5, median(usable.map((i) => i.height ?? 8)) * 0.55);
  const sorted = [...usable].sort((a, b) => centerY(a) - centerY(b) || a.x - b.x);

  const rows = [];
  let current = [];
  let currentY = centerY(sorted[0]);

  for (const item of sorted) {
    if (Math.abs(centerY(item) - currentY) <= tol) {
      current.push(item);
    } else {
      rows.push(current.sort((a, b) => a.x - b.x));
      current = [item];
      currentY = centerY(item);
    }
  }
  rows.push(current.sort((a, b) => a.x - b.x));
  return rows;
}

/** Líneas de texto con su geometría, para parsing determinista por línea. */
export function linesFromItems(items, tolerance) {
  return groupIntoRows(items, tolerance).map((row) => {
    const x0 = Math.min(...row.map((i) => i.x));
    const x1 = Math.max(...row.map((i) => i.x + (i.width ?? 0)));
    return {
      y: centerY(row[0]),
      x0,
      x1,
      text: row.map((i) => i.text).join(" ").replace(/\s+/g, " ").trim(),
      items: row,
    };
  });
}

function clusterAnchors(cells, gapThreshold) {
  const centers = cells.map((cell) => centerX(cell)).sort((a, b) => a - b);
  const anchors = [];
  for (const x of centers) {
    const last = anchors.at(-1);
    if (last !== undefined && x - last < gapThreshold) continue;
    anchors.push(x);
  }
  return anchors;
}

/**
 * Filas de la tabla, con una columna por ancla horizontal. Las anclas salen de
 * `anchorIndex` (por defecto la fila más ancha): usar la fila de encabezado es
 * más estable, porque la de valores puede venir partida en más items.
 * Devuelve celdas vacías cuando no hay tinta: nunca inventa contenido.
 */
export function rebuildTableRows(itemRows, options = {}) {
  if (itemRows.length === 0) return { anchors: [], rows: [] };
  const gapThreshold = options.gapThreshold ?? 14;

  const anchorRow =
    typeof options.anchorIndex === "number"
      ? itemRows[options.anchorIndex] ?? itemRows[0]
      : itemRows.reduce((a, b) => (b.length > a.length ? b : a), itemRows[0]);

  const anchors = clusterAnchors(anchorRow, gapThreshold);
  if (anchors.length === 0) return { anchors: [], rows: [] };

  const rows = itemRows.map((row) => {
    const cells = anchors.map(() => []);
    for (const item of row) {
      const x = centerX(item);
      let best = 0;
      for (let i = 1; i < anchors.length; i += 1) {
        if (Math.abs(x - anchors[i]) < Math.abs(x - anchors[best])) best = i;
      }
      cells[best].push(item);
    }
    return cells.map((group) =>
      group
        .sort((a, b) => a.x - b.x)
        .map((i) => i.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    );
  });

  return { anchors, rows };
}

const ABILITY_VALUE = /^(\d{1,2})\s*\(([-+]?\d+)\)$/;
const ABILITY_VALUE_BARE = /^\d{1,2}$/;

/**
 * Valida una tabla de características contra su propio encabezado: seis
 * columnas, seis valores numéricos con modificador. Si no cierra, se reporta
 * en lugar de devolver datos a medio mapear.
 */
export function validateAbilityRow(header, values) {
  if (header.length !== 6 || values.length !== 6) {
    return { ok: false, reason: `columnas ${header.length} / valores ${values.length}` };
  }
  const parsed = {};
  for (let i = 0; i < 6; i += 1) {
    const label = header[i].toUpperCase().slice(0, 3);
    const key = ABILITY_KEYS.find((k) => label === k.slice(0, 3).toUpperCase());
    const raw = values[i].replace(/\s+/g, " ").trim();
    const match = ABILITY_VALUE.exec(raw) ?? ABILITY_VALUE_BARE.exec(raw);
    if (!key || !match) return { ok: false, reason: `celda inválida "${raw}" en ${header[i]}` };
    const score = Number(match[1]);
    const mod = match[2] !== undefined ? Number(match[2]) : Math.floor((score - 10) / 2);
    parsed[key] = { score, mod };
  }
  return { ok: true, abilities: parsed };
}

/**
 * Tabla de características (FUE..CAR) buscada posicionalmente dentro de una
 * página. Las columnas se anclan en la fila de encabezado y la fila de valores
 * se recorta al ancho del encabezado, para que el texto de la otra columna del
 * libro no se cuele como una séptima celda.
 */
export function findAbilityTable(itemRows) {
  for (let r = 0; r < itemRows.length - 1; r += 1) {
    const headerItems = itemRows[r];
    const headerText = headerItems
      .map((i) => i.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (!ABILITY_LABELS.test(headerText)) continue;

    const x0 = Math.min(...headerItems.map((i) => i.x));
    const x1 = Math.max(...headerItems.map((i) => i.x + (i.width ?? 0)));
    const pad = 12;
    const valueItems = itemRows[r + 1].filter((item) => {
      const center = item.x + (item.width ?? 0) / 2;
      return center >= x0 - pad && center <= x1 + pad;
    });

    const { rows } = rebuildTableRows([headerItems, valueItems], { anchorIndex: 0 });
    const header = (rows[0] ?? []).filter((cell) => cell.length > 0);
    const values = rows[1] ?? [];
    const validated = validateAbilityRow(header, values.slice(0, header.length));
    if (validated.ok) {
      return { rowIndex: r, header, values: values.slice(0, header.length), abilities: validated.abilities };
    }
    return { rowIndex: r, header, values: values.slice(0, header.length), issue: validated.reason };
  }
  return null;
}

/** Detecta el corredor central de una página a dos columnas (o null). */
export function detectGutter(items, pageWidth) {
  const centers = items
    .map((item) => item.x + (item.width ?? 0) / 2)
    .sort((a, b) => a - b);
  let best = null;
  for (let i = 1; i < centers.length; i += 1) {
    const gap = centers[i] - centers[i - 1];
    const mid = (centers[i] + centers[i - 1]) / 2;
    if (gap < 12) continue;
    if (mid < pageWidth * 0.28 || mid > pageWidth * 0.72) continue;
    if (!best || gap > best.gap) best = { gap, mid };
  }
  return best?.mid ?? null;
}

/**
 * Parte los items en columnas. Una página a dos columnas mezclada en filas
 * arruina el parsing por línea: el statblock de la derecha termina leyendo el
 * texto de la izquierda como si fuera un campo suyo.
 */
export function splitColumns(items, pageWidth) {
  const gutter = detectGutter(items, pageWidth);
  if (gutter === null) return { gutter: null, columns: [items] };
  const left = items.filter((item) => item.x + (item.width ?? 0) / 2 < gutter);
  const right = items.filter((item) => item.x + (item.width ?? 0) / 2 >= gutter);
  if (left.length < 8 || right.length < 8) return { gutter: null, columns: [items] };
  return { gutter, columns: [left, right] };
}

const LABEL_TO_KEY = [
  [/^(FUE|FUERZA|STR)\b/i, "fue"],
  [/^(DES|DESTREZA|DEX)\b/i, "des"],
  [/^(CON|CONSTITUCI[OÓ]N)\b/i, "con"],
  [/^(INT|INTELIGENCIA)\b/i, "int"],
  [/^(SAB|SABIDUR[IÍ]A|WIS)\b/i, "sab"],
  [/^(CAR|CARISMA|CHA)\b/i, "car"],
];

/**
 * Busca la tabla de características en toda la página, aceptando que la fila de
 * encabezado esté mezclada con texto de otra columna: lo que importa es
 * encontrar los seis rótulos en orden, no que la línea empiece con FUE.
 *
 * Necesario porque los statblocks ocupan el ancho completo y cualquier corte
 * por columnas partiría la tabla al medio.
 */
export function findAbilityTableInPage(items) {
  const rows = groupIntoRows(items);
  for (let r = 0; r < rows.length - 1; r += 1) {
    const row = rows[r];
    const found = [];
    for (const item of row) {
      const key = LABEL_TO_KEY.find(([pattern]) => pattern.test(item.text.trim()))?.[1];
      if (!key) continue;
      if (found.some((entry) => entry.key === key)) continue;
      found.push({ key, item });
    }

    // Los seis rótulos, en orden de categoría.
    const ordered = [];
    for (const [, expected] of LABEL_TO_KEY.entries()) {
      const entry = found.find((candidate) => candidate.key === expected);
      if (!entry) break;
      ordered.push(entry);
    }
    if (ordered.length !== 6) continue;

    const startX = Math.min(...ordered.map((entry) => entry.item.x));
    const endX = Math.max(...ordered.map((entry) => entry.item.x + (entry.item.width ?? 0)));
    const pad = 22;
    const valueItems = rows[r + 1].filter((item) => {
      const center = item.x + (item.width ?? 0) / 2;
      return center >= startX - pad && center <= endX + pad;
    });

    const { rows: rebuilt } = rebuildTableRows(
      [ordered.map((entry) => entry.item), valueItems],
      { anchorIndex: 0 },
    );
    const header = (rebuilt[0] ?? []).filter((cell) => cell.length > 0);
    const values = (rebuilt[1] ?? []).slice(0, header.length);
    const validated = validateAbilityRow(header, values);
    return {
      rowIndex: r,
      header,
      values,
      abilities: validated.ok ? validated.abilities : null,
      issue: validated.ok ? null : validated.reason,
    };
  }
  return null;
}

/**
 * Bloque de estadísticas por líneas. Trabaja sobre líneas posicionales, no
 * sobre markdown: así "CA / PG / Velocidad" quedan en campos separados en vez
 * de un párrafo en negrita.
 *
 * Las líneas de una página a dos columnas mezclan ambas columnas, así que todo
 * se recorta al rango horizontal de la línea de CA: el statblock vive en una
 * sola columna y el texto de al lado no debe entrar como si fuera un campo.
 */
export function parseStatblock(lines) {
  const acIndex = lines.findIndex((line) => AC_LINE.test(line.text));
  if (acIndex === -1) return null;

  const acLine = lines[acIndex];
  const x0 = Math.min(...acLine.items.map((item) => item.x)) - 30;
  const x1 = Math.max(...acLine.items.map((item) => item.x + (item.width ?? 0))) + 30;

  const restrict = (line) => {
    const items = line.items.filter((item) => {
      const center = item.x + (item.width ?? 0) / 2;
      return center >= x0 && center <= x1;
    });
    if (items.length === 0) return null;
    const text = items.map((item) => item.text).join(" ").replace(/\s+/g, " ").trim();
    return text ? { ...line, text, items } : null;
  };

  const stat = { ac: null, hp: null, hitDice: null, speed: null, saves: null, skills: null, cr: null, crXp: null, name: null, typeLine: null, abilities: null };

  const local = [acLine, ...lines.slice(acIndex + 1, acIndex + 40)].map(restrict).filter(Boolean);
  for (const line of local) {
    const text = line.text;
    const ac = AC_LINE.exec(text);
    if (ac && stat.ac === null) stat.ac = Number(ac[1]);
    const hp = HP_LINE.exec(text);
    if (hp && stat.hp === null) {
      stat.hp = Number(hp[1]);
      stat.hitDice = hp[2] ?? null;
    }
    // Los campos de una sola línea se toman del primer match: más abajo hay
    // texto de rasgos que empieza igual ("Velocidad de vuelo…") y pisaría el
    // valor real.
    const speed = SPEED_LINE.exec(text);
    if (speed && stat.speed === null && speed[1].length <= 60) stat.speed = speed[1].trim();
    const saves = SAVES_LINE.exec(text);
    if (saves && stat.saves === null && saves[1].length <= 120) stat.saves = saves[1].trim();
    const skills = SKILLS_LINE.exec(text);
    if (skills && stat.skills === null && skills[1].length <= 200) stat.skills = skills[1].trim();
    const cr = CR_LINE.exec(text);
    if (cr && stat.cr === null) {
      stat.cr = cr[1];
      // El texto del PDF trae "5O PX" con letra O: se normaliza a cero.
      stat.crXp = cr[2] ? cr[2].replace(/[Oo](?=\s*PX|\s*$)/g, "0") : null;
    }
  }

  // Nombre y tipo: se miran las líneas inmediatamente anteriores a CA, en la
  // misma columna. El nombre es la primera línea corta que no sea el tipo.
  const before = lines
    .slice(Math.max(0, acIndex - 6), acIndex)
    .map(restrict)
    .filter(Boolean)
    .reverse();

  const NAME_LIKE = (text) =>
    text.length <= 60 &&
    /[A-ZÁÉÍÓÚÑ]/.test(text) &&
    !CREATURE_TYPE.test(text) &&
    !/[.:]$/.test(text) &&
    !/^(Clase de Armadura|Puntos de|Velocidad|Habilidades|Tiradas|Sentidos|Idiomas|Desaf)/i.test(text);

  for (let i = 0; i < before.length; i += 1) {
    if (CREATURE_TYPE.test(before[i].text)) {
      stat.typeLine = before[i].text;
      // El nombre puede venir partido en dos líneas ("ARMADURA ANIMADA DE" /
      // "STRAHD"): se juntan las que parezcan parte del nombre, en orden.
      const parts = [];
      for (let j = i + 1; j < Math.min(before.length, i + 3); j += 1) {
        if (!NAME_LIKE(before[j].text)) break;
        parts.unshift(before[j].text);
      }
      stat.name = parts.join(" ") || null;
      break;
    }
  }
  if (!stat.name) {
    const short = before.find((line) => NAME_LIKE(line.text) && line.text !== stat.typeLine);
    stat.name = short?.text ?? null;
  }

  const table = findAbilityTable(local.map((line) => line.items));
  if (table?.abilities) stat.abilities = table.abilities;
  if (table?.issue) stat.abilityIssue = table.issue;

  return stat.ac !== null || stat.hp !== null ? stat : null;
}

/**
 * Textos de lectura en voz alta ("boxed text") de una página: el párrafo que
 * sigue a "lee lo siguiente", "leé el siguiente texto" y variantes. Es el texto
 * que el módulo pide narrar casi literal al entrar a una escena.
 */
export function extractReadAloud(markdown) {
  const lines = String(markdown ?? "").split("\n");
  const TRIGGER = /(lee|leé|leer|lean)\s+(lo\s+|el\s+|la\s+)?(siguiente|siguientes)|read\s+the\s+following/i;
  const found = [];

  for (let i = 0; i < lines.length; i += 1) {
    if (!TRIGGER.test(lines[i])) continue;
    const collected = [];
    for (let j = i + 1; j < lines.length && collected.length < 3; j += 1) {
      const line = lines[j].trim();
      if (!line) continue;
      if (/^#{1,6}\s/.test(line)) break;
      if (line.length < 40) continue; // encabezado o rótulo suelto
      // El texto de lectura describe; cuando empieza la mecánica ("Si los
      // personajes…", "tirada de…", "CD 15") ya no es caja de lectura.
      if (/^(Si|Cuando)\s+(los|el|la|un)\s+(personajes|jugadores|grupo)\b/i.test(line)) break;
      if (/\b(tirada de|prueba de|CD \d+|salvación de)\b/i.test(line)) break;
      collected.push(line);
      if (collected.join(" ").length > 900) break;
    }
    const text = collected.join(" ").replace(/\s+/g, " ").trim();
    if (text.length < 80) continue;
    const key = text.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 80);
    if (found.some((existing) => existing.key === key)) continue;
    found.push({ key, text: text.slice(0, 1200) });
  }

  return found.map((entry) => entry.text);
}

/** Señales para decidir si una página necesita OCR o revisión. */
export function pageSignals(page) {
  const items = page.textItems ?? [];
  const chars = (page.text ?? "").length;
  return {
    chars,
    items: items.length,
    scanned: chars < 50,
    hasTextLayer: items.some((i) => (i.confidence ?? 1) >= 0.99),
    headings: (page.blocks ?? []).filter((b) => b.kind === "heading").length,
    tables: (page.blocks ?? []).filter((b) => b.kind === "table").length,
  };
}

export { ABILITY_KEYS, CREATURE_TYPE };
