# @dungeons/pdf2pack

Extractor híbrido de PDF a páginas estructuradas para el compilador de AdventurePacks.

```
pdf2pack extract <pdf> --pages "10-12,19-28" --out pages.json
pdf2pack compare <pages.json> <extracted-legacy.json>
```

## Reparto de responsabilidades

| etapa | quién | por qué |
| --- | --- | --- |
| capa de texto, OCR, orden de lectura, bloques | LiteParse 2.x | resuelve columnas, furniture y páginas escaneadas |
| tablas y statblocks | este paquete | el detector de tablas reparte mal las celdas; las coordenadas de cada item sí aciertan |

Salida (`pdf2pack/pages@1`): por página, `markdown` (prosa con jerarquía, tabla de
características reconstruida), `abilityTable` validada contra su propio encabezado,
`statblock` con CA/PG/velocidad/salvaciones/CR/atributos, y `signals` para detectar
páginas vacías o sin capa de texto.

## Reglas

- Una tabla con celdas mal asignadas se reemplaza, nunca se publica como está: una
  estructura equivocada es peor que ninguna.
- Un statblock sin CA o PG se descarta (`null`), no se completa con defaults.
- Los niveles de encabezado y las negritas salen de la fuente real del PDF (tamaño y
  nombre), no de heurísticas sobre el texto plano.
- Los campos de una línea se toman del primer match: más abajo hay rasgos que empiezan
  igual ("Velocidad de vuelo…") y pisarían el valor real.

## Dependencias

`@llamaindex/liteparse` (Apache-2.0; sus modelos OCR/layout pesan ~78 MB y se bajan con
`npx lit models pull ocria-nano`). Los pesos de esos modelos tienen su propia licencia
(RAIL-M), distinta de la del código: leerla antes de redistribuir.
