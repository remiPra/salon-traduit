// Test de bout en bout en simulation : deux onglets, faux micro/caméra de Chrome.
//   PORT=8769 node server.mjs --simulation   puis   BASE=http://127.0.0.1:8769 node test/e2e.mjs
//   Réseau faible : SIMU_LATENCE=1500 PORT=8769 node server.mjs --simulation   puis   ... node test/e2e.mjs faible
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const BASE = process.env.BASE || "http://127.0.0.1:8760";
const FAIBLE = process.argv[2] === "faible";
mkdirSync("controle", { recursive: true });
const navigateur = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
let echecs = 0;
const verifier = (nom, ok, detail = "") => { console.log(`${ok ? "OK   " : "ÉCHEC"} ${nom}${detail ? " : " + detail : ""}`); if (!ok) echecs++; };
const ctx1 = await navigateur.newContext({ viewport: { width: 390, height: 844 } });
const ctx2 = await navigateur.newContext({ viewport: { width: 1280, height: 800 } });
const a = await ctx1.newPage(), b = await ctx2.newPage();
for (const p of [a, b]) p.on("pageerror", (e) => { console.log("ERREUR PAGE", e.message); echecs++; });
const fil = async (p) => p.$$eval(".fil li", (l) => l.map((x) => x.innerText.replace(/\n/g, " | ")));
const entrer = async (p, nom, langue, video) => {
  await p.fill("#nom", nom); await p.selectOption("#langue", langue);
  if (video) await p.check("#video");
  await p.click("#entrer");
};

