/**
 * Extracción híbrida de PDF a páginas estructuradas.
 *
 * Reparto de responsabilidades:
 *   - LiteParse (2.x): capa de texto, OCR, orden de lectura, clasificación de
 *     bloques (heading / paragraph / table / figure) y filtrado de furniture.
 *   - Este módulo: reconstruye por coordenadas lo que el detector de tablas
 *     reparte mal, y extrae el bloque de estadísticas campo por campo.
 *
 * El table block de LiteParse trae el encabezado correcto pero las celdas de
 * valores corridas ("9" y "(-1)" en columnas distintas) y, en esta build,
 * `textItemIndices` vacío. Por eso la tabla se rearma desde los items de la
 * página, anclando las columnas en la fila de encabezado.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { LiteParse } from "@llamaindex/liteparse";

import {
  extractReadAloud,
  findAbilityTable,
  findAbilityTableInPage,
  groupIntoRows,
  linesFromItems,
  pageSignals,
  parseStatblock,
  splitColumns,
} from "./layout.mjs";

const SCHEMA = "pdf2pack/pages@1";

function ocriaNanoDir() {
  const candidates = [
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "liteparse", "models", "ocria-nano") : null,
    path.join(os.homedir(), ".local", "share", "liteparse", "models", "ocria-nano"),
  ];
  return candidates.find((dir) => dir && existsSync(dir)) ?? null;
}

function resolveTableModel() {
  if (process.env.LITEPARSE_TABLE_MODEL) return process.env.LITEPARSE_TABLE_MODEL;
  const dir = ocriaNanoDir();
  const candidate = dir ? path.join(dir, "tablenet.onnx") : null;
  return candidate && existsSync(candidate) ? candidate : undefined;
}

function tableToMarkdown(rows) {
  if (rows.length === 0) return "";
  const escape = (cell) => String(cell ?? "").replace(/\|/g, "\\|").trim();
  const width = Math.max(...rows.map((row) => row.length));
  const padded = rows.map((row) => {
    const cells = row.map(escape);
    while (cells.length < width) cells.push("");
    return cells;
  });
  const [header, ...body] = padded;
  return [
    `| ${header.join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
    ...body.map((row) => `| ${row.join(" | ")} |`),
  ].join("\n");
}

/**
 * Markdown de la página a partir de los bloques clasificados, en su orden de
 * lectura. La tabla se sustituye por la reconstruida: la del detector parte
 * celdas y fusiona columnas, y una estructura equivocada es peor que ninguna.
 */
export function markdownFromBlocks(page, abilityTable) {
  const blocks = page.blocks;
  if (!blocks || blocks.length === 0) return "";

  const parts = [];
  let tableEmitted = false;

  for (const block of blocks) {
    switch (block.kind) {
      case "heading": {
        const level = Math.min(6, Math.max(1, block.level ?? 2));
        if (block.text?.trim()) parts.push(`${"#".repeat(level)} ${block.text.trim()}`);
        break;
      }
      case "paragraph": {
        if (block.text?.trim()) parts.push(block.text.trim());
        break;
      }
      case "list_item": {
        const text = block.text?.trim();
        if (text) parts.push(`${block.ordered ? `${block.marker ?? "1"}.` : "-"} ${text}`);
        break;
      }
      case "code": {
        const text = (block.lines ?? [block.text ?? ""]).join("\n").trim();
        if (text) parts.push(`\`\`\`${block.lang ?? ""}\n${text}\n\`\`\``.trim());
        break;
      }
      case "table": {
        if (abilityTable && !tableEmitted) {
          parts.push(tableToMarkdown([abilityTable.header, abilityTable.values]));
          tableEmitted = true;
        } else if (block.header && block.rows) {
          const rows = [
            block.header.map((cell) => cell.text),
            ...block.rows.map((row) => row.map((cell) => cell.text)),
          ];
          parts.push(tableToMarkdown(rows));
          tableEmitted = true;
        }
        break;
      }
      default:
        break;
    }
  }

  // Si el detector no clasificó la tabla pero la encontramos posicionalmente,
  // se agrega al final del bloque de estadísticas (después del párrafo de CA).
  if (abilityTable && !tableEmitted) {
    const anchor = parts.findIndex((part) => /Clase de Armadura/i.test(part));
    const table = tableToMarkdown([abilityTable.header, abilityTable.values]);
    if (anchor >= 0) parts.splice(anchor + 1, 0, table);
    else parts.push(table);
  }

  return parts.join("\n\n").trim();
}

