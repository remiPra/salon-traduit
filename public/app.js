// Salon traduit : côté navigateur.
// Le micro part en direct vers Deepgram (clé temporaire de 30 s fabriquée par notre serveur).
// Chaque phrase finie part au serveur, qui traduit et fait parler la voix chez l'autre.
"use strict";
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SALON = params.get("salon");
const HOTE = params.get("hote") || "";
const LANGUE_DG = { fr: "fr", en: "en", es: "es", zh: "zh-CN", ar: "ar" };
const MODELE_DG = () => "nova-3";

let MEME_PIECE = false; // même pièce : chacun son tour, ni vidéo ni liaison directe
let ICE = [{ urls: "stun:stun.l.google.com:19302" }];
// Connexion annoncée comme lente par le navigateur (Android surtout ; rien sur iPhone).
const cx = navigator.connection || {};
const RESEAU_LENT = !!cx.saveData || /(^|-)2g|3g/.test(cx.effectiveType || "") || (cx.downlink > 0 && cx.downlink < 1.5);
// Voix seule : 24 kb/s suffisent largement pour la reconnaissance (le réglage par défaut du navigateur est bien plus lourd).
const DEBIT_VOIX = 24000;
let MODE = "chaine"; // "chaine" = Deepgram + DeepSeek + Cartesia ; "openai" = gpt-realtime-translate
const mesures = []; window.mesures = mesures; // délais mesurés (fin de parole de l'autre -> début de la voix traduite)
let vadAutre = { debut: 0, fin: 0 }, oa = null;
let ws, dg, recorder, flux, pc, micCoupe = false, lecture = false, morceaux = [], finPhrase = 0;
const fileSon = [];
let infoSalon = Promise.resolve({}), fini = false;
const CID = sessionStorage.getItem("salon-cid") || (crypto.randomUUID?.() || String(Math.random()).slice(2)); sessionStorage.setItem("salon-cid", CID);

function statut(t) { $("statut").textContent = t; }

// ---------- Accueil ----------
if (!SALON) {
  if (params.get("fin")) document.querySelector(".intro .sous").textContent = "La discussion est terminée.";
  $("accueil").hidden = false;
  // Même pièce : le moteur est imposé (chacun son tour), on cache le choix.
  for (const r of document.querySelectorAll("input[name=lieu]")) r.onchange = () => { $("moteurs").hidden = document.querySelector("input[name=lieu]:checked").value !== "distance"; };
  $("creer").onclick = async () => {
    const mode = document.querySelector("input[name=mode]:checked")?.value || "chaine";
    const lieu = document.querySelector("input[name=lieu]:checked")?.value;
    const rep = await fetch(`/api/salon?mode=${mode}${lieu !== "distance" ? "&piece=1" : ""}${lieu === "mains" ? "&mains=1" : ""}`, { method: "POST" });
    if (rep.status === 401) { location.href = "/entrer.html"; return; }
    const r = await rep.json();
    location.href = `/?salon=${r.code}&hote=${r.hote}`;
  };
} else {
  $("entree").hidden = false;
  $("code-salon").textContent = SALON;
  $("nom").value = localStorage.getItem("salon-nom") || "";
  $("langue").value = params.get("l") || localStorage.getItem("salon-langue") || (navigator.language || "fr").slice(0, 2).replace(/^(?!fr|en|es|zh|ar).*/, "en");
  if (HOTE) $("case-voix").hidden = false;
  // Vidéo : décochée par défaut (elle prend la place de la voix quand la connexion est faible). On retient le choix, sauf réseau lent.
  $("video").checked = !RESEAU_LENT && localStorage.getItem("salon-video") === "1";
  if (RESEAU_LENT) $("video-aide").textContent = "(déconseillée : votre connexion semble lente)";
  infoSalon = fetch(`/api/salon-info?salon=${SALON}`).then((r) => r.json()).catch(() => ({}));
  infoSalon.then((i) => {
    if (i.mode === "mains") {
      const libelles = () => {
        const zh = $("langue").value === "zh";
        $("entrer").textContent = zh ? "进入" : "Entrer";
        document.querySelector("#entree .conseil").textContent = zh ? "进入后不用按任何键：直接说话就行。" : "Une fois entré, rien à toucher : parlez, c’est tout. Chaque appareil près de son propriétaire.";
      };
      $("langue").addEventListener("change", libelles); libelles();
    }
    if (i.memePiece) { MEME_PIECE = true; $("video").checked = false; $("case-video").hidden = true; }
    if (i.mode === "main") document.querySelector("#entree .conseil").textContent = "Chacun son tour : appuyez sur le gros bouton pour parler, puis sur « J’ai fini ».";
  });
  $("entrer").onclick = entrer;
}

