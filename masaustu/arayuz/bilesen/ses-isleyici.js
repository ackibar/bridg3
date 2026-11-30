// AudioWorklet: mikrofonun ham PCM'ini (ilk kanal) ~2048 örneklik parçalar halinde ana iş parçacığına yollar (ses-canli-kayit.js).
class Toplayici extends AudioWorkletProcessor {
  constructor() { super(); this.tampon = new Float32Array(2048); this.n = 0; }
  process(girisler) {
    const k = girisler[0]?.[0];
    if (k) {
      for (let i = 0; i < k.length; i++) {
        this.tampon[this.n++] = k[i];
        if (this.n === this.tampon.length) { this.port.postMessage(this.tampon.slice(0)); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('b3-toplayici', Toplayici);
