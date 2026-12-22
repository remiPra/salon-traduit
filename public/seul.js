// Un seul téléphone posé entre deux personnes : un micro toujours ouvert, on reconnaît seul laquelle des deux langues
// choisies est parlée, la traduction s'écrit en très gros dans la moitié de l'autre. Aucun son.
"use strict";
const $ = (id) => document.getElementById(id);
const T = {
  fr: { nom: "Français", ecoute: "J’écoute", entend: "Je vous entends…", attends: "Attendez, l’autre parle…", traduit: "Je traduis…", pause: "En pause", calibrage: "Silence un instant…", dit: "Vous avez dit : ",
    reco: "La reconnaissance vocale a échoué. Répétez.", traduction: "La traduction a échoué. Répétez.", reseau: "Pas de connexion. Répétez.", trop: "Trop de phrases d’un coup. Attendez un peu.",
    vide: "Je n’ai rien compris. Répétez.", micro: "Micro indisponible : touchez l’écran.",
    pauseB: "Pause", reprendre: "Reprendre", corriger: "⇄ Mauvaise langue", commencer: "Commencer", fin: "Fin et résumé", voixOui: "🔊 Voix allumée", voixNon: "🔇 Voix coupée", tourner: "↻ Retourner le texte", accueil: "Accueil", resumer: "Résumé", partager: "Partager", copie: "Copié", effacer: "Effacer", sur: "Effacer pour de bon ?", note: "Gardée sur ce téléphone seulement, jusqu’à « Effacer ».", rien: "Rien n’a encore été dit.", parle: "Voix activée.", cours: "J’écris le résumé…", poser: "Posez le téléphone entre vous deux." },
  zh: { nom: "中文", ecoute: "我在听", entend: "正在听您说…", attends: "请稍等，对方在说话…", traduit: "正在翻译…", pause: "已暂停", calibrage: "请安静一下…", dit: "您说的是：",
    reco: "语音识别失败，请再说一遍。", traduction: "翻译失败，请再说一遍。", reseau: "网络连接失败，请再说一遍。", trop: "说得太快了，请稍等。",
    vide: "没有听清，请再说一遍。", micro: "麦克风不可用：请点屏幕。",
    pauseB: "暂停", reprendre: "继续", corriger: "语言错了", commencer: "开始", fin: "结束并总结", voixOui: "🔊 语音已开", voixNon: "🔇 语音已关", tourner: "↻ 翻转文字", accueil: "首页", resumer: "总结", partager: "分享", copie: "已复制", effacer: "删除", sur: "确定删除？", note: "对话只保存在这部手机上。", rien: "还没有内容。", parle: "语音已开启。", cours: "正在总结…", poser: "把手机放在两人中间。" },
  en: { nom: "English", ecoute: "Listening", entend: "I can hear you…", attends: "Wait, the other person is speaking…", traduit: "Translating…", pause: "Paused", calibrage: "Quiet for a moment…", dit: "You said: ",
    reco: "Speech recognition failed. Please repeat.", traduction: "Translation failed. Please repeat.", reseau: "No connection. Please repeat.", trop: "Too many sentences at once. Wait a moment.",
    vide: "I did not catch that. Please repeat.", micro: "Microphone unavailable: tap the screen.",
    pauseB: "Pause", reprendre: "Resume", corriger: "⇄ Wrong language", commencer: "Start", fin: "End and summary", voixOui: "🔊 Voice on", voixNon: "🔇 Voice off", tourner: "↻ Flip the text", accueil: "Home", resumer: "Summary", partager: "Share", copie: "Copied", effacer: "Delete", sur: "Delete for good?", note: "Kept on this phone only, until you delete it.", rien: "Nothing has been said yet.", parle: "Voice on.", cours: "Writing the summary…", poser: "Put the phone between you." },
  es: { nom: "Español", ecoute: "Escucho", entend: "Le oigo…", attends: "Espere, habla la otra persona…", traduit: "Traduciendo…", pause: "En pausa", calibrage: "Silencio un momento…", dit: "Usted ha dicho: ",
    reco: "Ha fallado el reconocimiento de voz. Repita.", traduction: "Ha fallado la traducción. Repita.", reseau: "Sin conexión. Repita.", trop: "Demasiadas frases a la vez. Espere un poco.",
    vide: "No he entendido nada. Repita.", micro: "Micrófono no disponible: toque la pantalla.",
    pauseB: "Pausa", reprendre: "Continuar", corriger: "⇄ Idioma erróneo", commencer: "Empezar", fin: "Fin y resumen", voixOui: "🔊 Voz activada", voixNon: "🔇 Voz apagada", tourner: "↻ Girar el texto", accueil: "Inicio", resumer: "Resumen", partager: "Compartir", copie: "Copiado", effacer: "Borrar", sur: "¿Borrar del todo?", note: "Guardada solo en este teléfono, hasta que la borre.", rien: "Todavía no se ha dicho nada.", parle: "Voz activada.", cours: "Escribiendo el resumen…", poser: "Ponga el teléfono entre los dos." },
};
// Les deux langues, retenues sur ce téléphone : « bas » = la mienne, « haut » = celle d'en face.
const COTES = ["bas", "haut"];
let langues = { bas: "fr", haut: "zh" };
try { const l = JSON.parse(localStorage.getItem("seul-langues")); if (T[l?.bas] && T[l?.haut] && l.bas !== l.haut) langues = { bas: l.bas, haut: l.haut }; } catch { /* par défaut */ }
const coteDe = (l) => COTES.find((c) => langues[c] === l);
const SEUIL = 10, SILENCE = 900, BRUIT_MAX = 0.02, PLANCHER = 0.0008;
let ctx = null, flux = null, noeud = null, bruit = 0, mesure = [], anneau = [], voisees = 0;
let tour = null, enPause = false, enMarche = false, dernierPaquet = 0, message = "", messageJusqua = 0;
let enCours = 0, file = Promise.resolve(), derniere = null, contexte = {};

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
  if (enPause || performance.now() < muetJusqua) return; // pendant la voix, le micro ne s’écoute pas lui-même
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
    q.append("language_hint", langues.bas); q.append("language_hint", langues.haut);
    const d = (t.dg = new WebSocket(`${j.ws}://${j.hote}?${q}`, ["bearer", j.jeton]));
    d.onopen = () => { for (const p of t.file.splice(0)) d.send(p); };
    d.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.type === "UtteranceEnd") { if (tour === t && t.mots) finir(); return; }
      const a = m.channel?.alternatives?.[0], x = a?.transcript;
      // Dès qu'on sait qui parle, l'autre moitié affiche « Attendez ».
      const l = a?.languages?.[0];
      if (x && coteDe(l) && t.parle !== l) { t.parle = l; dessiner(); }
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
function traiter(phrase) {
  const paire = [langues.bas, langues.haut];
  enCours++; dessiner();
  file = file.then(async () => {
    try {
      const r = await fetch(`/api/seul?paire=${paire}&langue=${phrase.langue}`, { method: "POST", body: phrase.audio, signal: AbortSignal.timeout(20000),
        headers: { "Content-Type": "application/octet-stream", "X-Contexte": encodeURIComponent(JSON.stringify(phrase.langue === "auto" ? contexte : {})) } });
      if (r.status === 401) { $("acces").hidden = false; enMarche = false; return; }
      if (r.status === 429) return alerter("trop");
      if (paire[0] !== langues.bas || paire[1] !== langues.haut) return; // les langues ont changé entre-temps
      const j = await r.json();
      if (j.vide) return alerter("vide");
      if (j.texte) afficher(j, phrase);
      if (j.erreur) alerter(j.erreur);
    } catch (e) { console.error(e); alerter("reseau"); }
    finally { enCours--; dessiner(); }
  });
}
function afficher(j, phrase) {
  const moi = $(`m-${coteDe(j.langue)}`), autre = $(`m-${coteDe(j.cible)}`);
  derniere = { audio: phrase.audio, langue: j.langue };
  // La conversation est gardée ; une phrase relue (« Mauvaise langue ») remplace la précédente.
  if (phrase.remplace) fil.pop();
  fil.push({ de: j.langue, texte: j.texte, vers: j.cible, traduction: j.traduction || "" });
  garder();
  contexte[j.langue] = j.texte.slice(-150);
  moi.querySelector(".petit").textContent = T[j.langue].dit + j.texte;
  moi.querySelector(".grand").textContent = "";
  autre.querySelector(".petit").textContent = "";
  autre.querySelector(".grand").textContent = j.traduction || "";
  ajuster(autre);
  if (j.traduction) { message = ""; dire(j.traduction, j.cible); }
}
// Voix du téléphone, coupée par défaut : un bouton l’allume.
let voix = !!localStorage.getItem("seul-voix"), muetJusqua = 0;
const CODE_VOIX = { fr: "fr-FR", zh: "zh-CN", en: "en-US", es: "es-ES" };
function dire(texte, langue) {
  if (!voix || !window.speechSynthesis) return;
  const u = new SpeechSynthesisUtterance(texte); u.lang = CODE_VOIX[langue];
  // Durée maximale prévue, au cas où le téléphone n’annonce jamais la fin.
  muetJusqua = performance.now() + 3000 + texte.length * 220;
  u.onend = u.onerror = () => { muetJusqua = performance.now() + 500; anneau = []; voisees = 0; };
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
function boutonVoix() { $("voix").textContent = T[langues.bas][voix ? "voixOui" : "voixNon"]; $("voix").setAttribute("aria-pressed", voix); $("voix").classList.toggle("actif", voix); }
$("voix").onclick = () => {
  voix = !voix; localStorage.setItem("seul-voix", voix ? "1" : ""); boutonVoix();
  // Le premier mot part pendant le toucher : l’iPhone et l’iPad l’exigent.
  if (voix) { const d = derniere && fil.at(-1); dire(d ? d.traduction : T[langues.bas].parle, d ? d.vers : langues.bas); }
  else { window.speechSynthesis?.cancel(); muetJusqua = 0; }
};
boutonVoix();
// Le plus gros possible : on réduit jusqu'à ce que tout tienne.
function ajuster(moitie) {
  const zone = moitie.querySelector(".zone"), p = moitie.querySelector(".grand");
  let taille = Math.min(68, Math.round(zone.clientWidth / 6));
  p.style.fontSize = `${taille}px`;
  while (taille > 17 && (p.offsetHeight > zone.clientHeight || p.scrollWidth > zone.clientWidth)) p.style.fontSize = `${(taille -= 2)}px`;
}
addEventListener("resize", () => { ajuster($("m-bas")); ajuster($("m-haut")); });

// ---------- Boutons et état ----------
$("pause").onclick = () => {
  enPause = !enPause; if (tour) { fermer(tour); tour = null; }
  anneau = []; voisees = 0; $("pause").classList.toggle("actif", enPause);
  etiquettes(); dessiner();
};
// Textes des boutons et de l'écran de départ, dans les deux langues choisies.
function etiquettes() {
  const deux = (id, cle, balise) => {
    const e = $(id).querySelectorAll(balise);
    COTES.forEach((c, i) => { e[i].textContent = T[langues[c]][cle]; e[i].lang = langues[c]; });
    e[1].hidden = e[0].textContent === e[1].textContent; // « Pause » ne s’écrit pas deux fois
  };
  deux("pause", enPause ? "reprendre" : "pauseB", "span"); deux("corriger", "corriger", "span"); deux("fin", "fin", "span");
  deux("demarrer", "commencer", "strong"); deux("demarrer", "poser", "small");
  $("retourner").textContent = T[langues.bas].tourner; $("menu").querySelector("a").textContent = T[langues.bas].accueil;
  $("voix").textContent = T[langues.bas][localStorage.getItem("seul-voix") ? "voixOui" : "voixNon"];
}
// Choix des langues : avant ou pendant la conversation. Choisir la langue d'en face les échange.
for (const cote of COTES) {
  const s = $(`m-${cote}`).querySelector("select");
  for (const l in T) s.add(new Option(T[l].nom, l));
  s.onchange = () => {
    const autre = cote === "bas" ? "haut" : "bas";
    if (s.value === langues[autre]) langues[autre] = langues[cote];
    langues[cote] = s.value;
    localStorage.setItem("seul-langues", JSON.stringify(langues));
    if (tour) { fermer(tour); tour = null; }
    anneau = []; voisees = 0; derniere = null; contexte = {}; message = "";
    document.querySelectorAll(".grand,.petit").forEach((p) => (p.textContent = ""));
    appliquerLangues();
  };
}
function appliquerLangues() {
  for (const c of COTES) { const m = $(`m-${c}`); m.lang = langues[c]; m.querySelector("select").value = langues[c]; }
  etiquettes(); dessiner();
}
// La langue a été mal reconnue : la même phrase est relue en forçant l'autre langue.
$("corriger").onclick = () => { if (!derniere) return; const d = derniere; derniere = null; traiter({ audio: d.audio, langue: d.langue === langues.bas ? langues.haut : langues.bas, remplace: true }); };
function alerter(cle, duree = 5000) { message = cle; messageJusqua = Date.now() + duree; dessiner(); }
function dessiner() {
  if (enMarche && (ctx.state !== "running" || flux.getAudioTracks()[0]?.readyState !== "live")) { message = "micro"; messageJusqua = Date.now() + 1000; }
  const erreur = message && Date.now() < messageJusqua ? message : "";
  const cle = erreur || (enPause ? "pause" : tour ? "entend" : enCours ? "traduit" : enMarche && bruit ? "ecoute" : "calibrage");
  for (const c of COTES) {
    const m = $(`m-${c}`);
    const ici = cle === "entend" && tour.parle && tour.parle !== langues[c] ? "attends" : cle;
    m.className = `moitie ${c} ${erreur ? "erreur" : ici}`; m.dataset.etat = ici;
    m.querySelector(".etat").textContent = T[langues[c]][ici];
  }
  $("corriger").disabled = !derniere || enCours > 0;
}

// ---------- Conversation gardée, et la fin « comme une réunion » ----------
let fil = [];
try { fil = JSON.parse(localStorage.getItem("seul-fil")) || []; } catch { /* vide */ }
function garder() { fil = fil.slice(-300); try { localStorage.setItem("seul-fil", JSON.stringify(fil)); } catch { /* téléphone plein */ } }
// Côte à côte : le haut n’est plus retourné. Retenu sur le téléphone.
const sens = (cote) => { document.body.classList.toggle("cote-a-cote", cote); ajuster($("m-haut")); };
$("retourner").onclick = () => { const c = !document.body.classList.contains("cote-a-cote"); localStorage.setItem("seul-sens", c ? "1" : ""); sens(c); };
const enTexte = () => ($("resume").hidden ? "" : `${$("resume").textContent}\n\n---\n\n`) + fil.map((x) => `${T[x.de].nom} : ${x.texte}\n${T[x.vers].nom} : ${x.traduction}`).join("\n\n");
function montrerFil() {
  const t = T[langues.bas];
  $("partager").textContent = t.partager; $("effacer").textContent = t.effacer; $("effacer").dataset.sur = "";
  $("partager").disabled = !fil.length;
  $("bilan").querySelector(".note").textContent = fil.length ? t.note : t.rien;
  $("fil").replaceChildren(...fil.map((x) => {
    const li = document.createElement("li");
    for (const [l, texte] of [[x.de, x.texte], [x.vers, x.traduction]]) {
      const p = document.createElement("p"); p.lang = l; const b = document.createElement("b"); b.textContent = `${T[l].nom} : `; p.append(b, texte); li.append(p);
    }
    return li;
  }));
  // Un bouton de résumé par langue.
  $("resumer").replaceChildren(...COTES.map((c) => {
    const l = langues[c], b = document.createElement("button");
    b.type = "button"; b.textContent = `${T[l].resumer} · ${T[l].nom}`; b.disabled = !fil.length; b.onclick = () => resumer(l);
    return b;
  }));
}
async function resumer(langue) {
  const zone = $("resume"); zone.hidden = false; zone.lang = langue; zone.textContent = T[langue].cours;
  try {
    const r = await fetch("/api/resume", { method: "POST", signal: AbortSignal.timeout(60000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ langue, fil }) });
    if (r.status === 401) { $("bilan").hidden = true; $("acces").hidden = false; return; }
    const j = await r.json();
    zone.textContent = j.resume || T[langue][j.erreur || "reseau"] || T[langue].reseau;
  } catch (e) { console.error(e); zone.textContent = T[langue].reseau; }
}
$("fin").onclick = () => { if (!enPause) $("pause").onclick(); $("resume").hidden = true; montrerFil(); $("bilan").hidden = false; };
$("reprendre").onclick = () => { $("bilan").hidden = true; if (enPause) $("pause").onclick(); };
$("partager").onclick = async () => {
  try {
    if (navigator.share) await navigator.share({ text: enTexte() });
    else { await navigator.clipboard.writeText(enTexte()); $("partager").textContent = T[langues.bas].copie; }
  } catch (e) { console.error(e); }
};
// Deux touchers pour effacer.
$("effacer").onclick = () => {
  const b = $("effacer");
  if (!b.dataset.sur) { b.dataset.sur = "1"; b.textContent = T[langues.bas].sur; return; }
  fil = []; garder(); contexte = {}; derniere = null; $("resume").hidden = true;
  document.querySelectorAll(".grand,.petit").forEach((p) => (p.textContent = ""));
  montrerFil(); dessiner();
};
// Menu ☰ : il se referme dès qu’on a choisi.
const menu = (ouvert) => { $("menu").hidden = !ouvert; $("ouvrir").setAttribute("aria-expanded", ouvert); };
$("ouvrir").onclick = () => menu(true);
$("menu").addEventListener("click", () => menu(false));
appliquerLangues();
sens(!!localStorage.getItem("seul-sens"));
demarrer(); // s'ouvre tout seul si le navigateur le permet ; sinon le grand bouton « Commencer »
