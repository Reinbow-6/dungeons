import { describe, expect, it } from "vitest";

import {
  buildNarrativeStyleDirective,
  normalizeNarrativeStyle,
} from "@/lib/ai/narrative-style";
import {
  DEFAULT_APP_SETTINGS,
  normalizeAppSettings,
} from "@/lib/settings/app-settings";

describe("modo de narración conciso (TDAH-friendly)", () => {
  it("normaliza valores desconocidos a estándar", () => {
    expect(normalizeNarrativeStyle("concise")).toBe("concise");
    expect(normalizeNarrativeStyle("standard")).toBe("standard");
    expect(normalizeNarrativeStyle(undefined)).toBe("standard");
    expect(normalizeNarrativeStyle("adhd")).toBe("standard");
    expect(normalizeNarrativeStyle(42)).toBe("standard");
  });

  it("no inyecta directiva para el estilo estándar", () => {
    expect(buildNarrativeStyleDirective("standard")).toBe("");
  });

  it("inyecta reglas de brevedad y de combate de una línea para el estilo conciso", () => {
    const directive = buildNarrativeStyleDirective("concise");
    expect(directive).toContain("CONCISO");
    expect(directive).toContain("TDAH-friendly");
    expect(directive).toContain("máximo 2 oraciones");
    expect(directive).toContain("sin descripciones sensoriales");
    expect(directive).toContain("En combate activo");
    expect(directive).toContain("UNA sola línea");
    expect(directive).toContain("no anuncies ningún turno");
    expect(directive).toContain("nunca agregues efectos");
    // El narrador nunca recibe instrucciones de reglas: solo estilo.
    expect(directive.toLowerCase()).not.toContain("declare_check");
  });

  it("persiste el estilo en los app settings con default estándar", () => {
    expect(DEFAULT_APP_SETTINGS.narrativeStyle).toBe("standard");
    expect(normalizeAppSettings({}).narrativeStyle).toBe("standard");
    expect(
      normalizeAppSettings({ narrativeStyle: "concise" }).narrativeStyle,
    ).toBe("concise");
    expect(
      normalizeAppSettings({ narrativeStyle: "otro" }).narrativeStyle,
    ).toBe("standard");
  });
});
