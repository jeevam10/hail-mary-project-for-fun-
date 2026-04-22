function l2(a, b) {
  let s = 0;
  const n = Math.max(a?.length ?? 0, b?.length ?? 0);
  for (let i = 0; i < n; i++) {
    const ai = a?.[i] ?? 0;
    const bi = b?.[i] ?? 0;
    const d = ai - bi;
    s += d * d;
  }
  return Math.sqrt(s);
}

/**
 * Simple KNN classifier for small datasets.
 *
 * @typedef {{ label: string, x: number[] }} Sample
 */

export function createKnn({ k = 5 } = {}) {
  /** @type {Sample[]} */
  let samples = [];

  function setSamples(next) {
    samples = Array.isArray(next) ? next : [];
  }

  function addSample(sample) {
    if (!sample?.label || !Array.isArray(sample?.x)) return;
    samples.push(sample);
  }

  /**
   * @param {number[]} x
   * @returns {{ label: string|null, confidence: number, votes: Record<string, number> }}
   */
  function predict(x) {
    if (!samples.length) return { label: null, confidence: 0, votes: {} };

    const scored = samples
      .map((s) => ({ label: s.label, d: l2(x, s.x) }))
      .sort((a, b) => a.d - b.d);

    const kk = Math.min(k, scored.length);
    const votes = /** @type {Record<string, number>} */ ({});

    for (let i = 0; i < kk; i++) {
      const { label, d } = scored[i];
      // Distance-weighted voting (avoids ties, smoother confidence).
      const w = 1 / (d + 1e-6);
      votes[label] = (votes[label] ?? 0) + w;
    }

    let bestLabel = null;
    let bestScore = -Infinity;
    let sum = 0;
    for (const [label, score] of Object.entries(votes)) {
      sum += score;
      if (score > bestScore) {
        bestScore = score;
        bestLabel = label;
      }
    }

    const confidence = sum > 0 ? bestScore / sum : 0;
    return { label: bestLabel, confidence, votes };
  }

  return { setSamples, addSample, predict, getSamples: () => samples.slice() };
}

