// Sous-titres en direct : micro -> OpenAI gpt-realtime-translate (jeton éphémère du serveur) -> texte affiché.
const $ = (i) => document.getElementById(i);
const burger = $("burger"), menu = $("menu");
burger.onclick = () => { const o = menu.hidden; menu.hidden = !o; burger.setAttribute("aria-expanded", String(o)); };
let pc = null, flux = null, audio = null;
const statut = (t) => ($("statut").textContent = t);
function garder(div) { if (div.textContent.length > 1500) div.textContent = div.textContent.slice(-1200); div.scrollTop = div.scrollHeight; }
async function demarrer() {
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
function arreter() {
  if (pc) pc.close(); pc = null;
  if (flux) flux.getTracks().forEach((t) => t.stop()); flux = null;
  $("go").textContent = "Démarrer"; $("go").classList.remove("stop"); statut("Arrêté.");
}
$("voix").onchange = () => { if (audio) audio.muted = !$("voix").checked; };
$("go").onclick = () => (pc ? arreter() : demarrer().catch((e) => { arreter(); statut("Micro refusé ou erreur : " + e.message); }));