async function entrer() {
  // iPhone et iPad n'ouvrent le son que pendant le clic : on le prépare tout de suite, avant toute attente.
  const ctxGeste = new AudioContext(); ctxGeste.resume().catch(() => {});
  const mains = (await infoSalon).mode === "mains";
  if (mains) window.ctxMains = ctxGeste; else ctxGeste.close();
  const nom = $("nom").value.trim() || "Invité";
  const langue = $("langue").value;
  localStorage.setItem("salon-nom", nom); localStorage.setItem("salon-langue", langue);
  if (!$("case-video").hidden) localStorage.setItem("salon-video", $("video").checked ? "1" : "0");
  $("entree").hidden = true; $("salon").hidden = false;
  if (HOTE) {
    // L'invité arrive avec l'autre langue déjà choisie : chinois si l'hôte parle français, sinon français.
    const lien = `${location.origin}/?salon=${SALON}&l=${langue === "fr" ? "zh" : "fr"}`;
    $("lien-bloc").hidden = false; $("lien").value = lien;
    const qr = qrcode(0, "M"); qr.addData(lien); qr.make();
    $("qr").innerHTML = qr.createSvgTag({ scalable: true, margin: 4 });
  }
  if (HOTE) {
    $("fermer").hidden = false;
    $("fermer").onclick = () => ws?.send(JSON.stringify({ type: "fermer" }));
  }
  $("copier").onclick = () => navigator.clipboard.writeText($("lien").value).then(() => ($("copier").textContent = "Copié"));
  try {
    // Petite image (320 x 240, 15 images/s) : la vidéo ne doit jamais étouffer la voix.
    // Mains libres : pas de gain automatique ni de réduction de bruit, sinon les niveaux des deux micros ne se comparent plus.
    flux = await navigator.mediaDevices.getUserMedia({ audio: mains ? { echoCancellation: true, noiseSuppression: false, autoGainControl: false } : { echoCancellation: true, noiseSuppression: true },
      video: $("video").checked && !MEME_PIECE ? { width: { ideal: 320 }, height: { ideal: 240 }, frameRate: { ideal: 15, max: 15 } } : false });
  } catch {
    try { flux = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return statut("Micro refusé : autorisez-le dans le navigateur."); }
  }
  if (flux.getVideoTracks().length) $("v-moi").srcObject = new MediaStream(flux.getVideoTracks());
  else $("v-moi").hidden = true;
  $("micro").onclick = () => { micCoupe = !micCoupe; appliquerMicro(); $("micro").textContent = micCoupe ? "Rallumer le micro" : "Couper le micro"; };
  connecter(nom, langue);
  if (!mains) surveillerParole();
}

function appliquerMicro() {
  const off = micCoupe || (lecture && $("anti-echo").checked);
  for (const t of flux.getAudioTracks()) t.enabled = !off;
}