export async function extractPages(options) {
  const pdfPath = path.resolve(options.pdfPath);
  if (!existsSync(pdfPath)) throw new Error(`No existe el PDF: ${pdfPath}`);

  const parser = new LiteParse({
    ocrEnabled: options.ocr !== false,
    ocrBackend: ocriaNanoDir() ? "ocria-nano" : "tesseract",
    targetPages: options.pages,
    ...(options.maxPages ? { maxPages: options.maxPages } : {}),
    extractBlocks: true,
    tableModel: resolveTableModel(),
    keepHeadersFooters: false,
    normalizePunctuation: false,
    quiet: options.quiet !== false,
    numWorkers: options.workers ?? Math.max(2, os.cpus().length - 2),
    continueOnPageError: true,
    ocrFailureFatal: false,
  });

  const startedAt = Date.now();
  const result = await parser.parse(pdfPath);
  const elapsedMs = Date.now() - startedAt;

  const pages = (result.pages ?? []).map((page) => {
    const textItems = page.textItems ?? [];
    const { gutter, columns } = splitColumns(textItems, page.width);

    // Detección por columna: en una página a dos columnas, mezclar los items
    // hace que el statblock de una columna lea el texto de la otra.
    // La tabla de características se busca primero en la página completa: los
    // statblocks ocupan el ancho entero y un corte por columnas la parte al medio.
    let abilityTable = findAbilityTableInPage(textItems);

    let statblock = null;
    const lines = [];
    for (const column of columns) {
      lines.push(...linesFromItems(column));
      statblock ??= parseStatblock(linesFromItems(column));
      if (!abilityTable) abilityTable = findAbilityTable(groupIntoRows(column));
    }

    // La tabla de la página pertenece al statblock de la página: si el parser
    // por columna no la vio (los statblocks son a todo el ancho), se usa la
    // detección a nivel página.
    if (statblock && abilityTable?.abilities) {
      statblock.abilities = abilityTable.abilities;
      delete statblock.abilityIssue;
    }

    const markdown = markdownFromBlocks(page, abilityTable);
    const readAloud = extractReadAloud(markdown);

    return {
      page: page.pageNum,
      pageLabel: page.pageLabel ?? null,
      signals: {
        ...pageSignals({ text: lines.map((line) => line.text).join("\n"), textItems, blocks: page.blocks }),
        boldRuns: markdown.split("**").length >> 1,
      },
      markdown,
      lineCount: lines.length,
      tables: (page.blocks ?? [])
        .filter((block) => block.kind === "table")
        .map((block) => ({
          columns: block.header?.length ?? 0,
          rows: block.rows?.length ?? 0,
          ragged: (block.rows ?? []).some((row) => row.length !== (block.header ?? []).length),
          corrected: Boolean(abilityTable),
        })),
      abilityTable: abilityTable
        ? { header: abilityTable.header, values: abilityTable.values, abilities: abilityTable.abilities ?? null, issue: abilityTable.issue ?? null }
        : null,
      statblock,
      readAloud,
    };
  });

  const stats = pages.reduce(
    (acc, page) => {
      acc.chars += page.markdown.length;
      acc.headings += page.signals.headings;
      acc.tables += page.tables.length;
      acc.raggedTables += page.tables.filter((table) => table.corrected).length;
      acc.statblocks += page.statblock ? 1 : 0;
      acc.abilityTables += page.abilityTable?.abilities ? 1 : 0;
      acc.scanned += page.signals.scanned ? 1 : 0;
      return acc;
    },
    { chars: 0, headings: 0, tables: 0, raggedTables: 0, statblocks: 0, abilityTables: 0, scanned: 0 },
  );

  const buffer = readFileSync(pdfPath);
  const tableModel = resolveTableModel();

  return {
    schema: SCHEMA,
    source: {
      file: path.basename(pdfPath),
      bytes: statSync(pdfPath).size,
      sha256: createHash("sha256").update(buffer).digest("hex"),
      totalPages: result.totalPages ?? pages.length,
      selectedPages: pages.map((page) => page.page),
    },
    compiler: {
      tool: "@dungeons/pdf2pack",
      version: "0.1.0",
      extractor: "liteparse-api+positional",
      ocr: options.ocr !== false,
      tableModel: tableModel ? path.basename(tableModel) : null,
      elapsedMs,
      generatedAt: new Date().toISOString(),
    },
    stats,
    pageErrors: result.pageErrors ?? [],
    pages,
  };
}
