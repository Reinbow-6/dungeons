#!/usr/bin/env node
/**
 * Lista los modelos de OpenRouter con precio y capacidades reales, para elegir
 * con datos en vez de con memoria.
 *
 *   node scripts/list-openrouter-models.mjs
 *   node scripts/list-openrouter-models.mjs --grep "gemini|claude|gpt" --min-ctx 200000
 *   node scripts/list-openrouter-models.mjs --max-out 5 --run
 *
 * Solo lista modelos que soportan `structured_outputs` (JSON Schema), que es lo
 * que necesita el compilador de packs. `--all` incluye el resto.
 *
 * Si el DNS del sistema está secuestrado (Telefónica devuelve 127.9.9.9 para
 * openrouter.ai), resuelve por DoH contra Cloudflare y conecta por IP fijando
 * el SNI, así funciona igual.
 */

import { existsSync, readFileSync } from "node:fs";
import https from "node:https";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const HOST = "openrouter.ai";
const MODELS_PATH = "/api/v1/models";

function loadApiKey() {
  if (process.env.OPENROUTER_API_KEY?.trim()) {
    return process.env.OPENROUTER_API_KEY.trim();
  }
  for (const rel of ["apps/web/.env.local", ".env.local", ".env"]) {
    const envPath = path.join(REPO_ROOT, rel);
    if (!existsSync(envPath)) continue;
    for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const m = /^\s*OPENROUTER_API_KEY\s*=\s*(.+)$/.exec(line);
      if (m) {
        const val = m[1].trim().replace(/^["']|["']$/g, "");
        if (val) return val;
      }
    }
  }
  return null;
}

async function resolveViaDoh(hostname) {
  for (const endpoint of [
    `https://1.1.1.1/dns-query?name=${hostname}&type=A`,
    `https://8.8.8.8/resolve?name=${hostname}&type=A`,
  ]) {
    try {
      const res = await fetch(endpoint, {
        headers: { accept: "application/dns-json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) continue;
      const json = await res.json();
      const answer = (json.Answer ?? []).find((a) => a.type === 1);
      if (answer?.data) return answer.data;
    } catch {
      // probamos el siguiente endpoint
    }
  }
  return null;
}

function getJsonWithIp(ip, apiKey) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        host: ip, // conectar por IP
        servername: HOST, // SNI correcto
        port: 443,
        path: MODELS_PATH,
        method: "GET",
        headers: {
          host: HOST, // Host header correcto
          accept: "application/json",
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        timeout: 30_000,
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          if (res.statusCode !== 200) {
            reject(new Error(`HTTP ${res.statusCode}: ${body.slice(0, 200)}`));
            return;
          }
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

async function fetchModels(apiKey) {
  try {
    const res = await fetch(`https://${HOST}${MODELS_PATH}`, {
      headers: apiKey ? { authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok) return { payload: await res.json(), via: "DNS del sistema" };
  } catch {
    // cae al fallback por DoH
  }
  const ip = await resolveViaDoh(HOST);
  if (!ip) throw new Error("sin resolución DNS (ni del sistema ni por DoH)");
  if (/^(127\.|10\.|0\.)/.test(ip)) {
    throw new Error(`el DNS devolvió una dirección inválida (${ip})`);
  }
  return { payload: await getJsonWithIp(ip, apiKey), via: `DoH → ${ip}` };
}

function parseArgs(argv) {
  const opts = { grep: null, minCtx: 0, maxOut: null, json: false, all: false, run: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--grep") opts.grep = new RegExp(argv[++i] ?? "", "i");
    else if (arg === "--min-ctx") opts.minCtx = Number(argv[++i]) || 0;
    else if (arg === "--max-out") opts.maxOut = Number(argv[++i]);
    else if (arg === "--json") opts.json = true;
    else if (arg === "--all") opts.all = true;
    else if (arg === "--run") opts.run = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(`Uso: node scripts/list-openrouter-models.mjs [opciones]

  --grep <regex>     Filtra por id del modelo
  --min-ctx <n>      Contexto mínimo (tokens)
  --max-out <usd>    Precio máximo de salida por millón de tokens
  --all              Incluye modelos sin structured_outputs
  --run              Agrega columna $/corrida (70k tokens in + 30k out)
  --json             Salida JSON en vez de tabla`);
      process.exit(0);
    }
  }
  return opts;
}

const perMillion = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n * 1_000_000 : null;
};
const fmt = (n, digits = 2) => (n === null ? "?" : `$${n.toFixed(digits)}`);

// Carga típica de una compilación con un loop de reparación.
const RUN_IN_TOKENS = 70_000;
const RUN_OUT_TOKENS = 30_000;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { payload, via } = await fetchModels(loadApiKey());

  const rows = payload.data
    .map((m) => {
      const sp = m.supported_parameters ?? [];
      return {
        id: m.id,
        ctx: m.context_length ?? 0,
        in: perMillion(m.pricing?.prompt),
        out: perMillion(m.pricing?.completion),
        cacheRead: perMillion(m.pricing?.input_cache_read),
        structured: sp.includes("structured_outputs"),
        tools: sp.includes("tools"),
        reasoning: sp.includes("reasoning"),
        maxOut: m.top_provider?.max_completion_tokens ?? null,
      };
    })
    .filter((r) => r.in !== null && r.out !== null)
    .filter((r) => (opts.all ? true : r.structured))
    .filter((r) => r.ctx >= opts.minCtx)
    .filter((r) => (opts.grep ? opts.grep.test(r.id) : true))
    .filter((r) => (opts.maxOut === null ? true : r.out <= opts.maxOut))
    .map((r) => ({
      ...r,
      run: (RUN_IN_TOKENS * r.in + RUN_OUT_TOKENS * r.out) / 1_000_000,
    }))
    .sort((a, b) => a.run - b.run);

  if (opts.json) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }

  console.log(
    `${rows.length} modelos · USD por millón de tokens · consultado ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC · vía ${via}\n`,
  );
  const head = `${"id".padEnd(52)}${"ctx".padStart(9)}${"in".padStart(8)}${"out".padStart(8)}${"cache".padStart(8)}`;
  console.log(opts.run ? `${head}${"$/run".padStart(9)}` : head);
  for (const r of rows.slice(0, 80)) {
    const line = `${r.id.slice(0, 52).padEnd(52)}${String(r.ctx).padStart(9)}${fmt(r.in).padStart(8)}${fmt(r.out).padStart(8)}${fmt(r.cacheRead).padStart(8)}`;
    console.log(opts.run ? `${line}${fmt(r.run, 3).padStart(9)}` : line);
  }
  if (rows.length > 80) console.log(`… y ${rows.length - 80} más (usá --grep)`);
}

main().catch((err) => {
  console.error(
    `No se pudo consultar OpenRouter: ${err instanceof Error ? err.message : String(err)}\n` +
      "Si tu ISP secuestra el DNS, cambiá el DNS del sistema a 1.1.1.1 o probá desde otra red.",
  );
  process.exit(1);
});