// ---------- Relais ----------
function connecter(nom, langue) {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: "rejoindre", salon: SALON, nom, langue, hote: HOTE, cid: CID }));
    if (HOTE) ws.send(JSON.stringify({ type: "voix", remi: $("voix-remi").checked }));
  };
  // Mains libres : une coupure (écran verrouillé, Wi-Fi) se répare toute seule.
  ws.onclose = () => { if (MODE !== "mains" || fini) return; Mains.perdu(); setTimeout(() => connecter(nom, langue), 1500); };
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "ferme") { fini = true; location.replace("/?fin=1"); return; }
    if (m.type === "mains-etat" || m.type === "mains-son") return Mains.recevoir(m);
    if (m.type === "recharger") { location.reload(); return; } // le salon change de mode : on repasse par « Entrer »
    if (m.type === "pong") { rttRelais = Date.now() - m.t; dernierPong = Date.now(); return; }
    if (m.type === "suggestion") proposerTour("On dirait que vous êtes dans la même pièce : les micros s’entendent l’un l’autre et les voix se mélangent.", true);
    if (m.type === "erreur") { statut(m.texte); if (m.fatal && MODE === "mains") { fini = true; Mains.perdu(); $("mains-sous").textContent = m.texte; } }
    if (m.type === "membres" && MODE === "mains") $("lien-bloc").hidden = !HOTE || m.liste.length >= 2;
    if (m.type === "membres") statut(m.liste.length < 2 ? "En attente de l'autre personne..." : `En ligne : ${m.liste.map((x) => `${x.nom} (${x.langue})`).join(", ")}`);
    if (m.type === "bienvenue") {
      MODE = m.mode || "chaine"; MEME_PIECE = !!m.memePiece; if (Array.isArray(m.ice) && m.ice.length) ICE = m.ice;
      if (MEME_PIECE) { document.querySelector(".videos").style.display = "none"; $("ecran").hidden = true; $("anti-echo").closest("label").hidden = true; }
      surveillerReseau();
      if (MODE === "mains") { Mains.preparer(langue); return; }
      $("mode-actif").textContent = MODE === "openai" ? "Mode : OpenAI direct (gpt-realtime-translate)" : MODE === "main" ? (MEME_PIECE ? "Mode : même pièce, chacun son tour" : "Mode : chacun son tour (Deepgram + DeepSeek + Cartesia)") : "Mode : Deepgram + DeepSeek + Cartesia";
      if (MODE === "chaine") ecouter(langue);
      else if (MODE === "main") preparerMain(langue);
      else $("case-voix").hidden = true;
      if (m.initiateur && !MEME_PIECE) demarrerVideo(true);
    }
    if (m.type === "main") majMain(m);
    if (m.type === "chat") ajouterChat(m);
    if (m.type === "vad") { if (m.debut) vadAutre.debut = m.debut; if (m.fin) vadAutre.fin = m.fin; }
    if (m.type === "pair-arrive" && !MEME_PIECE) demarrerVideo(false);
    if (m.type === "pair-parti") { statut("L'autre personne est partie."); if (pc) { pc.close(); pc = null; } }
    if (m.type === "signal") signal(m.data);
    if (m.type === "interim") $("interim").textContent = `${m.de} : ${m.texte}`;
    if (m.type === "interim-traduit") $("interim").textContent = `${m.de} : ${m.texte}`;
    if (m.type === "original") ajouterLigne(m.id, m.de, m.texte, m.moi);
    if (m.type === "traduit-envoye") completerLigne(m.id, m.texte, m.delai, "envoyé");
    if (m.type === "traduit") {
      $("interim").textContent = "";
      completerLigne(m.id, m.texte, m.delai, "reçu");
      if (MODE === "mains") return Mains.texteRecu(m.texte); // la voix arrive à part (message mains-son)
      fileSon.push(m); if (!lecture) jouerSuivant();
    }
  };
}

function ajouterLigne(id, de, texte, moi) {
  const li = document.createElement("li"); li.id = `l-${id}`; if (moi) li.className = "moi";
  li.innerHTML = `<div class="qui"></div><div class="orig"></div><div class="trad"></div><div class="delai"></div>`;
  li.querySelector(".qui").textContent = de; li.querySelector(".orig").textContent = texte;
  $("fil").prepend(li);
}
function completerLigne(id, texte, delai, sens) {
  const li = $(`l-${id}`); if (!li) return;
  li.querySelector(".trad").textContent = texte;
  li.querySelector(".delai").textContent = `Délai ${sens} : ${(delai / 1000).toFixed(1)} s`;
}

function jouerSuivant() {
  const m = fileSon.shift();
  if (!m) { lecture = false; appliquerMicro(); return; }
  lecture = true; appliquerMicro();
  const a = new Audio(`data:${m.mime};base64,${m.audio}`);
  a.onplaying = () => noterDelai(Date.now());
  if (window.__sonSession && ctxSession) { try { const src = ctxSession.createMediaElementSource(a); src.connect(window.__sonSession); src.connect(ctxSession.destination); } catch {} }
  a.onended = a.onerror = () => setTimeout(jouerSuivant, 150);
  a.play().catch(() => Son.bloque(() => { fileSon.unshift(m); jouerSuivant(); }));
}

