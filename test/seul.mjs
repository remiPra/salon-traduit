// Page « un seul téléphone », en simulation (faux micro piloté).
//   PORT=8769 node server.mjs --simulation                       puis  node test/seul.mjs
//   SALON_HASH=<sha256 de "essai"> PORT=8769 ... --simulation     puis  node test/seul.mjs mdp
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const BASE = process.env.BASE || "http://127.0.0.1:8769";
mkdirSync("controle", { recursive: true });
const nav = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling"] });
let echecs = 0;
const verifier = (nom, ok, detail = "") => { console.log(`${ok ? "OK   " : "ÉCHEC"} ${nom}${detail ? " : " + detail : ""}`); if (!ok) echecs++; };
const fauxMicro = () => {
  let ac, voix, dest;
  navigator.mediaDevices.getUserMedia = async () => {
    ac = new AudioContext(); await ac.resume(); dest = ac.createMediaStreamDestination();
    const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = ac.createBufferSource(); src.buffer = b; src.loop = true; src.start();
    const fond = ac.createGain(); fond.gain.value = 0.003; src.connect(fond).connect(dest);
    voix = ac.createGain(); voix.gain.value = 0; src.connect(voix).connect(dest);
    window.__voix = (v) => { voix.gain.value = v; };
    return dest.stream;
  };
};
const p = await (await nav.newContext({ viewport: { width: 360, height: 640 } })).newPage();
await p.addInitScript(fauxMicro);
p.on("pageerror", (e) => { console.log("ERREUR PAGE", e.message); echecs++; });
const etat = (e, ms = 12000) => p.waitForFunction((x) => document.getElementById("m-bas").dataset.etat === x, e, { timeout: ms }).then(() => true, () => false);
const prochain = (x) => fetch(`${BASE}/api/simu-seul?prochain=${x}`);
const dire = async (ms = 1000) => { await p.evaluate(() => __voix(0.15)); await p.waitForTimeout(ms); await p.evaluate(() => __voix(0)); };
const txt = (s) => p.textContent(s);
const attendreTexte = (sel, re) => p.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s).textContent), [sel, re], { timeout: 12000 }).then(() => true, () => false);

await p.goto(BASE);
verifier("lien depuis l'accueil", await p.isVisible("a.lien-seul"));
await p.click("a.lien-seul"); await p.waitForURL(/seul\.html/);
if (await p.isVisible("#demarrer")) await p.click("#demarrer");

