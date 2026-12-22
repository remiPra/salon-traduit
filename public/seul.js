// Un seul téléphone posé entre deux personnes : un micro toujours ouvert, la langue (français ou chinois) est reconnue
// toute seule, la traduction s'écrit en très gros dans la moitié de l'autre. Aucun son.
"use strict";
const $ = (id) => document.getElementById(id);
const T = {
  fr: { ecoute: "J’écoute", entend: "Je vous entends…", traduit: "Je traduis…", pause: "En pause", calibrage: "Silence un instant…", dit: "Vous avez dit : ",
    reco: "La reconnaissance vocale a échoué. Répétez.", traduction: "La traduction a échoué. Répétez.", reseau: "Pas de connexion. Répétez.", trop: "Trop de phrases d’un coup. Attendez un peu.",
    vide: "Je n’ai rien compris. Répétez.", micro: "Micro indisponible : touchez l’écran." },
  zh: { ecoute: "我在听", entend: "正在听您说…", traduit: "正在翻译…", pause: "已暂停", calibrage: "请安静一下…", dit: "您说的是：",
    reco: "语音识别失败，请再说一遍。", traduction: "翻译失败，请再说一遍。", reseau: "网络连接失败，请再说一遍。", trop: "说得太快了，请稍等。",
    vide: "没有听清，请再说一遍。", micro: "麦克风不可用：请点屏幕。" },
};
const SEUIL = 10, SILENCE = 900, BRUIT_MAX = 0.02, PLANCHER = 0.0008;
let ctx = null, flux = null, noeud = null, bruit = 0, mesure = [], anneau = [], voisees = 0;
let tour = null, enPause = false, enMarche = false, dernierPaquet = 0, message = "", messageJusqua = 0;
let enCours = 0, file = Promise.resolve(), derniere = null, contexte = { fr: "", zh: "" };

// ---------- Démarrage ----------
async function demarrer() {
  if (enMarche) return;
  // Le contexte audio se crée pendant le toucher (iPhone), avant toute attente.
  if (!ctx || ctx.state === "closed") ctx = new AudioContext();
  ctx.resume().catch(() => {});
  try {
    const r = await fetch("/api/dg-solo", { method: "POST" });
    if (r.status === 401) { $("demarrer").hidden = true; $("acces").hidden = false; return; }
  } catch { /* pas de réseau : on démarre quand même, l'erreur s'affichera à la première phrase */ }
  try {
    flux ||= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    await Promise.race([ctx.resume(), new Promise((ok) => setTimeout(ok, 600))]);
    if (ctx.state !== "running") { $("demarrer").hidden = false; return; }
    if (!noeud) {
      await ctx.audioWorklet.addModule("/capture.js");
      noeud = new AudioWorkletNode(ctx, "capture");
      noeud.port.onmessage = (e) => paquet(e.data.pcm, e.data.rms);
      const muet = ctx.createGain(); muet.gain.value = 0;
      noeud.connect(muet).connect(ctx.destination);
      ctx.createMediaStreamSource(flux).connect(noeud);
    }
  } catch (e) { console.error(e); alerter("micro", 1e9); $("demarrer").hidden = false; return dessiner(); }
  enMarche = true; message = ""; dernierPaquet = performance.now();
  $("demarrer").hidden = true;
  garderAllume(); dessiner();
}
const garderAllume = () => navigator.wakeLock?.request("screen").catch(() => {});
document.addEventListener("visibilitychange", () => { if (!document.hidden && enMarche) { garderAllume(); ctx.resume().catch(() => {}); } });
$("demarrer").onclick = demarrer;
document.addEventListener("click", () => { if (enMarche && ctx.state !== "running") ctx.resume().catch(() => {}); });
$("acces").onsubmit = async (e) => {
  e.preventDefault();
  const r = await fetch("/api/entrer", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(new FormData($("acces"))) });
  if (r.url.includes("faux")) { $("faux").hidden = false; return; }
  $("acces").hidden = true; demarrer();
};