// ---------- Deepgram (écoute) ----------
async function ecouter(langue) {
  const j = await fetch(`/api/jeton?salon=${SALON}`, { method: "POST" }).then((r) => r.json()).catch(() => ({}));
  if (!j.jeton) { statut("Écoute indisponible, nouvel essai dans 5 s."); return setTimeout(() => ecouter(langue), 5000); }
  const q = new URLSearchParams({ model: MODELE_DG(langue), language: LANGUE_DG[langue], interim_results: "true", endpointing: "400",
    utterance_end_ms: "1200", smart_format: "true", punctuate: "true", vad_events: "true", mip_opt_out: "true" });
  dg = new WebSocket(`${j.ws}://${j.hote}?${q}`, ["bearer", j.jeton]);
  const garde = setInterval(() => { if (dg.readyState === 1) dg.send(JSON.stringify({ type: "KeepAlive" })); }, 8000);
  dg.onopen = () => {
    const audio = new MediaStream(flux.getAudioTracks());
    recorder = new MediaRecorder(audio, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: DEBIT_VOIX });
    recorder.ondataavailable = (e) => { if (e.data.size && dg.readyState === 1) dg.send(e.data); };
    recorder.start(250);
  };
  dg.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "UtteranceEnd") return envoyerPhrase();
    if (m.type !== "Results") return;
    const t = m.channel?.alternatives?.[0]?.transcript || "";
    if (!t) return;
    if (m.is_final) { morceaux.push(t); finPhrase = performance.now(); }
    $("interim").textContent = (morceaux.join(" ") + (m.is_final ? "" : " " + t)).trim();
    if (!m.is_final && ws.readyState === 1) ws.send(JSON.stringify({ type: "interim", texte: t }));
    if (m.speech_final) envoyerPhrase();
  };
  dg.onclose = () => { clearInterval(garde); if (recorder && recorder.state !== "inactive") recorder.stop(); setTimeout(() => ecouter(langue), 1000); };
}

function envoyerPhrase() {
  const texte = morceaux.join(" ").trim(); morceaux = [];
  if (!texte) return;
  $("interim").textContent = "";
  ws.send(JSON.stringify({ type: "phrase", texte, attente: Math.round(performance.now() - finPhrase) }));
}

// ---------- Vidéo (WebRTC, le serveur sert de signalisation) ----------
function demarrerVideo(initiateur) {
  if (pc) pc.close();
  pc = new RTCPeerConnection({ iceServers: ICE });
  const cette = pc;
  pc.onconnectionstatechange = () => {
    if (cette !== pc) return;
    if (pc.connectionState === "connected") limiterDebits();
    // Sans liaison directe, le mode OpenAI ne reçoit aucune voix : on le dit au lieu de rester muet.
    if (pc.connectionState === "failed") {
      if (MODE === "openai") proposerTour("La liaison directe entre les deux appareils ne passe pas sur ce réseau : la traduction OpenAI ne peut pas arriver.");
      else statut("La vidéo ne passe pas sur ce réseau. La traduction continue.");
    }
  };
  const v = flux.getVideoTracks();
  if (v.length) pc.addTrack(v[0], flux); else pc.addTransceiver("video", { direction: "sendrecv" });
  if (partage) remplacerVideo(partage);
  // Mode chaîne : pas d'audio d'origine, l'autre n'entend que la voix traduite.
  // Mode OpenAI : on envoie sa voix d'origine ; c'est l'AUTRE qui la fait traduire vers SA langue (jamais jouée telle quelle).
  if (MODE === "openai") { const a = flux.getAudioTracks()[0]; if (a) pc.addTrack(a, flux); }
  pc.onicecandidate = (e) => e.candidate && ws.send(JSON.stringify({ type: "signal", data: { candidate: e.candidate } }));
  pc.ontrack = (e) => {
    if (e.track.kind === "audio") { if (MODE === "openai") traduireOpenAI(e.track); return; }
    $("v-autre").srcObject = new MediaStream([e.track]);
  };
  if (initiateur) pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => ws.send(JSON.stringify({ type: "signal", data: { sdp: pc.localDescription } })));
}
// La voix d'abord : vidéo plafonnée à 250 kb/s, voix prioritaire.
function limiterDebits() {
  for (const s of pc?.getSenders() || []) {
    if (!s.track) continue;
    try {
      const p = s.getParameters(); if (!p.encodings?.length) continue;
      if (s.track.kind === "video") { p.encodings[0].maxBitrate = 250000; p.encodings[0].maxFramerate = 15; p.degradationPreference = "maintain-framerate"; }
      else { p.encodings[0].priority = "high"; p.encodings[0].networkPriority = "high"; }
      s.setParameters(p).catch(() => {});
    } catch { /* navigateur qui ne sait pas : tant pis */ }
  }
}
function couperVideo() {
  if (videoCoupee || !flux?.getVideoTracks().length) return;
  videoCoupee = true;
  for (const t of flux.getVideoTracks()) t.stop(); // libère aussi la caméra
  remplacerVideo(null);
  $("v-moi").hidden = true;
  if (ws?.readyState === 1) ws.send(JSON.stringify({ type: "signal", data: { videoCoupee: true } }));
  statut("Connexion faible : vidéo coupée pour garder la voix.");
}
let videoCoupee = false;

