#!/usr/bin/env node
/**
 * pdf2pack — extractor híbrido PDF -> páginas estructuradas.
 *
 *   pdf2pack extract <pdf> --pages "10-12,19-28" --out pages.json
 *   pdf2pack compare <pages.json> <extracted.json>
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { extractPages } from "./extract.mjs";

const USAGE = `Uso:
  pdf2pack extract <pdf> [opciones]

Opciones:
  --pages <rangos>    Páginas 1-based (ej: "10-12,19-28")
  --out <ruta>        Archivo JSON de salida (default: <pdf>.pages.json)
  --no-ocr            No ejecutar OCR en páginas sin capa de texto
  --workers <n>       Workers de OCR (default: núcleos - 2)
  --help              Esta ayuda

  pdf2pack compare <pages.json> <extracted.json>
`;

function parseArgs(argv) {
  const args = { command: argv[0] ?? null, pdfPath: null, pages: undefined, out: null, ocr: true, workers: undefined, positional: [] };
  for (let i = 1; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") args.command = "help";
    else if (arg === "--pages") args.pages = argv[++i];
    else if (arg === "--out") args.out = argv[++i];
    else if (arg === "--no-ocr") args.ocr = false;
    else if (arg === "--workers") args.workers = Number(argv[++i]) || undefined;
    else if (arg.startsWith("--")) throw new Error(`Argumento desconocido: ${arg}`);
    else if (!args.pdfPath) args.pdfPath = arg;
    else args.positional.push(arg);
  }
  return args;
}

async function commandExtract(args) {
  if (!args.pdfPath) throw new Error("Falta el PDF.");
  const data = await extractPages({
    pdfPath: args.pdfPath,
    pages: args.pages,
    ocr: args.ocr,
    workers: args.workers,
  });

  const outPath = path.resolve(args.out ?? `${args.pdfPath}.pages.json`);
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(data, null, 1), "utf8");

  const { stats } = data;
  console.log(`páginas      ${data.pages.length} / ${data.source.totalPages}`);
  console.log(`caracteres   ${stats.chars}`);
  console.log(`encabezados  ${stats.headings}`);
  console.log(`tablas       ${stats.tables} (irregulares ${stats.raggedTables})`);
  console.log(`statblocks   ${stats.statblocks} (tabla de características OK ${stats.abilityTables})`);
  console.log(`escaneadas   ${stats.scanned}`);
  if ((stats.abilityIssues ?? []).length > 0) {
    console.log(`problemas    ${stats.abilityIssues.map((i) => `p.${i.page}: ${i.issue}`).join(" · ")}`);
  }
  console.log(`tiempo       ${(data.compiler.elapsedMs / 1000).toFixed(1)} s`);
  console.log(`salida       ${outPath}`);
}

function commandCompare(args) {
  const [nextPath, legacyPath] = [args.pdfPath, args.positional[0]];
  if (!nextPath || !legacyPath) throw new Error("Uso: pdf2pack compare <pages.json> <extracted.json>");
  if (!existsSync(nextPath)) throw new Error(`No existe: ${nextPath}`);
  if (!existsSync(legacyPath)) throw new Error(`No existe: ${legacyPath}`);

  const next = JSON.parse(readFileSync(nextPath, "utf8"));
  const legacy = JSON.parse(readFileSync(legacyPath, "utf8"));
  const legacyPages = new Map(legacy.pages.map((page) => [page.page, page]));

  const rows = next.pages.map((page) => {
    const old = legacyPages.get(page.page);
    return {
      page: page.page,
      oldChars: old?.chars ?? 0,
      newChars: page.markdown.length,
      headings: page.signals.headings,
      tables: page.tables.length,
      statblock: page.statblock ? "sí" : "",
      abilities: page.abilityTable?.abilities ? "OK" : page.abilityTable?.issue ? "ERROR" : "",
    };
  });

  const pad = (value, width) => String(value).padStart(width);
  console.log(`${pad("pág", 5)}${pad("chars viejo", 12)}${pad("chars nuevo", 12)}${pad("head", 5)}${pad("tablas", 7)}${pad("stat", 5)}  habilidades`);
  for (const row of rows) {
    console.log(
      `${pad(row.page, 5)}${pad(row.oldChars, 12)}${pad(row.newChars, 12)}${pad(row.headings, 5)}${pad(row.tables, 7)}${pad(row.statblock, 5)}  ${row.abilities}`,
    );
  }
  const total = rows.reduce(
    (acc, row) => ({
      oldChars: acc.oldChars + row.oldChars,
      newChars: acc.newChars + row.newChars,
      headings: acc.headings + row.headings,
      tables: acc.tables + row.tables,
    }),
    { oldChars: 0, newChars: 0, headings: 0, tables: 0 },
  );
  console.log(`\ntotal: ${total.oldChars} -> ${total.newChars} chars · ${total.headings} encabezados · ${total.tables} tablas`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.command || args.command === "help") {
    console.log(USAGE);
    return;
  }
  if (args.command === "extract") return commandExtract(args);
  if (args.command === "compare") return commandCompare(args);
  throw new Error(`Comando desconocido: ${args.command}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