// ---------- Micro : début et fin de phrase ----------
function paquet(pcm, rms) {
  dernierPaquet = performance.now();
  if (!bruit) { // 1,2 s de mesure du bruit ; plafonnée pour ne pas devenir sourd si quelqu'un parle déjà
    mesure.push(rms);
    if (mesure.length >= 20) { bruit = Math.min(BRUIT_MAX, Math.max(PLANCHER, [...mesure].sort((a, b) => a - b)[4])); mesure = []; dessiner(); }
    return;
  }
  const niveau = 20 * Math.log10(Math.max(rms, 1e-6) / bruit);
  $("barre").style.width = `${Math.max(0, Math.min(100, niveau * 2.5))}%`;
  if (enPause) return;
  if (tour) return suivre(pcm, niveau);
  anneau.push(pcm); if (anneau.length > 12) anneau.shift(); // 0,7 s gardées : le début du premier mot n'est pas perdu
  if (rms < bruit) bruit = Math.max(PLANCHER, bruit * 0.9 + rms * 0.1);
  else if (niveau < SEUIL / 2) bruit = bruit * 0.98 + rms * 0.02;
  voisees = niveau > SEUIL ? voisees + 1 : 0;
  if (voisees >= 3) commencer();
}
function commencer() {
  const now = performance.now();
  const t = (tour = { paquets: anneau.splice(0), file: [], dg: null, mots: "", debut: now, dernierSon: now, dernierMot: now, pic: 0, voix: voisees });
  t.file = [...t.paquets]; voisees = 0; message = ""; dessiner();
  ecouterMots(t);
}
// Écoute en direct : sert seulement à savoir que la personne parle encore. Le texte définitif est fait après.
function ecouterMots(t) {
  fetch("/api/dg-solo", { method: "POST", signal: AbortSignal.timeout(5000) }).then((r) => r.json()).then((j) => {
    if (tour !== t || !j.jeton) return;
    const q = new URLSearchParams({ model: "nova-3", language: "multi", encoding: "linear16", sample_rate: "16000", channels: "1",
      interim_results: "true", endpointing: "300", utterance_end_ms: "1200", mip_opt_out: "true" });
    q.append("language_hint", "fr"); q.append("language_hint", "zh");
    const d = (t.dg = new WebSocket(`${j.ws}://${j.hote}?${q}`, ["bearer", j.jeton]));
    d.onopen = () => { for (const p of t.file.splice(0)) d.send(p); };
    d.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === "UtteranceEnd") { if (tour === t && t.mots) finir(); return; }
      const x = m.channel?.alternatives?.[0]?.transcript;
      if (x && x !== t.mots) { t.mots = x; t.dernierMot = performance.now(); }
    };
  }).catch(() => { /* sans les mots, le silence suffit à finir la phrase */ });
}
function suivre(pcm, niveau) {
  const t = tour; t.paquets.push(pcm);
  if (t.dg?.readyState === 1) t.dg.send(pcm); else t.file.push(pcm);
  t.pic = Math.max(t.pic, niveau);
  if (niveau > SEUIL) t.voix++;
  if (niveau > Math.max(SEUIL - 3, t.pic - 20)) t.dernierSon = performance.now();
}
// La fin se juge sur le silence ET sur les mots : un bruit de fond qui reste ne bloque pas.
setInterval(() => {
  const now = performance.now(), t = tour;
  if (t) {
    const silence = now - t.dernierSon > SILENCE, stable = now - t.dernierMot;
    if ((t.mots && silence && stable > 500) || (t.mots && stable > SILENCE + 1000) || (!t.mots && silence && now - t.debut > 2000)
      || (!t.mots && now - t.debut > 9000) || now - t.debut > 25000 || now - dernierPaquet > 2500) finir();
  }
  if (enMarche) dessiner();
}, 250);
function fermer(t) { if (t.dg) { t.dg.onmessage = null; try { t.dg.close(); } catch {} t.dg = null; } }
function finir() {
  const t = tour; tour = null; fermer(t);
  if (t.voix < 4) return dessiner(); // un choc, un clic
  // Très long sans un mot : c'était du bruit, on relève le seuil.
  if (!t.mots && performance.now() - t.debut > 8500) bruit = Math.min(BRUIT_MAX, bruit * 3);
  traiter({ audio: new Blob(t.paquets), langue: "auto" });
}

