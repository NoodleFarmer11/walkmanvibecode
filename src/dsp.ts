import { PeqBand } from "./types";

const FS = 96000;

export function rbjMagnitudeDb(band: PeqBand, freqHz: number): number {
  if (
    !band.enabled ||
    (Math.abs(band.gain_db) < 1e-6 &&
      (band.filter_type === "PK" || band.filter_type === "LSQ" || band.filter_type === "HSQ"))
  ) {
    return 0;
  }
  const f = Math.min(Math.max(band.freq_hz, 1), FS * 0.499);
  const q = Math.max(band.q, 0.05);
  const A = Math.pow(10, band.gain_db / 40);
  const w0 = (2 * Math.PI * f) / FS;
  const s = Math.sin(w0);
  const c = Math.cos(w0);
  const alpha = s / (2 * q);

  let b0 = 1,
    b1 = 0,
    b2 = 0,
    a0 = 1,
    a1 = 0,
    a2 = 0;

  if (band.filter_type === "PK") {
    b0 = 1 + alpha * A;
    b1 = -2 * c;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * c;
    a2 = 1 - alpha / A;
  } else if (band.filter_type === "LSQ") {
    const k = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * c + k);
    b1 = 2 * A * (A - 1 - (A + 1) * c);
    b2 = A * (A + 1 - (A - 1) * c - k);
    a0 = A + 1 + (A - 1) * c + k;
    a1 = -2 * (A - 1 + (A + 1) * c);
    a2 = A + 1 + (A - 1) * c - k;
  } else if (band.filter_type === "HSQ") {
    const k = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * c + k);
    b1 = -2 * A * (A - 1 + (A + 1) * c);
    b2 = A * (A + 1 + (A - 1) * c - k);
    a0 = A + 1 - (A - 1) * c + k;
    a1 = 2 * (A - 1 - (A + 1) * c);
    a2 = A + 1 - (A - 1) * c - k;
  } else if (band.filter_type === "LP") {
    b0 = (1 - c) / 2;
    b1 = 1 - c;
    b2 = (1 - c) / 2;
    a0 = 1 + alpha;
    a1 = -2 * c;
    a2 = 1 - alpha;
  } else if (band.filter_type === "HP") {
    b0 = (1 + c) / 2;
    b1 = -(1 + c);
    b2 = (1 + c) / 2;
    a0 = 1 + alpha;
    a1 = -2 * c;
    a2 = 1 - alpha;
  }

  const nb0 = b0 / a0,
    nb1 = b1 / a0,
    nb2 = b2 / a0,
    na1 = a1 / a0,
    na2 = a2 / a0;

  const w = (2 * Math.PI * freqHz) / FS;
  const c1 = Math.cos(w),
    s1 = Math.sin(w),
    c2 = Math.cos(2 * w),
    s2 = Math.sin(2 * w);
  const numRe = nb0 + nb1 * c1 + nb2 * c2;
  const numIm = -(nb1 * s1 + nb2 * s2);
  const denRe = 1 + na1 * c1 + na2 * c2;
  const denIm = -(na1 * s1 + na2 * s2);
  const ratio = (numRe * numRe + numIm * numIm) / Math.max(denRe * denRe + denIm * denIm, 1e-24);
  return 10 * Math.log10(Math.max(ratio, 1e-24));
}

export function totalMagnitudeDb(bands: PeqBand[], preampDb: number, freqHz: number): number {
  let sum = preampDb;
  for (let i = 0; i < bands.length; i++) {
    sum += rbjMagnitudeDb(bands[i], freqHz);
  }
  return sum;
}

export function peakPositiveDb(bands: PeqBand[]): number {
  const minLog = Math.log(20);
  const maxLog = Math.log(20000);
  let peak = 0;
  for (let i = 0; i < 384; i++) {
    const f = Math.exp(minLog + (i / 383) * (maxLog - minLog));
    const v = totalMagnitudeDb(bands, 0, f);
    if (v > peak) peak = v;
  }
  return peak;
}

export function makeDefaultFlatBands(count = 10): PeqBand[] {
  const freqs =
    count <= 8
      ? [31, 62, 125, 250, 500, 1000, 2000, 4000]
      : [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  return freqs.map((freq_hz, index) => ({
    index,
    enabled: true,
    filter_type: "PK",
    freq_hz,
    gain_db: 0,
    q: 0.71,
  }));
}
