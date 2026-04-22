/**
 * Gesture heuristics for a small fixed set.
 * Landmarks are MediaPipe normalized coords: x/y in [0..1], y increases downward.
 */

/**
 * @typedef {{x:number,y:number,z:number}} Landmark
 * @typedef {{handedness: "Left"|"Right"|null, landmarks: Landmark[]}} Hand
 */

const IDX = {
  wrist: 0,
  thumb_cmc: 1,
  thumb_mcp: 2,
  thumb_ip: 3,
  thumb_tip: 4,
  index_mcp: 5,
  index_pip: 6,
  index_dip: 7,
  index_tip: 8,
  middle_mcp: 9,
  middle_pip: 10,
  middle_dip: 11,
  middle_tip: 12,
  ring_mcp: 13,
  ring_pip: 14,
  ring_dip: 15,
  ring_tip: 16,
  pinky_mcp: 17,
  pinky_pip: 18,
  pinky_dip: 19,
  pinky_tip: 20,
};

function dist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function fingerExtended(landmarks, mcp, pip, tip) {
  // A simple vertical test works well for frontal webcam usage:
  // if tip is above pip, finger is likely extended.
  return landmarks[tip].y < landmarks[pip].y;
}

function thumbExtended(landmarks) {
  // Thumb varies by rotation; use a mix of vertical + separation from palm.
  const wrist = landmarks[IDX.wrist];
  const tip = landmarks[IDX.thumb_tip];
  const mcp = landmarks[IDX.thumb_mcp];
  const ip = landmarks[IDX.thumb_ip];

  const upward = tip.y < ip.y && ip.y < mcp.y;
  const farFromPalm = dist(tip, wrist) > dist(mcp, wrist) * 1.05;
  return upward || farFromPalm;
}

function indexPointingDirection(landmarks) {
  // Direction in screen space.
  const wrist = landmarks[IDX.wrist];
  const tip = landmarks[IDX.index_tip];
  const dx = tip.x - wrist.x;
  if (Math.abs(dx) < 0.03) return null;
  return dx > 0 ? "right" : "left";
}

/**
 * @param {Hand} hand
 * @returns {{name: string|null, confidence: number, debug: any}}
 */
export function detectGesture(hand) {
  const lm = hand?.landmarks;
  if (!lm || lm.length < 21) {
    return { name: null, confidence: 0, debug: { reason: "no_landmarks" } };
  }

  const idxExt = fingerExtended(lm, IDX.index_mcp, IDX.index_pip, IDX.index_tip);
  const midExt = fingerExtended(lm, IDX.middle_mcp, IDX.middle_pip, IDX.middle_tip);
  const ringExt = fingerExtended(lm, IDX.ring_mcp, IDX.ring_pip, IDX.ring_tip);
  const pinkExt = fingerExtended(lm, IDX.pinky_mcp, IDX.pinky_pip, IDX.pinky_tip);
  const thExt = thumbExtended(lm);

  const curledCount = [idxExt, midExt, ringExt, pinkExt].filter((v) => !v).length;
  const extCount = [idxExt, midExt, ringExt, pinkExt].filter(Boolean).length;

  const dir = indexPointingDirection(lm);

  /** @type {{name: string|null, confidence: number}} */
  let best = { name: null, confidence: 0 };

  // open_palm: all fingers extended (thumb is optional but helps confidence)
  {
    const ok = idxExt && midExt && ringExt && pinkExt;
    if (ok) {
      const conf = 0.78 + (thExt ? 0.18 : 0.05);
      best = { name: "open_palm", confidence: Math.min(0.98, conf) };
    }
  }

  // fist: all fingers curled; thumb usually curled too
  {
    const ok = curledCount === 4 && !thExt;
    const okLoose = curledCount === 4;
    const conf = ok ? 0.92 : okLoose ? 0.78 : 0;
    if (conf > best.confidence) best = { name: "fist", confidence: conf };
  }

  // thumbs_up: thumb extended; other fingers curled
  {
    const ok = thExt && curledCount >= 3;
    const conf = ok ? 0.84 + (curledCount === 4 ? 0.1 : 0) : 0;
    if (conf > best.confidence) best = { name: "thumbs_up", confidence: Math.min(0.96, conf) };
  }

  // peace: index + middle extended; ring + pinky curled
  {
    const ok = idxExt && midExt && !ringExt && !pinkExt;
    const conf = ok ? 0.9 : 0;
    if (conf > best.confidence) best = { name: "peace", confidence: conf };
  }

  // pointing: index extended; middle/ring/pinky curled; thumb any
  {
    const ok = idxExt && !midExt && !ringExt && !pinkExt;
    if (ok && dir) {
      const name = dir === "right" ? "point_right" : "point_left";
      const conf = 0.86;
      if (conf > best.confidence) best = { name, confidence: conf };
    }
  }

  return {
    name: best.name,
    confidence: best.confidence,
    debug: {
      fingers: {
        thumb: thExt,
        index: idxExt,
        middle: midExt,
        ring: ringExt,
        pinky: pinkExt,
      },
      counts: { extCount, curledCount },
      direction: dir,
      handedness: hand?.handedness ?? null,
    },
  };
}

