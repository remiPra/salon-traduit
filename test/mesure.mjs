// Mesure réelle du délai : A parle (fichier français en boucle comme faux micro), B (anglais) écoute.
//   node test/mesure.mjs chaine|openai [secondes]   (serveur réel lancé, BASE=http://127.0.0.1:8760)
import { chromium } from "playwright-core";
import path from "node:path";
const MODE = process.argv[2] || "chaine", DUREE = Number(process.argv[3] || 45) * 1000;
const BASE = process.env.BASE || "http://127.0.0.1:8760";
const DOSSIER = path.resolve("test/audio");
const lancer = (fichier) => chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--disable-features=WebRtcHideLocalIpsWithMdns",
    `--use-file-for-fake-audio-capture=${path.join(DOSSIER, fichier)}`],
});
const nA = await lancer("phrase-fr.wav"), nB = await lancer("silence.wav");
const a = await (await nA.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const b = await (await nB.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
for (const [n, p] of [["A", a], ["B", b]]) { p.on("pageerror", (e) => console.log("ERREUR PAGE", n, e.message)); p.on("console", (c) => c.type() !== "log" && console.log("CONSOLE", n, c.text())); }
await a.goto(BASE); await a.check(`input[name=mode][value=${MODE}]`); await a.click("#creer"); await a.waitForURL(/salon=/);
await a.fill("#nom", "Rémi"); await a.selectOption("#langue", "fr"); await a.uncheck("#video"); await a.click("#entrer");
const lien = await a.inputValue("#lien");
await b.goto(lien); await b.fill("#nom", "Anna"); await b.selectOption("#langue", "en"); await b.uncheck("#video"); await b.click("#entrer");
await b.waitForTimeout(DUREE);
const fil = (p) => p.$$eval(".fil li", (l) => l.map((x) => x.innerText.replace(/\n/g, " | ")));
console.log("Statut A/B :", await a.textContent("#statut"), "/", await b.textContent("#statut"));
for (const p of [a, b]) console.log("PC", await p.evaluate(() => pc ? [pc.signalingState, pc.connectionState, pc.getTransceivers().map(t => t.receiver.track.kind + ":" + t.currentDirection)].join(" ") : "aucun"));
console.log("Événements OpenAI :", JSON.stringify(await b.evaluate(() => window.typesOA || {})));
console.log("Mode affiché :", await b.textContent("#mode-actif"));
console.log("Chez B :", (await fil(b)).slice(0, 4));
const m = await b.evaluate(() => window.mesures);
console.log("Mesures B :", JSON.stringify(m));
const med = (k) => { const f = m.map((x) => x[k]).filter((x) => x !== null).sort((x, y) => x - y); return f.length ? `${(f[f.length >> 1] / 1000).toFixed(2)} s (${f.length} mesures)` : "aucune"; };
console.log(`MÉDIANE ${MODE} : début de phrase -> voix traduite ${med("debutParole")} ; fin de phrase -> voix traduite ${med("finParole")} ; phrase test = 3,2 s`);
console.log("Affiché :", await b.textContent("#delai-mesure"));
await b.screenshot({ path: `controle/mesure-${MODE}.png`, fullPage: true });
await nA.close(); await nB.close();