// ---------- Qualité du réseau ----------
// Deux mesures simples : l'aller-retour jusqu'à notre serveur (toutes les 4 s) et, s'il y a une liaison directe, ses pertes de paquets.
let rttRelais = 0, dernierPong = 0, qualite = "", faibleDeSuite = 0, reseauLance = false, pertesAvant = null;
function surveillerReseau() {
  if (reseauLance) return; reseauLance = true; dernierPong = Date.now();
  setInterval(async () => {
    if (ws?.readyState === 1) ws.send(JSON.stringify({ type: "ping", t: Date.now() }));
    let rtt = rttRelais, pertes = 0;
    if (pc && pc.connectionState === "connected") {
      try {
        let recus = 0, perdus = 0;
        (await pc.getStats()).forEach((r) => {
          if (r.type === "candidate-pair" && r.nominated && r.currentRoundTripTime) rtt = Math.max(rtt, r.currentRoundTripTime * 1000);
          if (r.type === "remote-inbound-rtp" && r.fractionLost > pertes) pertes = r.fractionLost;
          if (r.type === "inbound-rtp") { recus += r.packetsReceived || 0; perdus += r.packetsLost || 0; }
        });
        if (pertesAvant) { const dr = recus - pertesAvant.recus, dp = perdus - pertesAvant.perdus; if (dr + dp > 20) pertes = Math.max(pertes, dp / (dr + dp)); }
        pertesAvant = { recus, perdus };
      } catch { /* pas de statistiques */ }
    }
    const muet = Date.now() - dernierPong > 9000; // le serveur ne répond plus
    const q = muet || rtt > 900 || pertes > 0.08 ? "faible" : rtt > 350 || pertes > 0.02 ? "moyenne" : "bonne";
    const el = $("reseau"); el.hidden = false; el.className = `reseau ${q}`;
    el.textContent = muet ? "Connexion : coupée ou très lente" : `Connexion : ${q}${rtt ? ` (${Math.round(rtt)} ms${pertes > 0.02 ? `, ${Math.round(pertes * 100)} % de son perdu` : ""})` : ""}`;
    if (q !== qualite) { qualite = q; if (ws?.readyState === 1) ws.send(JSON.stringify({ type: "reseau", qualite: q })); }
    faibleDeSuite = q === "faible" ? faibleDeSuite + 1 : 0;
    if (faibleDeSuite === 2) couperVideo();
    if (faibleDeSuite === 3 && MODE === "openai") proposerTour("Connexion faible : le mode « chacun son tour » est beaucoup plus léger et marchera mieux.");
  }, 4000);
}
// Bandeau qui propose de passer tout le salon en « chacun son tour » (une seule fois).
let dejaPropose = false;
function proposerTour(texte, memePiece = false) {
  if (MODE === "main" || MODE === "mains" || dejaPropose) return; dejaPropose = true;
  $("suggestion-texte").textContent = texte; $("suggestion").hidden = false;
  $("suggestion-oui").onclick = () => ws?.readyState === 1 && ws.send(JSON.stringify({ type: "changer-mode", memePiece }));
}

async function signal(d) {
  if (d.videoCoupee) { $("v-autre").srcObject = null; return statut("L’autre personne a une connexion faible : sa vidéo est coupée, la voix continue."); }
  if (!pc) demarrerVideo(false);
  if (d.sdp) {
    await pc.setRemoteDescription(d.sdp);
    if (d.sdp.type === "offer") { await pc.setLocalDescription(await pc.createAnswer()); ws.send(JSON.stringify({ type: "signal", data: { sdp: pc.localDescription } })); }
  } else if (d.candidate) { try { await pc.addIceCandidate(d.candidate); } catch { /* ignoré */ } }
}

