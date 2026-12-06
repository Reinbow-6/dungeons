import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPELL_TRANSLATIONS_ES } from '../dist/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const spellsPath = path.resolve(here, '../src/data/5e-SRD-Spells.json');
const spells = JSON.parse(readFileSync(spellsPath, 'utf8'));

const missing = spells.filter((s) => {
  const tr = SPELL_TRANSLATIONS_ES[s.index];
  return !tr || typeof tr.nameEs !== 'string' || tr.nameEs.trim().length === 0;
});

if (missing.length > 0) {
  console.error(`Faltan ${missing.length} traducciones de conjuros SRD:`);
  for (const sp of missing) {
    console.error(`- ${sp.index} (${sp.name})`);
  }
  process.exit(1);
}

console.log(`OK: ${spells.length}/${spells.length} conjuros traducidos.`);
