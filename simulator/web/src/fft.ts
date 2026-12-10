/** Radix-2 FFT magnitude spectrum (Hann window), returns dBFS per bin. */
export function spectrumDb(x: Float32Array, n = 2048): Float32Array {
  const N = Math.min(n, 1 << Math.floor(Math.log2(Math.max(2, x.length))));
  const re = new Float64Array(N), im = new Float64Array(N);
  const off = x.length - N;
  for (let i = 0; i < N; i++) re[i] = (x[off + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
  for (let len = 2; len <= N; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar; im[i + k + len / 2] = im[i + k] - ai; re[i + k] += ar; im[i + k] += ai;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  const out = new Float32Array(N / 2);
  for (let i = 0; i < N / 2; i++) out[i] = 20 * Math.log10((Math.hypot(re[i], im[i]) * 4) / N + 1e-9);
  return out;
}
export const toDb = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
