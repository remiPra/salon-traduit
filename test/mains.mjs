// Mains libres, en simulation : deux pages, micros factices pilotés (voix captée par les deux, gains différents).
//   MAINS_DELAI_TRAD=3000 MAINS_DELAI_SILENCE=2500 MAINS_MARGE_LECTURE=2000 PORT=8769 node server.mjs --simulation
//   BASE=http://127.0.0.1:8769 node test/mains.mjs
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
const BASE = process.env.BASE || "http://127.0.0.1:8769";
mkdirSync("controle", { recursive: true });
const navigateur = await chromium.launch({
  executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true,
  args: ["--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
});
let echecs = 0;
const verifier = (nom, ok, detail = "") => { console.log(`${ok ? "OK   " : "ÉCHEC"} ${nom}${detail ? " : " + detail : ""}`); if (!ok) echecs++; };

// Faux micro : un bruit de fond permanent + une « voix » dont on règle la force. gain = sensibilité propre à l'appareil.
const fauxMicro = (gain) => {
  let ac, voix, dest;
  navigator.mediaDevices.getUserMedia = async (c) => {
    window.__contraintes = c.audio;
    if (!ac) {
      ac = new AudioContext(); await ac.resume(); dest = ac.createMediaStreamDestination();
      const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource(); src.buffer = b; src.loop = true; src.start();
      const fond = ac.createGain(); fond.gain.value = 0.003 * gain; src.connect(fond).connect(dest);
      voix = ac.createGain(); voix.gain.value = 0; src.connect(voix).connect(dest);
      window.__voix = (v) => { voix.gain.value = v * gain; };
    }
    return new MediaStream(dest.stream.getAudioTracks().map((t) => t.clone()));
  };
};
const page = async (gain, largeur) => {
  const ctx = await navigateur.newContext({ viewport: { width: largeur, height: 844 } });
  const p = await ctx.newPage();
  await p.addInitScript(fauxMicro, gain);
  p.on("pageerror", (e) => { console.log("ERREUR PAGE", e.message); echecs++; });
  return p;
};
const a = await page(1, 390), b = await page(0.3, 820); // le micro de B est 3 fois moins sensible
const etat = (p) => p.$eval("#mains-etat", (e) => e.dataset.etat);
const attendre = (p, e, ms = 12000) => p.waitForFunction((x) => document.getElementById("mains-etat").dataset.etat === x, e, { timeout: ms }).then(() => true, () => false);
const libres = async (ms) => (await attendre(a, "libre", ms)) && (await attendre(b, "libre", ms));
const voix = (p, v) => p.evaluate((x) => __voix(x), v);
const salonInfo = () => fetch(`${BASE}/api/simu-salon?salon=${code}`).then((r) => r.json());
const panne = (x) => a.evaluate((p) => ws.send(JSON.stringify({ type: "mains-simu", panne: p })), x);
const nb = (p) => p.$$eval("#fil li", (l) => l.length);
// Une personne parle : sa voix est forte dans son micro, plus faible dans celui du voisin.
const parler = async (qui, fort, autre, faible, ms = 1500) => {
  await Promise.all([voix(qui, fort), voix(autre, faible)]);
  await qui.waitForTimeout(ms);
  await Promise.all([voix(qui, 0), voix(autre, 0)]);
};

await a.goto(BASE); await a.check("input[name=lieu][value=mains]");
verifier("accueil : moteur caché en mains libres", !(await a.isVisible("#moteurs")));
await a.click("#creer"); await a.waitForURL(/salon=/);
const code = new URL(a.url()).searchParams.get("salon");
await a.fill("#nom", "Rémi"); await a.selectOption("#langue", "fr"); await a.click("#entrer");
await a.waitForSelector("#mains:not([hidden])");
verifier("seul : en attente", await attendre(a, "attente"));
await b.goto(await a.inputValue("#lien")); await b.fill("#nom", "Li"); await b.selectOption("#langue", "zh");
verifier("entrée en chinois pour l'invité", (await b.textContent("#entrer")) === "进入");
await b.click("#entrer");
verifier("calibrage puis « à vous » des deux côtés", await libres());
verifier("textes en français et en chinois", (await a.textContent("#mains-titre")) === "À vous" && (await b.textContent("#mains-titre")) === "请说话");
const c = await a.evaluate(() => __contraintes);
verifier("gain automatique et réduction de bruit coupés", c.autoGainControl === false && c.noiseSuppression === false);
verifier("un seul gros bouton, pas de vidéo ni d'outils", await a.isVisible("#mains-pause") && !(await a.isVisible("#main-bouton")) && !(await a.isVisible(".barre.outils")));
await a.screenshot({ path: "controle/mains-a-libre-390.png", fullPage: true });

// 1. Rémi parle, sa voix arrive aussi dans l'autre micro.
await Promise.all([voix(a, 0.15), voix(b, 0.03)]);
verifier("A prend la main", await attendre(a, "moi"));
verifier("B est coupé", await attendre(b, "autre") && await b.textContent("#mains-titre") === "对方正在说话");
await a.screenshot({ path: "controle/mains-a-parle-390.png", fullPage: true }); await b.screenshot({ path: "controle/mains-b-coupe-820.png", fullPage: true });
await a.waitForTimeout(700); await Promise.all([voix(a, 0), voix(b, 0)]);
await b.waitForSelector("#mains-recu:not([hidden])", { timeout: 12000 }).catch(() => {});
verifier("B reçoit la traduction en gros", /^\[zh\] bonjour/.test(await b.textContent("#mains-recu")), await b.textContent("#mains-recu"));
verifier("les micros se rouvrent après la lecture", await libres());
verifier("une seule phrase dans le fil", (await nb(a)) === 1 && (await nb(b)) === 1);

// 2. L'autre parle, avec son micro moins sensible.
await parler(b, 0.15, a, 0.03);
await a.waitForSelector("#mains-recu:not([hidden])", { timeout: 12000 }).catch(() => {});
verifier("B prend la main malgré son micro plus faible", /^\[fr\] 你好/.test(await a.textContent("#mains-recu")), await a.textContent("#mains-recu"));
await libres();

// 3. Les deux parlent en même temps : le plus fort seul.
await Promise.all([voix(a, 0.2), voix(b, 0.05)]);
await a.waitForTimeout(900);
const ea = await etat(a), eb = await etat(b);
verifier("parole simultanée : un seul a la main", ea === "moi" && eb === "autre", `${ea} / ${eb}`);
await Promise.all([voix(a, 0), voix(b, 0)]); await libres();

// 4. Pendant la lecture, parler ne déclenche rien ; et une lecture qui ne finit jamais est abandonnée.
await b.evaluate(() => { window.__start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function () { if (this.buffer?.duration < 0.7 && !this.loop) return; return window.__start.apply(this, arguments); }; });
await parler(a, 0.15, b, 0.03);
verifier("lecture en cours", await attendre(b, "lecture"));
const tourAvant = await a.evaluate(() => Mains.etat.tour);
await Promise.all([voix(a, 0.3), voix(b, 0.3)]); await a.waitForTimeout(1000);
verifier("micros fermés pendant la lecture", (await a.evaluate(() => Mains.etat.tour)) === tourAvant && (await etat(a)) === "lecture");
await Promise.all([voix(a, 0), voix(b, 0)]);
verifier("lecture qui ne finit pas : réouverture", await libres(9000));
await b.evaluate(() => { AudioBufferSourceNode.prototype.start = window.__start; });

// 4 bis. L'appareil ne répond jamais « lu » : le serveur rouvre seul.
await b.evaluate(() => { const env = ws.send.bind(ws); window.__env = env; ws.send = (m) => { if (!String(m).includes("mains-lu")) env(m); }; });
await parler(a, 0.15, b, 0.03);
verifier("sans « lu » : le serveur rouvre", await attendre(b, "lecture") && await libres(9000));
await b.evaluate(() => { ws.send = window.__env; });

// 5. Sans son chez B : texte seul, aucune synthèse, micros rouverts tout de suite. A garde le son.
await b.check("#mains-sanson");
const s0 = (await salonInfo()).syntheses, n0 = await nb(b);
await parler(a, 0.15, b, 0.03);
await b.waitForFunction((n) => document.querySelectorAll("#fil li .trad:not(:empty)").length > n, n0, { timeout: 12000 }).catch(() => {});
const t0 = Date.now(); const rouvert = await libres(3000);
verifier("sans son : texte affiché, micros rouverts aussitôt", rouvert && Date.now() - t0 < 1500 && await b.isVisible("#mains-recu"));
verifier("sans son : aucun appel à la synthèse", (await salonInfo()).syntheses === s0);
await b.screenshot({ path: "controle/mains-b-sanson-820.png", fullPage: true });
await parler(b, 0.15, a, 0.03); await a.waitForTimeout(500); await libres();
verifier("choix propre à chaque appareil (A garde la voix)", (await salonInfo()).syntheses === s0 + 1);
await b.uncheck("#mains-sanson");

// 6. Pannes : traduction en erreur, traduction qui traîne, voix en panne.
for (const [nom, type] of [["erreur de traduction", "erreur"], ["traduction trop lente", "lente"], ["voix en panne", "voix"]]) {
  await panne(type);
  await parler(a, 0.15, b, 0.03);
  await a.waitForTimeout(400);
  verifier(`${nom} : les micros se rouvrent`, await libres(12000), await a.textContent("#mains-sous"));
}
await panne(null); await a.waitForTimeout(2500);

// 7. Pause et reprise.
await a.click("#mains-pause");
verifier("pause des deux côtés", await attendre(a, "pause") && await attendre(b, "pause"));
await parler(a, 0.2, b, 0.05, 900);
verifier("en pause, parler ne fait rien", (await etat(a)) === "pause" && (await etat(b)) === "pause");
await b.click("#mains-pause");
verifier("reprise depuis l'autre appareil", await libres());

// 8. Bouton d'essai du son.
await a.click("#mains-essai");
verifier("son d'essai joué sans erreur", await a.waitForFunction(() => /deux notes/.test(document.getElementById("mains-sous").textContent), null, { timeout: 4000 }).then(() => true, () => false));
await a.waitForTimeout(1800); await libres();

// 9. Coupure de liaison pendant la parole, puis reconnexion automatique.
await Promise.all([voix(a, 0.15), voix(b, 0.03)]);
await attendre(a, "moi");
await a.evaluate(() => ws.close());
verifier("celui qui reste n'est pas bloqué", await b.waitForFunction(() => ["libre", "attente"].includes(document.getElementById("mains-etat").dataset.etat), null, { timeout: 8000 }).then(() => true, () => false));
await Promise.all([voix(a, 0), voix(b, 0)]);
verifier("reconnexion toute seule", await libres(12000));
verifier("toujours deux membres", (await salonInfo()).membres === 2);

// 10. Appareils visibles à l'écran.
verifier("nombre d'appareils affiché", /2 sur 2/.test(await a.textContent("#mains-appareils")) && /2\/2/.test(await b.textContent("#mains-appareils")), (await a.textContent("#mains-appareils")) + " | " + (await b.textContent("#mains-appareils")));

// 11. Le micro garde du bruit après la phrase (iPad) : la fin se fait sur les mots reconnus.
await a.waitForTimeout(500);
let n1 = await nb(b);
await Promise.all([voix(a, 0.15), voix(b, 0.02)]);
await attendre(a, "moi"); await a.waitForTimeout(800);
await voix(a, 0.05); // bruit fort qui reste
await b.waitForFunction((n) => document.querySelectorAll("#fil li .trad:not(:empty)").length > n, n1, { timeout: 8000 }).catch(() => {});
verifier("bruit persistant : la phrase part quand même", (await nb(b)) > n1);
await Promise.all([voix(a, 0), voix(b, 0)]); await libres(8000);

// 12. Repli : toucher le cadre donne la parole, sans retoucher pour finir.
n1 = await nb(a);
await a.waitForTimeout(3000); await libres(8000);
const avantToucher = [await etat(a), await etat(b)];
await b.click("#mains-etat");
verifier("au repos avant le toucher", avantToucher.join() === "libre,libre", avantToucher.join());
verifier("toucher : la parole est donnée", await attendre(b, "moi") && await attendre(a, "autre"));
await voix(b, 0.02); await b.waitForTimeout(1200); await voix(b, 0);
await a.waitForFunction((n) => document.querySelectorAll("#fil li .trad:not(:empty)").length > n, n1, { timeout: 8000 }).catch(() => {});
verifier("toucher : fin automatique et traduction", (await nb(a)) > n1);
await libres(8000);
await a.click("#mains-etat"); await attendre(a, "moi");
await b.click("#mains-etat");
verifier("toucher chez l'autre : il reprend la main", await attendre(b, "moi") && await attendre(a, "autre"));
verifier("toucher sans rien dire : réouverture", await libres(15000));

// 13. Le micro s'arrête en pleine phrase (iPad qui endort le son) : le texte reconnu part quand même.
n1 = await nb(a);
await Promise.all([voix(b, 0.15), voix(a, 0.02)]);
await attendre(b, "moi"); await b.waitForTimeout(900);
await b.evaluate(() => window.ctxMains.suspend());
await a.waitForFunction((n) => document.querySelectorAll("#fil li .trad:not(:empty)").length > n, n1, { timeout: 10000 }).catch(() => {});
verifier("micro arrêté : la phrase part", (await nb(a)) > n1);
await Promise.all([voix(a, 0), voix(b, 0)]);
verifier("micro arrêté : message à l'écran", await attendre(b, "toucher", 6000), await b.textContent("#mains-evenement"));
await b.screenshot({ path: "controle/mains-b-muet-820.png" });
await b.click("#mains-etat");
verifier("un toucher relance le micro", await libres(10000));
await parler(b, 0.15, a, 0.03);
verifier("après relance, la voix est de nouveau prise", await attendre(a, "lecture", 8000) || (await nb(a)) > n1 + 1);
await libres();
await a.screenshot({ path: "controle/mains-a-infos-390.png", fullPage: true });

// 14. Page fermée pendant la parole.
await Promise.all([voix(a, 0.03), voix(b, 0.15)]);
await attendre(b, "moi");
await b.close();
verifier("départ en pleine phrase : retour en attente", await attendre(a, "attente", 8000));
await voix(a, 0);
verifier("pas de débordement à 390 px", !(await a.evaluate(() => document.documentElement.scrollWidth > 390)));

await navigateur.close();
console.log(echecs ? `\n${echecs} ÉCHEC(S)` : "\nTOUT EST BON");
process.exit(echecs ? 1 : 0);