if (process.argv[2] === "mdp") {
  await p.waitForSelector("#acces:not([hidden])", { timeout: 8000 }).catch(() => {});
  verifier("sans mot de passe : demandé", await p.isVisible("#acces"));
  const refus = await fetch(`${BASE}/api/seul`, { method: "POST", body: "x" });
  verifier("sans mot de passe : l'API refuse", refus.status === 401, String(refus.status));
  await p.fill("#acces input", "faux"); await p.click("#acces button");
  verifier("mauvais mot de passe refusé", await p.waitForSelector("#faux:not([hidden])", { timeout: 5000 }).then(() => true, () => false));
  await p.fill("#acces input", "essai"); await p.click("#acces button");
  verifier("bon mot de passe : la page écoute", await etat("ecoute"));
  await prochain("fr"); await dire();
  verifier("puis la phrase passe", await attendreTexte("#m-haut .grand", "zh"), await txt("#m-haut .grand"));
} else {
  verifier("écoute sans rien toucher", await etat("ecoute"));
  verifier("moitié chinoise retournée, française à l'endroit", await p.evaluate(() => getComputedStyle(document.getElementById("m-haut")).transform.startsWith("matrix(-1") && getComputedStyle(document.getElementById("m-bas")).transform === "none"));
  verifier("moitié chinoise en haut", (await p.$eval("#m-haut", (e) => e.getBoundingClientRect().top)) < (await p.$eval("#m-bas", (e) => e.getBoundingClientRect().top)));
  await prochain("fr");
  await p.evaluate(() => __voix(0.15));
  verifier("état « je vous entends »", await etat("entend"));
  await p.waitForTimeout(800); await p.evaluate(() => __voix(0));
  verifier("français : traduction en gros côté chinois", await attendreTexte("#m-haut .grand", "^\\[zh\\]"), await txt("#m-haut .grand"));
  verifier("français : original en petit de mon côté", (await txt("#m-bas .petit")) === "Vous avez dit : Combien ça coûte ?" && (await txt("#m-bas .grand")) === "");
  await etat("ecoute");
  await prochain("zh"); await dire();
  verifier("chinois : traduction en gros côté français", await attendreTexte("#m-bas .grand", "^\\[fr\\]"), await txt("#m-bas .grand"));
  verifier("chinois : original en petit côté chinois", (await txt("#m-haut .petit")) === "您说的是：这个多少钱？" && (await txt("#m-haut .grand")) === "");
  await p.screenshot({ path: "controle/seul-360.png" });
  await etat("ecoute");
  await p.click("#corriger");
  verifier("correction de langue : la phrase est relue dans l'autre", await attendreTexte("#m-haut .grand", "^\\[zh\\]") && /Vous avez dit/.test(await txt("#m-bas .petit")));
  await etat("ecoute");
  // Bruit de fond qui reste après la phrase : la fin se fait sur les mots.
  await prochain("zh"); await p.evaluate(() => __voix(0.15)); await etat("entend"); await p.waitForTimeout(900); await p.evaluate(() => __voix(0.05));
  verifier("bruit persistant : la phrase part quand même", await attendreTexte("#m-bas .grand", "^\\[fr\\]"));
  await p.evaluate(() => __voix(0)); await etat("ecoute", 20000);
  await p.click("#pause");
  verifier("pause affichée dans les deux langues", (await txt("#m-bas .etat")) === "En pause" && (await txt("#m-haut .etat")) === "已暂停");
  await dire(); await p.waitForTimeout(1500);
  verifier("en pause, rien n'est pris", await etat("pause", 500));
  await p.click("#pause"); await etat("ecoute");
  await prochain("erreur"); await dire();
  verifier("panne de reconnaissance : erreur en clair", await etat("reco"), await txt("#m-haut .etat"));
  await prochain("vide"); await dire();
  verifier("rien compris : dit en clair", await etat("vide"), await txt("#m-bas .etat"));
  // Texte très long : la taille baisse, rien ne déborde.
  await p.evaluate(() => { document.querySelector("#m-bas .grand").textContent = "Voici une phrase vraiment très longue pour vérifier que tout reste lisible sur un petit téléphone. ".repeat(3); ajuster(document.getElementById("m-bas")); });
  const t = await p.$eval("#m-bas", (m) => ({ police: parseFloat(m.querySelector(".grand").style.fontSize), deborde: m.querySelector(".grand").offsetHeight > m.querySelector(".zone").clientHeight }));
  verifier("texte long : réduit et entier", t.police >= 17 && !t.deborde, JSON.stringify(t));
  verifier("tout tient dans 360 x 640", await p.evaluate(() => document.documentElement.scrollWidth <= 360 && document.documentElement.scrollHeight <= 640));
  await p.screenshot({ path: "controle/seul-360-long.png" });
  // Choix des langues, en pleine conversation.
  const choisir = (cote, l) => p.selectOption(`#m-${cote} select`, l);
  await choisir("haut", "en");
  verifier("anglais en haut : textes dans sa langue", (await txt("#m-haut .etat")) === "Listening" && (await txt("#m-bas .etat")) === "J’écoute" && (await txt("#m-haut .grand")) === "");
  await prochain("fr"); await dire();
  verifier("français vers anglais", await attendreTexte("#m-haut .grand", "^\\[en\\]"), await txt("#m-haut .grand"));
  await etat("ecoute"); await prochain("en"); await dire();
  verifier("anglais vers français", await attendreTexte("#m-bas .grand", "^\\[fr\\] How much") && (await txt("#m-haut .petit")) === "You said: How much is it?");
  await etat("ecoute"); await choisir("bas", "es"); await choisir("haut", "zh");
  await prochain("es"); await dire();
  verifier("espagnol vers chinois", await attendreTexte("#m-haut .grand", "^\\[zh\\]") && /Usted ha dicho/.test(await txt("#m-bas .petit")));
  await choisir("bas", "zh");
  verifier("choisir la langue d'en face les échange", (await p.inputValue("#m-haut select")) === "es" && (await p.inputValue("#m-bas select")) === "zh");
  await p.reload(); if (await p.isVisible("#demarrer")) await p.click("#demarrer");
  verifier("choix retenu sur le téléphone", (await p.inputValue("#m-bas select")) === "zh" && (await p.inputValue("#m-haut select")) === "es");
  verifier("tout tient toujours", await p.evaluate(() => document.documentElement.scrollWidth <= 360 && document.documentElement.scrollHeight <= 640));
  await p.screenshot({ path: "controle/seul-360-es.png" });
}
await nav.close();
console.log(echecs ? `\n${echecs} ÉCHEC(S)` : "\nTOUT EST BON");
process.exit(echecs ? 1 : 0);
