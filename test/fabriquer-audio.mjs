// Fabrique un court fichier français (voix Cartesia du catalogue) servant de faux micro aux tests.
import { execFileSync } from "node:child_process"; import { writeFileSync } from "node:fs";
const V = "C:/Users/remip/.claude/plugins/marketplaces/hypervibe-harness/scripts/vault/vault.mjs";
const k = execFileSync("node", [V, "get", "CARTESIA", "api_key"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
const H = { "X-API-Key": k, "Cartesia-Version": "2025-04-16", "Content-Type": "application/json" };
const vs = await (await fetch("https://api.cartesia.ai/voices?language=fr&limit=50", { headers: H })).json();
const liste = Array.isArray(vs) ? vs : vs.data || []; const v = liste.find((x) => x.language === "fr");
console.log("voix", v?.name, liste.length);
const r = await fetch("https://api.cartesia.ai/tts/bytes", { method: "POST", headers: H, body: JSON.stringify({
  model_id: "sonic-3", language: "fr", voice: { mode: "id", id: v.id },
  transcript: "Bonjour, je voudrais savoir si vous êtes disponible demain matin pour un rendez-vous.",
  output_format: { container: "wav", encoding: "pcm_s16le", sample_rate: 48000 } }) });
console.log("tts", r.status); writeFileSync("brut.wav", Buffer.from(await r.arrayBuffer()));
