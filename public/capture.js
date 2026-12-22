// Mains libres : découpe le son du micro en paquets de 60 ms, en PCM 16 bits à 16 kHz, avec leur niveau.
class Capture extends AudioWorkletProcessor {
  constructor() { super(); this.pas = sampleRate / 16000; this.pos = 0; this.somme = 0; this.n = 0; this.carres = 0; this.i = 0; this.pcm = new Int16Array(960); }
  process(entrees) {
    const c = entrees[0]?.[0]; if (!c) return true;
    for (const x of c) {
      this.somme += x; this.n++; this.pos++;
      if (this.pos < this.pas) continue;
      this.pos -= this.pas;
      const v = Math.max(-1, Math.min(1, this.somme / this.n)); this.somme = 0; this.n = 0;
      this.pcm[this.i++] = v * 32767; this.carres += v * v;
      if (this.i === this.pcm.length) {
        this.port.postMessage({ pcm: this.pcm.buffer, rms: Math.sqrt(this.carres / this.i) }, [this.pcm.buffer]);
        this.pcm = new Int16Array(960); this.i = 0; this.carres = 0;
      }
    }
    return true;
  }
}
registerProcessor("capture", Capture);
