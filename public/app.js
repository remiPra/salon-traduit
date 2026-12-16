// Salon traduit : côté navigateur.
// Le micro part en direct vers Deepgram (clé temporaire de 30 s fabriquée par notre serveur).
// Chaque phrase finie part au serveur, qui traduit et fait parler la voix chez l'autre.
"use strict";
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SALON = params.get("salon");
const HOTE = params.get("hote") || "";
const LANGUE_DG = { fr: "fr", en: "en", es: "es" };

let ws, dg, recorder, flux, pc, micCoupe = false, lecture = false, morceaux = [], finPhrase = 0;
const fileSon = [];

function statut(t) { $("statut").textContent = t; }

// ---------- Accueil ----------
if (!SALON) {
  $("accueil").hidden = false;
  $("creer").onclick = async () => {
    const r = await fetch("/api/salon", { method: "POST" }).then((x) => x.json());
    location.href = `/?salon=${r.code}&hote=${r.hote}`;
  };
} else {
  $("entree").hidden = false;
  $("code-salon").textContent = SALON;
  $("nom").value = localStorage.getItem("salon-nom") || "";
  $("langue").value = localStorage.getItem("salon-langue") || (navigator.language || "fr").slice(0, 2).replace(/^(?!fr|en|es).*/, "en");
  if (HOTE) $("case-voix").hidden = false;
  $("entrer").onclick = entrer;
}

async function entrer() {
  const nom = $("nom").value.trim() || "Invité";
  const langue = $("langue").value;
  localStorage.setItem("salon-nom", nom); localStorage.setItem("salon-langue", langue);
  $("entree").hidden = true; $("salon").hidden = false;
  if (HOTE) { $("lien-bloc").hidden = false; $("lien").value = `${location.origin}/?salon=${SALON}`; }
  $("copier").onclick = () => navigator.clipboard.writeText($("lien").value).then(() => ($("copier").textContent = "Copié"));
  try {
    flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: $("video").checked });
  } catch {
    try { flux = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return statut("Micro refusé : autorisez-le dans le navigateur."); }
  }
  if (flux.getVideoTracks().length) $("v-moi").srcObject = new MediaStream(flux.getVideoTracks());
  else $("v-moi").hidden = true;
  $("micro").onclick = () => { micCoupe = !micCoupe; appliquerMicro(); $("micro").textContent = micCoupe ? "Rallumer le micro" : "Couper le micro"; };
  connecter(nom, langue);
  ecouter(langue);
}

function appliquerMicro() {
  const off = micCoupe || (lecture && $("anti-echo").checked);
  for (const t of flux.getAudioTracks()) t.enabled = !off;
}

// ---------- Relais ----------
function connecter(nom, langue) {
  ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: "rejoindre", salon: SALON, nom, langue, hote: HOTE }));
    if (HOTE) ws.send(JSON.stringify({ type: "voix", remi: $("voix-remi").checked }));
  };
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.type === "erreur") statut(m.texte);
    if (m.type === "membres") statut(m.liste.length < 2 ? "En attente de l'autre personne..." : `En ligne : ${m.liste.map((x) => `${x.nom} (${x.langue})`).join(", ")}`);
    if (m.type === "bienvenue" && m.initiateur) demarrerVideo(true);
    if (m.type === "pair-arrive") demarrerVideo(false);
    if (m.type === "pair-parti") { statut("L'autre personne est partie."); if (pc) { pc.close(); pc = null; } }
    if (m.type === "signal") signal(m.data);
    if (m.type === "interim") $("interim").textContent = `${m.de} : ${m.texte}`;
    if (m.type === "original") ajouterLigne(m.id, m.de, m.texte, m.moi);
    if (m.type === "traduit-envoye") completerLigne(m.id, m.texte, m.delai, "envoyé");
    if (m.type === "traduit") {
      $("interim").textContent = "";
      completerLigne(m.id, m.texte, m.delai, "reçu");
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
  a.onended = a.onerror = () => setTimeout(jouerSuivant, 150);
  a.play().catch(() => setTimeout(jouerSuivant, 150));
}

// ---------- Deepgram (écoute) ----------
async function ecouter(langue) {
  const j = await fetch(`/api/jeton?salon=${SALON}`, { method: "POST" }).then((r) => r.json()).catch(() => ({}));
  if (!j.jeton) { statut("Écoute indisponible, nouvel essai dans 5 s."); return setTimeout(() => ecouter(langue), 5000); }
  const q = new URLSearchParams({ model: "nova-3", language: LANGUE_DG[langue], interim_results: "true", endpointing: "400",
    utterance_end_ms: "1200", smart_format: "true", punctuate: "true", vad_events: "true", mip_opt_out: "true" });
  dg = new WebSocket(`${j.ws}://${j.hote}?${q}`, ["bearer", j.jeton]);
  const garde = setInterval(() => { if (dg.readyState === 1) dg.send(JSON.stringify({ type: "KeepAlive" })); }, 8000);
  dg.onopen = () => {
    const audio = new MediaStream(flux.getAudioTracks());
    recorder = new MediaRecorder(audio, { mimeType: "audio/webm;codecs=opus" });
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
  pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  const v = flux.getVideoTracks();
  if (v.length) pc.addTrack(v[0], flux); else pc.addTransceiver("video", { direction: "recvonly" });
  // Pas d'audio d'origine : l'autre n'entend que la voix traduite.
  pc.onicecandidate = (e) => e.candidate && ws.send(JSON.stringify({ type: "signal", data: { candidate: e.candidate } }));
  pc.ontrack = (e) => { $("v-autre").srcObject = e.streams[0] || new MediaStream([e.track]); };
  if (initiateur) pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => ws.send(JSON.stringify({ type: "signal", data: { sdp: pc.localDescription } })));
}
async function signal(d) {
  if (!pc) demarrerVideo(false);
  if (d.sdp) {
    await pc.setRemoteDescription(d.sdp);
    if (d.sdp.type === "offer") { await pc.setLocalDescription(await pc.createAnswer()); ws.send(JSON.stringify({ type: "signal", data: { sdp: pc.localDescription } })); }
  } else if (d.candidate) { try { await pc.addIceCandidate(d.candidate); } catch { /* ignoré */ } }
}