// ---------- Mesure des délais ----------
// Chacun repère le début et la fin de sa propre parole (niveau du micro) et l'envoie à l'autre.
// L'autre note le moment où la voix traduite commence : délai = début de la voix traduite - fin de la parole.
// Fiable quand les deux pages tournent sur la même machine (même horloge) ; indicatif sinon.
function niveau(analyseur, tampon) {
  analyseur.getFloatTimeDomainData(tampon);
  let s = 0; for (const x of tampon) s += x * x; return Math.sqrt(s / tampon.length);
}
function surveillerParole() {
  const ctx = new AudioContext(); ctx.resume();
  const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(new MediaStream(flux.getAudioTracks())).connect(an);
  const t = new Float32Array(an.fftSize); let parle = false, dernierSon = 0;
  setInterval(() => {
    const n = niveau(an, t), now = Date.now();
    if (n > 0.02) { dernierSon = now; if (!parle) { parle = true; ws?.readyState === 1 && ws.send(JSON.stringify({ type: "vad", debut: now })); } }
    else if (parle && now - dernierSon > 500) { parle = false; ws?.readyState === 1 && ws.send(JSON.stringify({ type: "vad", fin: dernierSon })); }
  }, 30);
}
let dejaNote = 0;
function noterDelai(debutVoix) {
  if (!vadAutre.debut || vadAutre.debut === dejaNote) return; // une mesure par phrase
  dejaNote = vadAutre.debut;
  const pendant = vadAutre.fin < vadAutre.debut; // la voix traduite démarre alors que l'autre parle encore
  const m = { mode: MODE, debutParole: debutVoix - vadAutre.debut, finParole: pendant ? null : debutVoix - vadAutre.fin };
  mesures.push(m);
  $("delai-mesure").textContent = `Délai mesuré : début de la phrase -> voix traduite ${(m.debutParole / 1000).toFixed(2)} s ; `
    + (pendant ? "la voix traduite commence pendant que l'autre parle encore" : `fin de la phrase -> voix traduite ${(m.finParole / 1000).toFixed(2)} s`);
}

// ---------- Mode OpenAI direct (gpt-realtime-translate, WebRTC) ----------
// Je reçois la voix d'origine de l'autre et je la fais traduire vers MA langue par OpenAI.
// Le serveur fabrique un jeton éphémère : la clé OpenAI ne vient jamais dans le navigateur.
async function traduireOpenAI(pisteAutre) {
  if (oa) oa.close();
  const langue = $("langue").value;
  const j = await fetch(`/api/jeton-openai?salon=${SALON}&langue=${langue}`, { method: "POST" }).then((r) => r.json()).catch(() => ({}));
  if (!j.value) return statut("Traduction OpenAI indisponible.");
  const p = (oa = new RTCPeerConnection());
  p.addTrack(pisteAutre, new MediaStream([pisteAutre]));
  const canal = p.createDataChannel("oai-events");
  let ligne = null, dernier = 0, voixCommencee = false;
  const nouvelle = () => { const id = Math.random().toString(36).slice(2); ajouterLigne(id, "Traduit (OpenAI)", "", false); ligne = $(`l-${id}`); voixCommencee = false; };
  canal.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    (window.typesOA ||= {})[m.type] = (window.typesOA[m.type] || 0) + 1;
    const now = Date.now();
    if (m.type === "session.input_transcript.delta" || m.type === "session.output_transcript.delta") {
      if (!ligne || now - dernier > 2500) nouvelle();
      dernier = now;
      const zone = ligne.querySelector(m.type.includes("input") ? ".orig" : ".trad");
      zone.textContent += m.delta || "";
    }
    if (m.type === "error") statut(`OpenAI : ${m.error?.message || "erreur"}`);
  };
  p.ontrack = (e) => {
    const a = new Audio(); a.srcObject = new MediaStream([e.track]);
    const lire = () => a.play().catch(() => Son.bloque(lire)); lire();
    // Début de la voix traduite = le son de la piste OpenAI dépasse un seuil après un silence.
    const ctx = new AudioContext(); ctx.resume();
    const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(new MediaStream([e.track])).connect(an);
    const t = new Float32Array(an.fftSize); let actif = false, dernierSon = 0;
    setInterval(() => {
      const n = niveau(an, t), now = Date.now();
      if (n > 0.01) { dernierSon = now; if (!actif) { actif = true; noterDelai(now); } lecture = true; appliquerMicro(); }
      else if (actif && now - dernierSon > 800) { actif = false; lecture = false; appliquerMicro(); }
    }, 20);
  };
  await p.setLocalDescription(await p.createOffer());
  const r = await fetch("https://api.openai.com/v1/realtime/translations/calls", {
    method: "POST", body: p.localDescription.sdp, headers: { Authorization: `Bearer ${j.value}`, "Content-Type": "application/sdp" },
  });
  if (!r.ok) return statut(`OpenAI a refusé la connexion (${r.status}).`);
  await p.setRemoteDescription({ type: "answer", sdp: await r.text() });
}

