import { detectGesture } from "./gestures.js";
import { MEMES } from "../memes.js";
import { handsToFeaturesWithOptions, FEATURE_VERSION } from "./features.js?v=4";
import { createKnn } from "./knn.js?v=4";

/**
 * @typedef {{ handedness: "Left"|"Right"|null, landmarks: any[] }} Hand
 */

function nowMs() {
  return performance.now();
}

/**
 * Stability/cooldown wrapper around `detectGesture`.
 *
 * @param {{
 *   stableFrames: number,
 *   cooldownMs: number,
 *   minConfidence?: number,
 * }} cfg
 */
export function createGestureEngine(cfg) {
  const stableFrames = Math.max(2, cfg.stableFrames ?? 7);
  const cooldownMs = Math.max(0, cfg.cooldownMs ?? 1200);
  const minConfidence = cfg.minConfidence ?? 0.78;

  const knn = createKnn({ k: cfg.knnK ?? 5 });
  /** @type {{label:string, x:number[]}[]} */
  let customSamples = cfg.customSamples ?? [];
  knn.setSamples(customSamples);
  const featureOptions = cfg.featureOptions ?? { rotateNormalize: false, mirrorLeft: true };

  /** @type {string|null} */
  let lastName = null;
  /** @type {string|null} */
  let stableName = null;
  let stableCount = 0;
  let lastTriggerAt = -Infinity;

  function setCustomSamples(nextSamples) {
    customSamples = Array.isArray(nextSamples) ? nextSamples : [];
    knn.setSamples(customSamples);
  }

  function reset() {
    lastName = null;
    stableName = null;
    stableCount = 0;
  }

  function detect(hands) {
    // If user recorded custom samples, prefer KNN over rule-based.
    if (customSamples.length >= 10) {
      const x = handsToFeaturesWithOptions(hands, featureOptions);
      if (x) {
        const pred = knn.predict(x);
        return {
          name: pred.label,
          confidence: pred.confidence,
          debug: {
            source: "knn",
            votes: pred.votes,
            sampleCount: customSamples.length,
            featureVersion: FEATURE_VERSION,
            featureOptions,
          },
        };
      }
    }

    const det = detectGesture(hands?.[0]);
    return { ...det, debug: { ...det.debug, source: "rules" } };
  }

  /**
   * @param {Hand[]} hands
   * @returns {{
   *   ui: { name: string|null, confidence: number|null },
   *   triggered: null | { gesture: string, memeId: string, confidence: number },
   *   debug: any,
   * }}
   */
  function update(hands) {
    const hand = hands?.[0] ?? null;
    if (!hand) {
      reset();
      return {
        ui: { name: null, confidence: null },
        triggered: null,
        debug: { reason: "no_hand" },
      };
    }

    const det = detect(hands);
    const name = det.name;
    const conf = det.confidence;

    // Stability gating: require same name for N frames, and basic confidence.
    if (!name || conf < minConfidence) {
      lastName = name;
      stableName = null;
      stableCount = 0;
      return {
        ui: { name: name, confidence: conf || 0 },
        triggered: null,
        debug: { ...det.debug, stableName, stableCount, minConfidence },
      };
    }

    if (name === lastName) stableCount += 1;
    else stableCount = 1;

    lastName = name;

    if (stableCount >= stableFrames) stableName = name;

    // Trigger only once per stable gesture + cooldown.
    const t = nowMs();
    let triggered = null;
    const canTrigger = stableName && t - lastTriggerAt >= cooldownMs;

    if (canTrigger && MEMES[stableName]) {
      lastTriggerAt = t;
      triggered = {
        gesture: stableName,
        memeId: stableName,
        confidence: conf,
      };
    }

    return {
      ui: { name: stableName ?? name, confidence: conf },
      triggered,
      debug: {
        ...det.debug,
        stableName,
        stableCount,
        stableFrames,
        cooldownMs,
        sinceTriggerMs: t - lastTriggerAt,
      },
    };
  }

  return { update, setCustomSamples };
}

