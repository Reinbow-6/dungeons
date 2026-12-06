# Skills de diseño (repo-local)

Estas skills son de **Emil Kowalski** — [emilkowalski/skills](https://github.com/emilkowalski/skills)
(MIT, ver `emil-skills-LICENSE`). Se copiaron tal cual, sin editar, desde el commit
`f2a50de` (2026-12-02).

Viven en el repo, y no en un perfil de agente, por tres motivos:

1. Se versionan con el proyecto: la regla viaja con el código.
2. El formato es el mismo que leen Antigravity, Claude Code, Codex y Hermes (SKILL.md).
   Un solo lugar, todos los agentes.
3. Se cargan solo cuando el agente trabaja en este repo (`hermes skills trust` ya está
   aplicado; Hermes detecta `./.agents/skills`).

| Skill | Para qué |
|---|---|
| `emil-design-eng` | La general: motion + criterio, cuando no hay una skill más específica |
| `learn-taste` | Cierra una sesión convirtiendo tus correcciones en reglas dentro de `DESIGN.md` |
| `break-ui` | Peor caso real: nombres largos, contadores grandes, listas vacías, emoji |
| `prototype` | Varias versiones distintas de una pieza, con switcher para elegir |
| `mobile-native` | Los detalles que hacen que en el teléfono se sienta app y no web |
| `review-animations` | Revisión estricta de motion (curvas, duración, origen, performance) |
| `pick-ui-library` | Elegir dependencia con criterio, en vez de instalar la primera del ranking |

Para actualizarlas:

```bash
git clone --depth 1 https://github.com/emilkowalski/skills.git /tmp/emil-skills
cp -r /tmp/emil-skills/skills/<nombre> .agents/skills/<nombre>
```

El contrato visual del proyecto está en [`DESIGN.md`](../../DESIGN.md) — estas skills
proponen, pero lo que manda es ese archivo.