// ---------- Partage d'écran : on remplace l'image de la caméra par l'écran, sans renégocier ----------
let partage = null;
function remplacerVideo(piste) {
  const t = pc && pc.getTransceivers().find((x) => (x.sender.track?.kind || x.receiver.track?.kind) === "video");
  if (t) t.sender.replaceTrack(piste);
}
async function basculerEcran() {
  const b = document.getElementById("ecran");
  if (partage) {
    partage.stop(); partage = null;
    remplacerVideo(flux.getVideoTracks()[0] || null);
    document.getElementById("v-moi").srcObject = new MediaStream(flux.getVideoTracks());
    b.textContent = "Partager l’écran"; return;
  }
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    partage = s.getVideoTracks()[0];
    partage.onended = () => { if (partage) basculerEcran(); };
    remplacerVideo(partage);
    document.getElementById("v-moi").hidden = false;
    document.getElementById("v-moi").srcObject = new MediaStream([partage]);
    b.textContent = "Arrêter le partage";
  } catch { /* partage refusé */ }
}
document.getElementById("ecran")?.addEventListener("click", basculerEcran);

// ---------- Mode « chacun son tour » : on prend la main, on parle, on rend la main ----------
let enreg = null, morceauxMain = [], langueMain = "fr", jAiLaMain = false, mainAutre = null, enAttente = false, dgMain = null, texteMain = [], provisoireMain = "";
function preparerMain(langue) {
  langueMain = langue;
  const b = $("main-bouton"); b.hidden = false;
  b.onclick = () => {
    if (jAiLaMain) return finirParole();
    if (enAttente) { ws.send(JSON.stringify({ type: "main", prendre: false })); return; } // annuler la demande
    ws.send(JSON.stringify({ type: "main", prendre: true }));
  };
}
function majMain(m) {
  const b = $("main-bouton");
  mainAutre = m.nom && !m.moi ? m.nom : null;
  if (m.moi && !jAiLaMain) commencerParole();
  enAttente = !!m.attente;
  b.disabled = false;
  if (jAiLaMain) return;
  if (mainAutre && enAttente) { b.textContent = `Demande envoyée : à toi après ${mainAutre} (rappuie pour annuler)`; b.classList.add("attente"); }
  else if (mainAutre) { b.textContent = `${mainAutre} parle : demander la parole`; b.classList.remove("attente"); }
  else { b.textContent = "Prendre la parole"; b.classList.remove("attente"); }
}
function commencerParole() {
  jAiLaMain = true; morceauxMain = []; texteMain = []; provisoireMain = "";
  const b = $("main-bouton");
  b.classList.remove("attente"); b.classList.add("en-cours"); b.textContent = "J’ai fini";
  if (navigator.vibrate) navigator.vibrate(150);
  statut("Tu as la parole : parle, puis appuie sur « J’ai fini ».");
  const audio = new MediaStream(flux.getAudioTracks().map((t) => { t.enabled = true; return t; }));
  // Deepgram en direct : ce que je dis s'écrit pas à pas, et part chez l'autre au fil de l'eau
  fetch(`/api/jeton?salon=${SALON}`, { method: "POST" }).then((r) => r.json()).then((j) => {
    if (!j.jeton || !jAiLaMain) return;
    const q = new URLSearchParams({ model: "nova-3", language: LANGUE_DG[langueMain], interim_results: "true", endpointing: "300", smart_format: "true", punctuate: "true", mip_opt_out: "true" });
    dgMain = new WebSocket(`${j.ws}://${j.hote}?${q}`, ["bearer", j.jeton]);
    dgMain.onopen = () => {
      enreg = new MediaRecorder(audio, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: DEBIT_VOIX });
      enreg.ondataavailable = (e) => { if (e.data.size) { morceauxMain.push(e.data); if (dgMain?.readyState === 1) dgMain.send(e.data); } };
      enreg.onstop = envoyerParole;
      enreg.start(100);
    };
    dgMain.onmessage = (e) => {
      const m = JSON.parse(e.data); if (m.type !== "Results") return;
      const t = m.channel?.alternatives?.[0]?.transcript || ""; if (!t) return;
      if (m.is_final) { texteMain.push(t); provisoireMain = ""; } else provisoireMain = t;
      const tout = (texteMain.join(" ") + " " + provisoireMain).trim();
      $("interim").textContent = `Toi : ${tout}`;
      if (ws.readyState === 1) ws.send(JSON.stringify({ type: "interim", texte: tout }));
    };
  }).catch(() => {});
}
function finirParole() {
  jAiLaMain = false;
  if (enreg && enreg.state !== "inactive") enreg.stop(); else envoyerParole();
  ws.send(JSON.stringify({ type: "main", prendre: false }));
  $("main-bouton").textContent = "Prendre la parole"; $("main-bouton").classList.remove("en-cours");
}
async function envoyerParole() {
  // On laisse 400 ms à Deepgram pour livrer la fin, puis on envoie le texte complet.
  if (dgMain?.readyState === 1) dgMain.send(JSON.stringify({ type: "Finalize" }));
  await new Promise((r) => setTimeout(r, 700));
  if (dgMain) { try { dgMain.close(); } catch {} dgMain = null; }
  let texte = (texteMain.join(" ") + " " + provisoireMain).trim();
  if (!texte && morceauxMain.length) { // secours : Whisper si Deepgram n'a rien rendu
    statut("Transcription…");
    const r = await fetch(`/api/transcrire?salon=${SALON}&langue=${langueMain}`, { method: "POST", headers: { "Content-Type": "audio/webm" }, body: new Blob(morceauxMain, { type: "audio/webm" }) });
    texte = ((await r.json().catch(() => ({}))).texte || "").trim();
  }
  $("interim").textContent = "";
  if (!texte) return statut("Je n’ai rien compris, recommence.");
  statut("Envoyé.");
  ws.send(JSON.stringify({ type: "phrase", texte, attente: 0 }));
}

