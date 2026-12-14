import { describe, expect, it } from 'vitest';
import { lookupRulesDetailed, resolveSpellQuery } from '../src/index.js';

describe('AUD-E1: un match no-fuzzy global vence al fuzzy del pool conocido', () => {
  it('resuelve "heal" al conjuro real aunque el jugador solo conozca "hex"', () => {
    const res = resolveSpellQuery('heal', ['hex']);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.spell.index).toBe('heal');
      expect(res.spell.nameEs).toBe('Sanar');
      expect(res.knownByCaster).toBe(false);
      expect(res.matchedBy).toBe('exact');
    }
  });

  it('sigue priorizando el match exacto del pool conocido', () => {
    const res = resolveSpellQuery('hex', ['hex']);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.spell.index).toBe('hex');
      expect(res.knownByCaster).toBe(true);
      expect(res.matchedBy).toBe('exact');
    }
  });

  it('mantiene el fuzzy del pool conocido cuando el global no tiene match no-fuzzy', () => {
    const res = resolveSpellQuery('hexx', ['hex']);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.spell.index).toBe('hex');
      expect(res.matchedBy).toBe('fuzzy');
      expect(res.knownByCaster).toBe(true);
    }
  });

  it('resuelve "heal" sin knownSpells', () => {
    const res = resolveSpellQuery('heal');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.spell.index).toBe('heal');
      expect(res.knownByCaster).toBe(true);
    }
  });

  it('no deja que el fuzzy conocido tape un alias/prefix global real', () => {
    // 'guiding' es prefijo único de guiding-bolt en el pool global; el pool
    // conocido ('hex') solo podría empatar por fuzzy.
    const res = resolveSpellQuery('guiding', ['hex']);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.spell.index).toBe('guiding-bolt');
      expect(res.knownByCaster).toBe(false);
    }

    // 'heal' es un conjuro REAL: el prefix conocido no debe ganarle.
    const typo = resolveSpellQuery('heal', ['healing-word']);
    expect(typo.ok).toBe(true);
    if (typo.ok) {
      expect(typo.spell.index).toBe('heal');
      expect(typo.knownByCaster).toBe(false);
    }
  });

  it('conserva alias, nombres en español y prefijos con knownSpells', () => {
    const alias = resolveSpellQuery('escudo', ['shield']);
    expect(alias.ok).toBe(true);
    if (alias.ok) {
      expect(alias.spell.index).toBe('shield');
      expect(alias.matchedBy).toBe('alias');
      expect(alias.knownByCaster).toBe(true);
    }

    const esName = resolveSpellQuery('bola de fuego', ['hex']);
    expect(esName.ok).toBe(true);
    if (esName.ok) {
      expect(esName.spell.index).toBe('fireball');
      expect(esName.knownByCaster).toBe(false);
    }

    const prefix = resolveSpellQuery('fuego', ['hex']);
    expect(prefix.ok).toBe(true);
    if (prefix.ok) {
      expect(prefix.spell.index).toBe('faerie-fire');
      expect(prefix.matchedBy).toBe('prefix');
    }

    const garbage = resolveSpellQuery('zzzzzzzz');
    expect(garbage.ok).toBe(false);
  });
});

describe('AUD-E2: index + category busca primero en la colección pedida', () => {
  it('resuelve el conjuro Shield con category "spell"', () => {
    const res = lookupRulesDetailed({ query: 'shield', index: 'shield', category: 'spell' });
    expect(res.results).toHaveLength(1);
    expect(res.results[0]?.category).toBe('spell');
    expect(res.results[0]?.index).toBe('shield');
    expect(res.results[0]?.nameEs).toBe('Escudo arcano');
    expect(res.hintEs).toBeUndefined();
  });

  it('sin category conserva la precedencia histórica (equipment primero)', () => {
    const res = lookupRulesDetailed({ query: 'shield', index: 'shield' });
    expect(res.results).toHaveLength(1);
    expect(res.results[0]?.category).toBe('equipment');
    expect(res.results[0]?.nameEs).toBe('Escudo');
  });

  it('con category "equipment" sigue devolviendo el escudo', () => {
    const res = lookupRulesDetailed({ query: 'shield', index: 'shield', category: 'equipment' });
    expect(res.results).toHaveLength(1);
    expect(res.results[0]?.category).toBe('equipment');
    expect(res.results[0]?.nameEs).toBe('Escudo');
  });

  it('resuelve fire-bolt como spell (regresión)', () => {
    const res = lookupRulesDetailed({ query: 'fire-bolt', index: 'fire-bolt', category: 'spell' });
    expect(res.results).toHaveLength(1);
    expect(res.results[0]?.category).toBe('spell');
    expect(res.results[0]?.index).toBe('fire-bolt');
  });

  it('mantiene el hint de "existe como X, no como Y" cuando la categoría pedida no lo tiene', () => {
    const res = lookupRulesDetailed({ query: 'fire-bolt', index: 'fire-bolt', category: 'equipment' });
    expect(res.results).toHaveLength(0);
    expect(res.hintEs).toBe('«fire-bolt» existe como spell, no como equipment.');

    const unknown = lookupRulesDetailed({ query: 'nope', index: 'nope', category: 'spell' });
    expect(unknown.results).toHaveLength(0);
    expect(unknown.hintEs).toBeTruthy();
  });
});