if (FAIBLE) {
  // Réseau faible joué par le serveur : l'indicateur passe au rouge, la vidéo se coupe, le mode léger est proposé.
  await a.goto(BASE); await a.check("input[name=mode][value=openai]"); await a.click("#creer"); await a.waitForURL(/salon=/);
  verifier("vidéo décochée par défaut", !(await a.isChecked("#video")));
  await entrer(a, "Rémi", "fr", true);
  await b.goto(await a.inputValue("#lien")); await entrer(b, "Anna", "zh", true);
  await a.waitForFunction(() => document.getElementById("v-autre").videoWidth > 0, null, { timeout: 15000 }).catch(() => {});
  verifier("vidéo reçue avant la coupure", (await a.$eval("#v-autre", (v) => v.videoWidth)) > 0);
  await a.waitForSelector("#reseau.faible", { timeout: 20000 }).catch(() => {});
  verifier("indicateur « faible »", await a.$eval("#reseau", (e) => e.classList.contains("faible")), await a.textContent("#reseau"));
  await a.waitForFunction(() => videoCoupee, null, { timeout: 15000 }).catch(() => {});
  verifier("vidéo coupée toute seule", await a.evaluate(() => videoCoupee && flux.getVideoTracks().every((t) => t.readyState === "ended")));
  await a.waitForSelector("#suggestion:not([hidden])", { timeout: 15000 }).catch(() => {});
  verifier("proposition de mode léger", await a.isVisible("#suggestion"), await a.textContent("#suggestion-texte"));
  verifier("pas de débordement à 390 px", !(await a.evaluate(() => document.documentElement.scrollWidth > 390)));
  await a.screenshot({ path: "controle/faible-a-390.png", fullPage: true });
} else {
  // 1. Conversation libre à distance, vidéo demandée des deux côtés.
  await a.goto(BASE); await a.check("input[name=mode][value=chaine]"); await a.click("#creer"); await a.waitForURL(/salon=/);
  verifier("vidéo décochée par défaut", !(await a.isChecked("#video")));
  await entrer(a, "Rémi", "fr", true);
  await b.goto(await a.inputValue("#lien")); await entrer(b, "Anna", "en", true);
  await b.waitForSelector(".fil li .trad:not(:empty)", { timeout: 20000 });
  await a.waitForSelector(".fil li .trad:not(:empty)", { timeout: 20000 });
  console.log("A (Rémi, fr):", await fil(a)); console.log("B (Anna, en):", await fil(b));
  await a.waitForFunction(() => document.getElementById("v-autre").videoWidth > 0, null, { timeout: 10000 }).catch(() => {});
  const larg = [await a.$eval("#v-autre", (v) => v.videoWidth), await b.$eval("#v-autre", (v) => v.videoWidth)];
  verifier("vidéo reçue, en petit format", larg.every((x) => x > 0 && x <= 320), larg.join(" et ") + " px");
  await a.waitForSelector("#reseau:not([hidden])", { timeout: 8000 });
  verifier("indicateur de connexion", /bonne/.test(await a.textContent("#reseau")), await a.textContent("#reseau"));
  await a.waitForTimeout(1500);
  const plafond = await a.evaluate(() => pc.getSenders().find((s) => s.track?.kind === "video")?.getParameters().encodings[0].maxBitrate);
  verifier("vidéo plafonnée à 250 kb/s", plafond === 250000, String(plafond));
  // 2. Les deux micros se déclenchent au même instant, cinq fois de suite : comme deux appareils dans la même pièce.
  //    (Les faux micros de Chrome ne sont pas synchronisés entre eux : on envoie le signal « je parle » à la main.)
  for (let i = 0; i < 5; i++) {
    const dire = (p) => p.evaluate(() => ws.send(JSON.stringify({ type: "vad", debut: Date.now() })));
    await Promise.all([dire(a), dire(b)]); await a.waitForTimeout(500);
  }
  await a.waitForSelector("#suggestion:not([hidden])", { timeout: 20000 }).catch(() => {});
  verifier("même pièce détectée, bandeau affiché", await a.isVisible("#suggestion"), await a.textContent("#suggestion-texte"));
  await a.screenshot({ path: "controle/a-390-suggestion.png", fullPage: true });
  await a.click("#suggestion-oui");
  await a.waitForSelector("#entree:not([hidden])", { timeout: 8000 }); await b.waitForSelector("#entree:not([hidden])", { timeout: 8000 });
  await a.waitForFunction(() => document.getElementById("case-video").hidden, null, { timeout: 5000 }).catch(() => {});
  verifier("après bascule : plus de case vidéo", await a.$eval("#case-video", (e) => e.hidden));
  // 3. Même pièce : chacun son tour, sans vidéo ni liaison directe.
  await entrer(a, "Rémi", "fr", false); await entrer(b, "Anna", "en", false);
  await a.waitForSelector("#main-bouton:not([hidden])", { timeout: 8000 }); await b.waitForSelector("#main-bouton:not([hidden])", { timeout: 8000 });
  verifier("mode affiché", /même pièce/i.test(await a.textContent("#mode-actif")), await a.textContent("#mode-actif"));
  verifier("aucune liaison directe ni caméra", await a.evaluate(() => !pc && !flux.getVideoTracks().length) && await b.evaluate(() => !pc));
  await a.click("#main-bouton"); await a.waitForSelector("#main-bouton.en-cours");
  verifier("l'autre voit qui parle", /Rémi parle/.test(await b.textContent("#main-bouton")), await b.textContent("#main-bouton"));
  await a.waitForFunction(() => texteMain.length > 0, null, { timeout: 15000 });
  verifier("rien n'est joué chez l'autre tant que la parole n'est pas rendue", (await fil(b)).length === 0);
  await a.click("#main-bouton", { force: true });
  await b.waitForSelector(".fil li .trad:not(:empty)", { timeout: 15000 });
  console.log("B après le tour de Rémi :", await fil(b));
  verifier("traduction reçue après « J'ai fini »", (await fil(b)).length === 1);
  verifier("pas de débordement à 390 px", !(await a.evaluate(() => document.documentElement.scrollWidth > 390)));
  await a.screenshot({ path: "controle/a-390-meme-piece.png", fullPage: true }); await b.screenshot({ path: "controle/b-1280-meme-piece.png", fullPage: true });
  // 4. Création directe « même pièce » depuis l'accueil.
  const c = await ctx1.newPage();
  await c.goto(BASE); await c.check("input[name=lieu][value=piece]");
  verifier("même pièce : choix du moteur caché", !(await c.isVisible("#moteurs")));
  await c.screenshot({ path: "controle/accueil-390.png", fullPage: true });
  await c.click("#creer"); await c.waitForURL(/salon=/);
  await c.waitForFunction(() => document.getElementById("case-video").hidden, null, { timeout: 5000 }).catch(() => {});
  verifier("salon « même pièce » créé depuis l'accueil", await c.$eval("#case-video", (e) => e.hidden));
}
await navigateur.close();
console.log(echecs ? `\n${echecs} ÉCHEC(S)` : "\nTOUT EST BON");
process.exit(echecs ? 1 : 0);
