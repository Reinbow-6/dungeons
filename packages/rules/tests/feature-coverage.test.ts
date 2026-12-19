import { describe, expect, it } from 'vitest';
import {
  auditFeatureCoverage,
  CLASS_PROGRESSION_SPECS,
  FEATURE_COVERAGE_REGISTRY,
  SRD_FEATS_521,
  SUBCLASS_SPECS,
} from '../src/index.js';

describe('Tanda 10A · Registro de cobertura de rasgos SRD 5.2.1', () => {
  it('clasifica el 100% de rasgos de clase, subclase y dotes sin dejar Nv. 1–5 diferidos', () => {
    const audit = auditFeatureCoverage();
    expect(audit.missingIds).toEqual([]);
    expect(audit.deferredLowTierIds).toEqual([]);
    expect(audit.totalTracked).toBeGreaterThanOrEqual(80);
  });

  it('cubre las 12 subclases oficiales SRD 5.2.1 (1 por clase) y las 10 dotes', () => {
    expect(Object.keys(SUBCLASS_SPECS)).toHaveLength(12);
    const classIds = new Set(Object.values(SUBCLASS_SPECS).map((s) => s.classId));
    expect(classIds.size).toBe(Object.keys(CLASS_PROGRESSION_SPECS).length);
    expect(Object.keys(SRD_FEATS_521)).toHaveLength(10);
    for (const id of Object.keys(SRD_FEATS_521)) {
      expect(FEATURE_COVERAGE_REGISTRY[id]).toBeDefined();
    }
  });
});