// ---------- Transcription et traduction, dans l'ordre où les phrases ont été dites ----------
function traiter(phrase, remplace) {
  enCours++; dessiner();
  file = file.then(async () => {
    try {
      const r = await fetch(`/api/seul?langue=${phrase.langue}`, { method: "POST", body: phrase.audio, signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/octet-stream", "X-Contexte": encodeURIComponent(JSON.stringify(phrase.langue === "auto" ? contexte : {})) } });
      if (r.status === 401) { $("acces").hidden = false; enMarche = false; return; }
      if (r.status === 429) return alerter("trop");
      const j = await r.json();
      if (j.vide) return alerter("vide");
      if (j.texte) afficher(j, phrase);
      if (j.erreur) alerter(j.erreur);
    } catch (e) { console.error(e); alerter("reseau"); }
    finally { enCours--; dessiner(); }
  });
}
function afficher(j, phrase) {
  const moi = $(`m-${j.langue}`), autre = $(`m-${j.langue === "fr" ? "zh" : "fr"}`);
  derniere = { audio: phrase.audio, langue: j.langue };
  contexte[j.langue] = j.texte.slice(-150);
  moi.querySelector(".petit").textContent = T[j.langue].dit + j.texte;
  moi.querySelector(".grand").textContent = "";
  autre.querySelector(".petit").textContent = "";
  autre.querySelector(".grand").textContent = j.traduction || "";
  ajuster(autre);
  if (j.traduction) message = "";
}
// Le plus gros possible : on réduit jusqu'à ce que tout tienne.
function ajuster(moitie) {
  const zone = moitie.querySelector(".zone"), p = moitie.querySelector(".grand");
  let taille = Math.min(68, Math.round(zone.clientWidth / 6));
  p.style.fontSize = `${taille}px`;
  while (taille > 17 && (p.offsetHeight > zone.clientHeight || p.scrollWidth > zone.clientWidth)) p.style.fontSize = `${(taille -= 2)}px`;
}
addEventListener("resize", () => { ajuster($("m-fr")); ajuster($("m-zh")); });

// ---------- Boutons et état ----------
$("pause").onclick = () => {
  enPause = !enPause; if (tour) { fermer(tour); tour = null; }
  anneau = []; voisees = 0; $("pause").classList.toggle("actif", enPause);
  $("pause").firstElementChild.textContent = enPause ? "Reprendre" : "Pause"; $("pause").lastElementChild.textContent = enPause ? "继续" : "暂停";
  dessiner();
};
// La langue a été mal reconnue : la même phrase est relue en forçant l'autre langue.
$("corriger").onclick = () => { if (!derniere) return; const d = derniere; derniere = null; traiter({ audio: d.audio, langue: d.langue === "fr" ? "zh" : "fr" }, true); };
function alerter(cle, duree = 5000) { message = cle; messageJusqua = Date.now() + duree; dessiner(); }
function dessiner() {
  if (enMarche && (ctx.state !== "running" || flux.getAudioTracks()[0]?.readyState !== "live")) { message = "micro"; messageJusqua = Date.now() + 1000; }
  const erreur = message && Date.now() < messageJusqua ? message : "";
  const cle = erreur || (enPause ? "pause" : tour ? "entend" : enCours ? "traduit" : enMarche && bruit ? "ecoute" : "calibrage");
  for (const l of ["fr", "zh"]) {
    const m = $(`m-${l}`);
    m.className = `moitie ${l === "zh" ? "haut" : "bas"} ${erreur ? "erreur" : cle}`; m.dataset.etat = cle;
    m.querySelector(".etat").textContent = T[l][cle];
  }
  $("corriger").disabled = !derniere || enCours > 0;
}
dessiner();
demarrer(); // s'ouvre tout seul si le navigateur le permet ; sinon le grand bouton « Commencer »
