// Decoder for packed history files (format DLH1, written by scripts/pack_history.py).
// Works in browsers and Node 18+: uses DecompressionStream("gzip").
(function () {
  const MAGIC = [0x44, 0x4c, 0x48, 0x31]; // "DLH1"
  const SCALE = 10000; // prices are stored in ten-thousandths
  const unzz = (u) => (u % 2 === 0 ? u / 2 : -(u + 1) / 2); // exact for values below 2^53

  function readVarint(buf, st) {
    let shift = 1, val = 0, b;
    do {
      b = buf[st.pos++];
      val += (b & 0x7f) * shift;
      shift *= 128;
    } while (b & 0x80);
    return val;
  }

  async function gunzip(bytes) {
    const ds = new DecompressionStream("gzip");
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // ArrayBuffer or Uint8Array of a .bin file -> [{d, o, h, l, c, v}] with d = exact unix seconds of the bar
  async function decodeHistory(input) {
    const all = input instanceof Uint8Array ? input : new Uint8Array(input);
    for (let i = 0; i < 4; i++) if (all[i] !== MAGIC[i]) throw new Error("not a DLH1 history file");
    const payload = await gunzip(all.subarray(4));
    const st = { pos: 0 };
    const n = readVarint(payload, st);
    const out = new Array(n);
    let day = 0, tod = 0, c = 0;
    for (let i = 0; i < n; i++) {
      day += unzz(readVarint(payload, st));
      tod += unzz(readVarint(payload, st));
      c += unzz(readVarint(payload, st));
      const op = c + unzz(readVarint(payload, st));
      const hp = c + unzz(readVarint(payload, st));
      const lp = c + unzz(readVarint(payload, st));
      const v = readVarint(payload, st);
      out[i] = { d: day * 86400 + tod, o: op / SCALE, h: hp / SCALE, l: lp / SCALE, c: c / SCALE, v };
    }
    return out;
  }

  const api = { decodeHistory };
  if (typeof window !== "undefined") window.DLHistory = api;
  if (typeof module !== "undefined") module.exports = api;
})();
