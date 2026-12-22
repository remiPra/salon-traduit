// Son : un bip d'essai, et un bouton « Activer le son » quand le navigateur bloque la lecture.
"use strict";
const Son = (() => {
  // Deux notes (0,8 s) fabriquées ici, au même format que les voix traduites (un fichier joué par la page).
  function bip() {
    const sr = 16000, n = sr * 0.8, o = new DataView(new ArrayBuffer(44 + n * 2));
    const texte = (p, s) => [...s].forEach((c, i) => o.setUint8(p + i, c.charCodeAt(0)));
    texte(0, "RIFF"); o.setUint32(4, 36 + n * 2, true); texte(8, "WAVEfmt "); o.setUint32(16, 16, true);
    o.setUint16(20, 1, true); o.setUint16(22, 1, true); o.setUint32(24, sr, true); o.setUint32(28, sr * 2, true);
    o.setUint16(32, 2, true); o.setUint16(34, 16, true); texte(36, "data"); o.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) o.setInt16(44 + i * 2, Math.sin(i / sr * 2 * Math.PI * (i < n / 2 ? 523 : 784)) * 9000, true);
    return o.buffer;
  }
  // Bouton affiché seulement quand une lecture a été refusée : un toucher suffit à la débloquer.
  function bloque(rejouer, texte = "Toucher pour activer le son") {
    let b = document.getElementById("son-bloque");
    if (!b) { b = document.createElement("button"); b.id = "son-bloque"; b.className = "principal stop"; document.body.appendChild(b); }
    b.textContent = texte; b.hidden = false;
    b.onclick = () => { b.hidden = true; rejouer(); };
  }
  function essayer() {
    const a = new Audio(URL.createObjectURL(new Blob([bip()], { type: "audio/wav" })));
    a.play().catch(() => bloque(essayer));
  }
  return { bip, bloque, essayer };
})();
document.getElementById("test-son")?.addEventListener("click", Son.essayer);