// ---------- Chat écrit, traduit pour l'autre ----------
const journal = []; // tout ce qui se dit, pour le téléchargement en texte
function ajouterChat(m) {
  const li = document.createElement("li"); li.className = "chat-ligne" + (m.moi ? " moi" : "");
  li.innerHTML = `<div class="qui"></div><div class="trad"></div><div class="orig"></div>`;
  li.querySelector(".qui").textContent = `💬 ${m.de}`;
  li.querySelector(".trad").textContent = m.texte;
  if (m.original && m.original !== m.texte) li.querySelector(".orig").textContent = m.original;
  $("fil").prepend(li);
  journal.push(`[${new Date().toLocaleTimeString()}] (écrit) ${m.de} : ${m.texte}${m.original && m.original !== m.texte ? `  (original : ${m.original})` : ""}`);
}
$("chat")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("chat-texte").value.trim(); if (!t || !ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({ type: "chat", texte: t })); $("chat-texte").value = "";
});

// ---------- Téléchargement de la conversation en texte ----------
$("texte-dl")?.addEventListener("click", () => {
  const lignes = [...$("fil").children].reverse().map((li) => {
    const q = li.querySelector(".qui")?.textContent || "", o = li.querySelector(".orig")?.textContent || "", t = li.querySelector(".trad")?.textContent || "";
    return `${q} : ${o}${t && t !== o ? `\n   -> ${t}` : ""}`;
  });
  const b = new Blob([`Salon ${SALON}, ${new Date().toLocaleString()}\n\n` + lignes.join("\n")], { type: "text/plain;charset=utf-8" });
  telecharger(b, `conversation-${SALON}.txt`);
});
function telecharger(blob, nom) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nom; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

// ---------- Enregistrement de la session (comme Meet) : image de l'autre + les deux voix, en local ----------
let enregSession = null, morceauxSession = [], ctxSession = null;
$("enregistrer")?.addEventListener("click", () => {
  const b = $("enregistrer");
  if (enregSession) { enregSession.stop(); return; }
  ctxSession = new AudioContext(); const dest = ctxSession.createMediaStreamDestination();
  const brancher = (s) => { if (s && s.getAudioTracks().length) ctxSession.createMediaStreamSource(new MediaStream(s.getAudioTracks())).connect(dest); };
  brancher(flux);
  brancher($("v-autre").srcObject);
  window.__sonSession = dest; // les voix traduites jouées sont aussi branchées ici (voir jouerSuivant)
  const image = ($("v-autre").srcObject?.getVideoTracks() || [])[0] || (partage) || flux.getVideoTracks()[0];
  const pistes = [...dest.stream.getAudioTracks()]; if (image) pistes.unshift(image);
  morceauxSession = [];
  enregSession = new MediaRecorder(new MediaStream(pistes), { mimeType: image ? "video/webm" : "audio/webm" });
  enregSession.ondataavailable = (e) => e.data.size && morceauxSession.push(e.data);
  enregSession.onstop = () => {
    telecharger(new Blob(morceauxSession, { type: enregSession.mimeType }), `session-${SALON}-${Date.now()}.webm`);
    enregSession = null; window.__sonSession = null; ctxSession.close();
    b.textContent = "● Enregistrer la session"; b.classList.remove("en-cours");
  };
  enregSession.start(1000);
  b.textContent = "■ Arrêter l’enregistrement"; b.classList.add("en-cours");
  statut("Enregistrement en cours (gardé sur ton appareil, pas sur le serveur). Préviens l’autre personne.");
});
