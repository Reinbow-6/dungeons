# Atribución de Material de Terceros

This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

---

## Precedencia de reglas (SRD 5.2.1 vs 5.1)

Cuando cualquier dataset externo o material de referencia heredado de la versión 5.1 (por ejemplo, datos provenientes de `5e-bits/5e-srd-api` en `packages/5e-database`) entre en conflicto con el **SRD 5.2.1**:

1. **SRD 5.2.1 prevalece siempre** como fuente normativa de mecánicas, terminología, acciones, descansos, conjuros y condiciones.
2. En particular, la condición de **Agotamiento (*Exhaustion*)** sigue las reglas del SRD 5.2.1 (cada nivel impone una penalización acumulada de `-2` a las pruebas de d20 / *D20 Tests*).
3. Toda adaptación o traducción en español en `packages/srd` y `packages/rules` respeta estrictamente el texto y reglas vigentes de SRD 5.2.1.

---

## Iconos de juego: Elderberry Inn Icons (MIT)

Los iconos temáticos de datos de juego (condiciones, tipos de daño, niveles de conjuro, tipos de acción, clases y conjuros ilustrados) servidos desde `apps/web/public/icons/elderberry/` provienen de **Elderberry Inn Icons** (`dnd5e-icons`) de **Anais Lalovi**, disponibles en https://github.com/anaislalovi/dnd5e-icons y licenciados bajo la **MIT License** (uso comercial permitido).

Adaptaciones aplicadas sobre los archivos originales: renombrado canónico (el repo original contiene los typos `deaftened` → `deafened` e `inconscious` → `unconscious`; `SPELL LEVELS/N.svg` → `spell-levels/level-N.svg`) y recoloreado en tiempo de render vía CSS mask con `currentColor` (los SVG originales se shippean sin fill propio). El catálogo adoptado y su integración están en `apps/web/components/game/elderberry-icon.tsx`.
