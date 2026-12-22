// Mode « mains libres » (même pièce) : micros toujours ouverts, le serveur donne la parole au micro le plus fort.
// Le serveur décide de l'état (libre, parole, traduction, lecture, pause) ; la page ne fait que le suivre.
"use strict";
const Mains = (() => {
  const TEXTES = {
    fr: { calibrage: ["Silence un instant", "Je mesure le bruit de la pièce."], attente: ["En attente", "L’autre personne n’est pas encore là."],
      libre: ["À vous", "Parlez quand vous voulez."], moi: ["Je vous écoute", "Faites une pause pour terminer."], autre: ["L’autre parle", "Votre micro est coupé."],
      traduction: ["Traduction en cours", "Patientez un instant."], lecture: ["Traduction à voix haute", "Les micros sont coupés."], pause: ["En pause", "Les micros sont coupés."],
      horsligne: ["Connexion perdue", "Reconnexion en cours."], toucher: ["Touchez l’écran", "Le son s’est endormi."], echec: "La traduction n’a pas marché. Répétez.", rien: "Je n’ai rien compris. Répétez.", voix: "La voix n’a pas marché : lisez le texte.",
      pauseB: "Mettre en pause", reprendre: "Reprendre", sansSon: "Sans son (lire seulement)", tester: "Tester le son", essai: "Vous avez dû entendre deux notes. Sinon, montez le volume.",
      reglages: "Réglages", seuil: "Seuil de parole", silence: "Silence de fin", biais: "Favoriser ce micro", recal: "Remesurer le bruit", echo: "Traitement d’appel du micro (décochez si rien dans les oreillettes)",
      diag: "Dernière décision : ce micro {moi} dB, l’autre {autre} dB", bruit: "Bruit", gain: "gain automatique", oui: "actif", non: "coupé", micro: "Micro utilisé" },
    zh: { calibrage: ["请安静一下", "正在测量周围的噪音。"], attente: ["请稍等", "对方还没有加入。"],
      libre: ["请说话", "想说就说，不用按键。"], moi: ["正在听您说", "停顿一下就算说完。"], autre: ["对方正在说话", "您的麦克风已关闭。"],
      traduction: ["正在翻译", "请稍等。"], lecture: ["正在播放翻译", "麦克风已关闭。"], pause: ["已暂停", "麦克风已关闭。"],
      horsligne: ["连接中断", "正在重新连接。"], toucher: ["请点一下屏幕", "声音休眠了。"], echec: "翻译失败，请再说一遍。", rien: "没有听清，请再说一遍。", voix: "语音播放失败，请看文字。",
      pauseB: "暂停", reprendre: "继续", sansSon: "静音（只看文字）", tester: "测试声音", essai: "您应该听到了两个音。如果没有，请调大音量。",
      reglages: "设置", seuil: "说话音量门限", silence: "停顿多久算说完", biais: "优先本机麦克风", recal: "重新测量噪音", echo: "通话模式处理（耳机没声音就取消勾选）",
      diag: "上次判断：本机 {moi} dB，对方 {autre} dB", bruit: "噪音", gain: "自动增益", oui: "开", non: "关", micro: "使用的麦克风" },
    en: { calibrage: ["Quiet for a moment", "Measuring the room noise."], attente: ["Waiting", "The other person is not here yet."],
      libre: ["Your turn", "Speak whenever you like."], moi: ["Listening", "Pause to finish."], autre: ["The other person is speaking", "Your mic is off."],
      traduction: ["Translating", "One moment."], lecture: ["Playing the translation", "Mics are off."], pause: ["Paused", "Mics are off."],
      horsligne: ["Connection lost", "Reconnecting."], toucher: ["Tap the screen", "The sound went to sleep."], echec: "Translation failed. Please repeat.", rien: "I did not catch that. Please repeat.", voix: "The voice failed: please read the text.",
      pauseB: "Pause", reprendre: "Resume", sansSon: "No sound (text only)", tester: "Test the sound", essai: "You should have heard two notes. If not, turn the volume up.",
      reglages: "Settings", seuil: "Speech threshold", silence: "End silence", biais: "Favour this mic", recal: "Measure noise again", echo: "Call processing on the mic (untick if earbuds stay silent)",
      diag: "Last decision: this mic {moi} dB, other {autre} dB", bruit: "Noise", gain: "automatic gain", oui: "on", non: "off", micro: "Microphone in use" },
  };
  const GARDE = 25;           // paquets de 60 ms gardés avant la prise de parole (1,5 s) : on ne perd pas le début
  const PLANCHER = 0.0008;    // bruit minimal supposé (un micro parfaitement muet fausserait la comparaison)
  const MAX_PAROLE = 25000;

  let T = TEXTES.fr, langue = "fr", lance = false, ctx = null, noeud = null, source = null;
  let etat = { etat: "attente", moi: false, tour: 0 }, horsLigne = false, message = "", messageJusqua = 0;
  let bruit = 0, mesure = [], anneau = [], ouvertDepuis = 0, voixDeSuite = 0, sourdJusqua = 0;
  let tour = null;            // ma prise de parole en cours
  let lecture = null;         // voix traduite en cours
  const reglage = (nom, def) => Number(localStorage.getItem(`mains-${nom}`) ?? def);
  const R = { seuil: reglage("seuil", 12), silence: reglage("silence", 900), biais: reglage("biais", 0), son: reglage("son", 1), echo: reglage("echo", 1) };
  const db = (rms) => 20 * Math.log10(Math.max(rms, 1e-6) / bruit);
  const dire = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  const alerter = (texte) => { message = texte; messageJusqua = Date.now() + 4000; };

  async function preparer(l) {
    langue = l; T = TEXTES[l] || TEXTES.en;
    horsLigne = false;
    document.body.classList.add("mains");
    $("mains").hidden = false; $("mains").lang = l;
    etiquettes(); dessiner();
    dire({ type: "mains-son-choix", son: !!R.son });
    if (lance) return; lance = true;
    ctx = window.ctxMains || new AudioContext();
    ctx.resume().catch(() => {});
    document.addEventListener("click", () => { if (ctx.state !== "running") ctx.resume().then(dessiner).catch(() => {}); });
    ctx.onstatechange = () => dessiner();
    try {
      await ctx.audioWorklet.addModule("/capture.js");
      noeud = new AudioWorkletNode(ctx, "capture");
      noeud.port.onmessage = (e) => paquet(e.data.pcm, e.data.rms);
      const muet = ctx.createGain(); muet.gain.value = 0;
      noeud.connect(muet).connect(ctx.destination);
      if (R.echo) brancher(); else await reprendreMicro();
    } catch (e) { console.error(e); lance = false; alerter("Micro : " + e.message); return dessiner(); }
    garderAllume();
    document.addEventListener("visibilitychange", () => { if (!document.hidden) { garderAllume(); ctx.resume().catch(() => {}); } });
    setInterval(dessiner, 500);
  }
  function brancher() { source?.disconnect(); source = ctx.createMediaStreamSource(new MediaStream(flux.getAudioTracks())); source.connect(noeud); }
  // Avec ou sans le traitement « appel » : sur certains téléphones il envoie le son au mauvais endroit (oreillettes muettes).
  async function reprendreMicro() {
    for (const t of flux.getAudioTracks()) t.stop();
    flux = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !!R.echo, noiseSuppression: false, autoGainControl: false } });
    brancher(); bruit = 0; mesure = [];
  }
  function garderAllume() { navigator.wakeLock?.request("screen").catch(() => {}); } // l'écran ne doit pas s'éteindre tout seul

  // Un paquet de son toutes les 60 ms : c'est ici que tout se joue côté page.
  function paquet(pcm, rms) {
    if (!bruit) { // calibrage : 1,5 s, on prend un niveau bas (le 30e centile) au cas où quelqu'un parle déjà
      mesure.push(rms);
      if (mesure.length >= 25) { bruit = Math.max(PLANCHER, [...mesure].sort((a, b) => a - b)[7]); mesure = []; dessiner(); }
      return;
    }
    const niveau = db(rms);
    $("mains-barre").style.width = `${Math.max(0, Math.min(100, niveau * 2.5))}%`;
    if (tour) return pendantParole(pcm, rms, niveau);
    if (etat.etat !== "libre" || horsLigne) return;
    // 350 ms sourdes à la réouverture (fin de la voix traduite), et pendant le son d'essai.
    if (performance.now() - ouvertDepuis < 350 || performance.now() < sourdJusqua) return;
    anneau.push(pcm); if (anneau.length > GARDE) anneau.shift();
    // Le bruit suit la pièce : vite vers le bas, très lentement vers le haut, jamais pendant qu'on parle.
    if (rms < bruit) bruit = Math.max(PLANCHER, bruit * 0.9 + rms * 0.1);
    else if (niveau < R.seuil / 2) bruit = bruit * 0.98 + rms * 0.02;
    voixDeSuite = niveau > R.seuil ? voixDeSuite + 1 : 0;
    dire({ type: "mains-niveau", db: Math.round((niveau + R.biais) * 10) / 10, voix: voixDeSuite > 0 });
  }

  // ---------- J'ai la parole ----------
  function commencer(numero) {
    const t = (tour = { numero, textes: [], provisoire: "", file: anneau.splice(0), dg: null, debut: performance.now(), dernierSon: performance.now(), pic: 0, paquets: 0, fini: false, confirme: null });
    if (navigator.vibrate) navigator.vibrate(80);
    fetch(`/api/jeton?salon=${SALON}`, { method: "POST", signal: AbortSignal.timeout(5000) }).then((r) => r.json()).then((j) => {
      if (tour !== t) return;
      if (!j.jeton) return abandonner(T.echec);
      const q = new URLSearchParams({ model: "nova-3", language: LANGUE_DG[langue], encoding: "linear16", sample_rate: "16000", channels: "1",
        interim_results: "true", endpointing: "300", smart_format: "true", punctuate: "true", mip_opt_out: "true" });
      const d = (t.dg = new WebSocket(`${j.ws}://${j.hote}?${q}`, ["bearer", j.jeton]));
      d.onopen = () => { for (const p of t.file.splice(0)) d.send(p); t.confirme?.ouvert(); };
      d.onmessage = (e) => {
        const m = JSON.parse(e.data); if (m.type !== "Results") return;
        const x = m.channel?.alternatives?.[0]?.transcript || "";
        if (x) { if (m.is_final) { t.textes.push(x); t.provisoire = ""; } else t.provisoire = x; dessiner(); }
        if (m.from_finalize) t.confirme?.final();
      };
      d.onerror = d.onclose = () => t.confirme?.final();
    }).catch(() => { if (tour === t) abandonner(T.echec); });
  }
  function pendantParole(pcm, rms, niveau) {
    const t = tour; if (t.fini) return;
    if (t.dg?.readyState === 1) t.dg.send(pcm); else t.file.push(pcm);
    const now = performance.now();
    t.pic = Math.max(t.pic, niveau);
    // Fin de phrase : silence. La voix du voisin, plus faible que la mienne (20 dB sous mon pic), compte comme du silence.
    if (niveau > Math.max(R.seuil - 3, t.pic - 20)) t.dernierSon = now;
    if (++t.paquets % 8 === 0) dire({ type: "mains-niveau", db: Math.round(niveau), voix: true }); // « je suis toujours là »
    if (now - t.dernierSon > R.silence || now - t.debut > MAX_PAROLE) finir();
  }
  async function finir() {
    const t = tour; t.fini = true;
    dire({ type: "mains-fin", tour: t.numero });
    // On attend que Deepgram ait rendu la fin de la phrase, 3 s au plus.
    await new Promise((ok) => {
      const garde = setTimeout(ok, 3000);
      const final = () => { clearTimeout(garde); ok(); };
      const demander = () => t.dg.send(JSON.stringify({ type: "Finalize" }));
      t.confirme = { final, ouvert: demander };
      if (t.dg?.readyState === 1) demander(); else if (t.dg && t.dg.readyState > 1) final();
    });
    fermerDg(t);
    if (tour !== t) return; // le serveur a repris la main entre-temps
    tour = null;
    const texte = (t.textes.join(" ") + " " + t.provisoire).trim();
    if (!texte) alerter(T.rien);
    dire({ type: "mains-phrase", tour: t.numero, texte });
  }
  function fermerDg(t) { if (t.dg) { t.dg.onmessage = null; try { t.dg.close(); } catch {} t.dg = null; } }
  function abandonner(texte) {
    const t = tour; if (!t) return; tour = null; fermerDg(t);
    if (texte) alerter(texte);
    dire({ type: "mains-abandon", tour: t.numero }); dessiner();
  }

  // ---------- Voix traduite ----------
  // Jouée par le contexte audio ouvert au clic « Entrer » (iPhone et iPad refusent sinon).
  async function jouer(m) {
    arreterLecture();
    const l = (lecture = { tour: m.tour, source: null, garde: null });
    const fin = () => { if (lecture !== l) return; arreterLecture(); dire({ type: "mains-lu", tour: l.tour }); };
    l.garde = setTimeout(fin, (m.duree || 8000) + 2500); // filet : lecture qui ne finit pas
    try {
      const octets = Uint8Array.from(atob(m.audio), (c) => c.charCodeAt(0));
      await jouerOctets(octets.buffer, l, fin);
    } catch (e) { console.error("lecture", e); fin(); }
  }
  async function jouerOctets(octets, l, fin) {
    if (ctx.state !== "running") await Promise.race([ctx.resume(), new Promise((ok) => setTimeout(ok, 500))]);
    const copie = octets.slice(0);
    if (ctx.state !== "running") Son.bloque(() => ctx.resume().then(() => jouerOctets(copie, {}, () => {}))); // son refusé : on propose de toucher
    const tampon = await ctx.decodeAudioData(octets);
    if (l.tour !== undefined && lecture !== l) return;
    const s = (l.source = ctx.createBufferSource()); s.buffer = tampon; s.connect(ctx.destination);
    s.onended = fin; s.start();
  }
  function arreterLecture() {
    const l = lecture; if (!l) return; lecture = null; clearTimeout(l.garde);
    if (l.source) { l.source.onended = null; try { l.source.stop(); } catch {} }
  }
  // Même chemin que les voix traduites : si ces deux notes s'entendent, la traduction s'entendra.
  async function essayerSon() {
    sourdJusqua = performance.now() + 1500; anneau = []; voixDeSuite = 0;
    await ctx.resume().catch(() => {});
    await jouerOctets(Son.bip(), {}, () => {});
    alerter(T.essai); dessiner();
  }
  function texteRecu(texte) { $("mains-recu").textContent = texte; $("mains-recu").hidden = false; }

  // ---------- État venu du serveur ----------
  function recevoir(m) {
    if (m.type === "mains-son") return R.son ? jouer(m) : dire({ type: "mains-lu", tour: m.tour });
    const avant = etat; etat = m; horsLigne = false;
    if (m.etat === "libre" && avant.etat !== "libre") { anneau = []; voixDeSuite = 0; ouvertDepuis = performance.now(); }
    if (m.etat === "parole" && m.moi && (!tour || tour.numero !== m.tour) && !(avant.etat === "parole" && avant.tour === m.tour)) commencer(m.tour);
    // Le serveur a fermé mon tour (délai dépassé, pause, départ) : j'arrête tout.
    if (tour && (m.tour !== tour.numero || !m.moi || !["parole", "traduction"].includes(m.etat))) { fermerDg(tour); tour.fini = true; tour = null; }
    if (lecture && (m.etat !== "lecture" || m.tour !== lecture.tour)) arreterLecture();
    if (m.alerte && T[m.alerte]) alerter(T[m.alerte]);
    if (m.scores) $("mains-diag").dataset.scores = JSON.stringify(m.scores);
    dessiner();
  }
  function perdu() { horsLigne = true; if (tour) { fermerDg(tour); tour = null; } arreterLecture(); dessiner(); }

  function dessiner() {
    if ($("mains").hidden) return;
    let cle = etat.etat;
    if (cle === "parole") cle = etat.moi ? (tour && !tour.fini ? "moi" : "traduction") : "autre";
    if (cle === "libre" && !bruit) cle = "calibrage";
    if (ctx && ctx.state !== "running") cle = "toucher";
    if (horsLigne) cle = "horsligne";
    const [titre, sous] = T[cle] || T.attente;
    $("mains-etat").className = `mains-etat ${cle}`; $("mains-etat").dataset.etat = cle;
    $("mains-titre").textContent = titre;
    $("mains-sous").textContent = message && Date.now() < messageJusqua ? message : sous;
    $("mains-direct").textContent = tour ? (tour.textes.join(" ") + " " + tour.provisoire).trim() : "";
    $("mains-pause").textContent = etat.etat === "pause" ? T.reprendre : T.pauseB;
    const s = $("mains-diag").dataset.scores, piste = flux?.getAudioTracks()[0], r = piste?.getSettings() || {};
    $("mains-diag").textContent = (s ? T.diag.replace("{moi}", JSON.parse(s).moi).replace("{autre}", JSON.parse(s).autre) + ". " : "")
      + (bruit ? `${T.bruit} ${Math.round(20 * Math.log10(bruit))} dB, ${T.gain} ${r.autoGainControl ? T.oui : T.non}. ${T.micro} : ${piste?.label || "?"}` : "");
  }
  function etiquettes() {
    $("mains-reglages-titre").textContent = T.reglages; $("mains-recal").textContent = T.recal; $("mains-essai").textContent = T.tester;
    $("mains-sanson-nom").textContent = T.sansSon; $("mains-echo-nom").textContent = T.echo;
    for (const [nom, unite] of [["seuil", "dB"], ["silence", "ms"], ["biais", "dB"]]) {
      const c = $(`mains-${nom}`), v = () => { $(`mains-${nom}-nom`).textContent = `${T[nom]} : ${R[nom]} ${unite}`; };
      c.value = R[nom]; v();
      c.oninput = () => { R[nom] = Number(c.value); localStorage.setItem(`mains-${nom}`, c.value); v(); };
    }
    $("mains-recal").onclick = () => { bruit = 0; mesure = []; dessiner(); };
    $("mains-pause").onclick = () => dire({ type: "mains-pause", pause: etat.etat !== "pause" });
    $("mains-essai").onclick = () => essayerSon().catch((e) => alerter(e.message));
    $("mains-sanson").checked = !R.son;
    $("mains-sanson").onchange = () => {
      R.son = $("mains-sanson").checked ? 0 : 1; localStorage.setItem("mains-son", R.son);
      dire({ type: "mains-son-choix", son: !!R.son });
      if (!R.son && lecture) { const n = lecture.tour; arreterLecture(); dire({ type: "mains-lu", tour: n }); }
    };
    $("mains-echo").checked = !!R.echo;
    $("mains-echo").onchange = () => { R.echo = $("mains-echo").checked ? 1 : 0; localStorage.setItem("mains-echo", R.echo); reprendreMicro().catch((e) => alerter("Micro : " + e.message)); };
  }
  return { preparer, recevoir, perdu, texteRecu, get etat() { return etat; }, get bruit() { return bruit; }, get lecture() { return !!lecture; } };
})();
