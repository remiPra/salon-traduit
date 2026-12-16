// Sous-titres en direct : micro -> OpenAI gpt-realtime-translate (jeton éphémère du serveur) -> texte affiché.
const $ = (i) => document.getElementById(i);
const burger = $("burger"), menu = $("menu");
burger.onclick = () => { const o = menu.hidden; menu.hidden = !o; burger.setAttribute("aria-expanded", String(o)); };
let pc = null, flux = null, audio = null;
const statut = (t) => ($("statut").textContent = t);
function garder(div) { if (div.textContent.length > 1500) div.textContent = div.textContent.slice(-1200); div.scrollTop = div.scrollHeight; }
// ---------- Mode Deepgram : le français s'écrit tout de suite, la traduction suit en continu ----------
const LANGUE_DG = { fr: "fr", en: "en", es: "es", zh: "zh-CN", ar: "ar" };
const MODELE_DG = () => "nova-3";
let dg = null, rec = null, garde = null;
let fixeTrad = "", enCours = "", vol = false, attente = null;
let passe = [], phrase = ""; // les dernières phrases dites, pour donner le contexte à la traduction
const motAMotMauvais = () => ["zh", "ar"].includes($("langue").value);
async function traduireTexte(texte) {
  const r = await fetch("/api/traduire-solo", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ texte, de: $("source").value, vers: $("langue").value, contexte: passe.join(" ") }) });
  return (await r.json().catch(() => ({}))).texte || "";
}
function afficher(provisoire) { $("trad").textContent = fixeTrad + (provisoire ? provisoire : ""); garder($("trad")); }
async function traduireProvisoire(texte) {
  if (vol) { attente = texte; return; }
  vol = true;
  try { const t = await traduireTexte(texte); if (texte === enCours) afficher(t); } catch {}
  vol = false;
  if (attente && attente === enCours) { const a = attente; attente = null; traduireProvisoire(a); } else attente = null;
}
async function demarrerDeepgram() {
  const r = await fetch("/api/dg-solo", { method: "POST" });
  if (r.status === 401) { location.href = "/entrer.html"; return; }
  const j = await r.json().catch(() => ({}));
  if (!j.jeton) return statut("Écoute indisponible, réessaie.");
  flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  passe = [];
  const q = new URLSearchParams({ model: MODELE_DG($("source").value), language: LANGUE_DG[$("source").value], interim_results: "true", endpointing: "500",
    smart_format: "true", punctuate: "true", mip_opt_out: "true" });
  dg = new WebSocket(`${j.ws}://${j.hote}?${q}`, ["bearer", j.jeton]);
  garde = setInterval(() => { if (dg && dg.readyState === 1) dg.send(JSON.stringify({ type: "KeepAlive" })); }, 8000);
  let fixeOrig = "";
  dg.onopen = () => {
    rec = new MediaRecorder(flux, { mimeType: "audio/webm;codecs=opus" });
    rec.ondataavailable = (e) => { if (e.data.size && dg.readyState === 1) dg.send(e.data); };
    rec.start(100);
    statut("C'est parti : parle, la traduction s'écrit en dessous.");
  };
  phrase = "";
  dg.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.type !== "Results") return;
    const t = m.channel?.alternatives?.[0]?.transcript || "";
    if (!t && !m.speech_final) return;
    if (m.is_final) {
      if (t) { phrase = (phrase + " " + t).trim(); fixeOrig += t + " "; }
      enCours = "";
      $("orig").textContent = fixeOrig; garder($("orig"));
      // On traduit la PHRASE entière (fin de parole ou ponctuation finale), jamais des bouts.
      if (phrase && (m.speech_final || /[.?!。？！]$/.test(phrase))) {
        const aTraduire = phrase; phrase = "";
        afficher(motAMotMauvais() ? " …" : "");
        const tr = await traduireTexte(aTraduire).catch(() => "");
        passe = [...passe, aTraduire].slice(-2);
        fixeTrad += tr + (motAMotMauvais() ? "" : " "); afficher("");
      } else if (!motAMotMauvais()) traduireProvisoire(phrase);
      else afficher(" …");
    } else {
      enCours = (phrase + " " + t).trim();
      $("orig").textContent = fixeOrig + t; garder($("orig"));
      if (!motAMotMauvais()) traduireProvisoire(enCours); else afficher(" …");
    }
  };
  dg.onclose = () => { if (pc === "dg") arreter(); };
  pc = "dg";
  $("go").textContent = "Arrêter"; $("go").classList.add("stop");
}
async function demarrer() {
  if ($("moteur").value !== "main") { $("orig").textContent = ""; $("trad").textContent = ""; fixeTrad = ""; }
  enCours = "";
  if ($("moteur").value === "dg") return demarrerDeepgram();
  if ($("moteur").value === "main") { // pas à pas avec Deepgram tant que j'ai la parole
    await demarrerDeepgram(); $("go").textContent = "J’ai fini"; return;
  }
  statut("Connexion…");
  const r = await fetch(`/api/jeton-solo?langue=${$("langue").value}`, { method: "POST" });
  if (r.status === 401) { location.href = "/entrer.html"; return; }
  const j = await r.json().catch(() => ({}));
  if (!j.value) return statut("Traduction indisponible, réessaie dans un instant.");
  flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  pc = new RTCPeerConnection();
  pc.addTrack(flux.getAudioTracks()[0], flux);
  const canal = pc.createDataChannel("oai-events");
  let dernier = 0;
  canal.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch { return; }
    const now = Date.now();
    if (m.type === "session.input_transcript.delta" || m.type === "session.output_transcript.delta") {
      const div = m.type.includes("input") ? $("orig") : $("trad");
      if (now - dernier > 2500 && div.textContent) div.textContent += "\n";
      dernier = now; div.textContent += m.delta || ""; garder(div);
    }
    if (m.type === "error") statut(`Erreur : ${m.error?.message || "inconnue"}`);
  };
  pc.ontrack = (e) => { audio = new Audio(); audio.srcObject = new MediaStream([e.track]); audio.muted = !$("voix").checked; audio.play().catch(() => {}); };
  await pc.setLocalDescription(await pc.createOffer());
  const rep = await fetch("https://api.openai.com/v1/realtime/translations/calls", { method: "POST", body: pc.localDescription.sdp, headers: { Authorization: `Bearer ${j.value}`, "Content-Type": "application/sdp" } });
  if (!rep.ok) { arreter(); return statut(`Connexion refusée (${rep.status}).`); }
  await pc.setRemoteDescription({ type: "answer", sdp: await rep.text() });
  statut("C'est parti : parle, la traduction s'écrit en dessous.");
  $("go").textContent = "Arrêter"; $("go").classList.add("stop");
}
// ---------- Mode « je prends la main » : j'enregistre, puis Whisper transcrit et DeepSeek traduit ----------
let enreg = null, morceaux = [];
async function demarrerMain() {
  flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  morceaux = [];
  enreg = new MediaRecorder(flux, { mimeType: "audio/webm;codecs=opus" });
  enreg.ondataavailable = (e) => e.data.size && morceaux.push(e.data);
  enreg.onstop = async () => {
    flux.getTracks().forEach((t) => t.stop()); flux = null;
    const blob = new Blob(morceaux, { type: "audio/webm" });
    if (blob.size < 2000) return statut("Trop court.");
    statut("Transcription…");
    const r = await fetch(`/api/transcrire?langue=${$("source").value}`, { method: "POST", headers: { "Content-Type": "audio/webm" }, body: blob });
    if (r.status === 401) { location.href = "/entrer.html"; return; }
    const d = await r.json().catch(() => ({}));
    if (!d.texte) return statut("Rien compris, recommence.");
    $("orig").textContent += ($("orig").textContent ? "\n" : "") + d.texte; garder($("orig"));
    statut("Traduction…");
    const tr = await traduireTexte(d.texte).catch(() => "");
    fixeTrad += (fixeTrad ? "\n" : "") + tr; afficher(""); statut("Appuie sur « Prendre la parole » pour continuer.");
  };
  enreg.start();
  pc = "main";
  $("go").textContent = "J’ai fini"; $("go").classList.add("stop");
  statut("Tu as la parole : parle, puis appuie sur « J’ai fini ».");
}
function arreter() {
  if (pc === "main") { pc = null; if (enreg && enreg.state !== "inactive") enreg.stop(); $("go").textContent = "Prendre la parole"; $("go").classList.remove("stop"); return; }
  if (pc && pc !== "dg") pc.close();
  const p = pc; pc = null;
  if (p === "dg" && phrase) { const reste = (phrase + " " + enCours).trim(); phrase = ""; traduireTexte(reste).then((tr) => { fixeTrad += tr + " "; afficher(""); }).catch(() => {}); }
  if (p === "dg") { try { rec && rec.stop(); } catch {} clearInterval(garde); if (dg && dg.readyState <= 1) dg.close(); dg = null; }
  if (flux) flux.getTracks().forEach((t) => t.stop()); flux = null;
  $("go").textContent = $("moteur").value === "main" ? "Prendre la parole" : "Démarrer"; $("go").classList.remove("stop"); statut("Arrêté.");
}
$("voix").onchange = () => { if (audio) audio.muted = !$("voix").checked; };
$("go").onclick = () => (pc ? arreter() : demarrer().catch((e) => { arreter(); statut("Micro refusé ou erreur : " + e.message); }));

$("moteur").onchange = () => { if (!pc) $("go").textContent = $("moteur").value === "main" ? "Prendre la parole" : "Démarrer"; };

// ---------- Compteur de coût en direct (estimation au temps d'écoute) ----------
const TARIF_MIN = { dg: 0.0087, main: 0.0087, oa: 0.034 };
let debutCout = 0, totalCout = 0, moteurCout = "dg";
setInterval(() => {
  const actif = !!pc;
  if (actif && !debutCout) { debutCout = Date.now(); moteurCout = $("moteur").value; }
  if (!actif && debutCout) { totalCout += (Date.now() - debutCout) / 60000 * TARIF_MIN[moteurCout]; debutCout = 0; }
  const enCours = debutCout ? (Date.now() - debutCout) / 60000 * TARIF_MIN[moteurCout] : 0;
  const c = totalCout + enCours;
  $("cout").textContent = `Coût de cette session : ${c.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 3 })} $ (estimation)`;
}, 1000);
