#!/usr/bin/env node
/**
 * Compara packs compilados con el mismo material y distinto modelo.
 *
 *   node scripts/compare-packs.mjs a.json b.json [--pages pages.json]
 *
 * `--pages` es el `pages.json` de pdf2pack: sirve para verificar si el
 * bestiario del pack coincide con los valores leídos del PDF (CA y PG), que es
 * la métrica que detecta si el modelo "mejoró" los números de memoria.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const PLACEHOLDER_PATTERNS = [
  /indicio relevante/i,
  /aporta informaci[oó]n/i,
  /^escena clave/i,
  /^contenido de/i,
  /^lore relevante/i,
];

function loadPack(file) {
  const pack = JSON.parse(readFileSync(file, "utf8"));
  const scenes = Object.values(pack.scenes ?? {});
  const clues = scenes.flatMap((scene) => scene.clues ?? []);
  const gates = scenes.reduce(
    (sum, scene) => sum + Object.keys(scene.transitionRequirements ?? {}).length,
    0,
  );
  const proseChars = scenes.reduce(
    (sum, scene) =>
      sum + (scene.summaryEs?.length ?? 0) + (scene.narrativeHookEs?.length ?? 0),
    0,
  );

  const placeholders = [
    ...clues.filter((clue) => PLACEHOLDER_PATTERNS.some((re) => re.test(clue.descriptionEs ?? ""))),
    ...clues.filter((clue) => PLACEHOLDER_PATTERNS.some((re) => re.test(clue.tacticalEffectEs ?? ""))),
    ...scenes.filter((scene) => PLACEHOLDER_PATTERNS.some((re) => re.test(scene.summaryEs ?? ""))),
  ].length;

  return {
    file,
    id: pack.id,
    bytes: JSON.stringify(pack).length,
    scenes: scenes.length,
    clues: clues.length,
    gates,
    epilogues: (pack.epilogueSceneIds ?? []).length,
    bestiary: (pack.bestiary ?? []).length,
    lorebook: (pack.lorebook ?? []).length,
    npcs: (pack.npcMinds ?? []).length,
    proseChars,
    prosePerScene: scenes.length ? Math.round(proseChars / scenes.length) : 0,
    placeholders,
    pack,
  };
}

function bestiaryFidelity(pack, reference) {
  const byName = new Map(
    reference.map((stat) => [(stat.name ?? "").toLowerCase(), stat]),
  );
  let checked = 0;
  let acOk = 0;
  let hpOk = 0;
  for (const creature of pack.bestiary ?? []) {
    const key = (creature.nameEs ?? "").toLowerCase();
    const ref = byName.get(key);
    if (!ref) continue;
    checked += 1;
    if (ref.ac !== null && creature.ac === ref.ac) acOk += 1;
    if (ref.hp !== null && creature.hp === ref.hp) hpOk += 1;
  }
  return { checked, acOk, hpOk };
}

const args = process.argv.slice(2);
const pagesFlag = args.indexOf("--pages");
const reference = pagesFlag >= 0 && args[pagesFlag + 1]
  ? JSON.parse(readFileSync(args[pagesFlag + 1], "utf8")).pages
      .filter((page) => page.statblock)
      .map((page) => page.statblock)
  : [];
const files = args.filter((arg, index) => !arg.startsWith("--") && index !== pagesFlag + 1);

if (files.length === 0) {
  console.error("Uso: node scripts/compare-packs.mjs <packA.json> [packB.json …] [--pages pages.json]");
  process.exit(1);
}

const rows = files.filter((file) => existsSync(file)).map((file) => {
  const base = loadPack(path.resolve(file));
  return { ...base, fidelity: reference.length ? bestiaryFidelity(base.pack, reference) : null };
});

const cols = [
  ["modelo", (r) => r.id.replace(/^eval-/, "")],
  ["escenas", (r) => r.scenes],
  ["pistas", (r) => r.clues],
  ["compuertas", (r) => r.gates],
  ["epílogos", (r) => r.epilogues],
  ["criaturas", (r) => r.bestiary],
  ["lore", (r) => r.lorebook],
  ["NPCs", (r) => r.npcs],
  ["chars/escena", (r) => r.prosePerScene],
  ["placeholders", (r) => r.placeholders],
  ["CA ok", (r) => (r.fidelity ? `${r.fidelity.acOk}/${r.fidelity.checked}` : "—")],
  ["PG ok", (r) => (r.fidelity ? `${r.fidelity.hpOk}/${r.fidelity.checked}` : "—")],
  ["KB", (r) => Math.round(r.bytes / 1024)],
];

const widths = cols.map(([label, get]) =>
  Math.max(label.length, ...rows.map((row) => String(get(row)).length)),
);

console.log(cols.map(([label], index) => label.padEnd(widths[index])).join("  "));
console.log(widths.map((width) => "-".repeat(width)).join("  "));
for (const row of rows) {
  console.log(cols.map(([, get], index) => String(get(row)).padEnd(widths[index])).join("  "));
}

for (const row of rows) {
  const missing = [
    !row.scenes ? "sin escenas" : null,
    row.gates === 0 ? "sin compuertas" : null,
    row.placeholders > 0 ? `${row.placeholders} placeholders` : null,
    reference.length && row.fidelity?.checked === 0 ? "bestiario no coincide por nombre" : null,
  ].filter(Boolean);
  if (missing.length) console.log(`\n${row.id}: ${missing.join(" · ")}`);
}
