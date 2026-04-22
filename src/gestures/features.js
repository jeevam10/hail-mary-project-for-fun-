/**
 * Convert MediaPipe hand landmarks into a normalized feature vector suitable for simple ML.
 *
 * Strategy:
 * - Translate so wrist is origin
 * - Rotate so wrist→middle_mcp points “up”
 * - Scale by wrist→middle_mcp distance
 * - Mirror Left hand into Right-hand orientation (reduces variance)
 * - Use (x,y,z) for all 21 landmarks => 63D vector
 *
 * @typedef {{x:number,y:number,z:number}} Landmark
 */

const IDX = {
  wrist: 0,
  middle_mcp: 9,
};

function dist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

export const FEATURE_VERSION = 2;

function rotate2d(x, y, cos, sin) {
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

/**
 * @param {Landmark[]} landmarks
 * @param {"Left"|"Right"|null} handedness
 * @returns {number[] | null}
 */
export function landmarksToFeatures(
  landmarks,
  handedness = null,
  opts = { rotateNormalize: false, mirrorLeft: true }
) {
  if (!landmarks || landmarks.length < 21) return null;

  const wrist = landmarks[IDX.wrist];
  const middleMcp = landmarks[IDX.middle_mcp];
  const scale = dist(wrist, middleMcp) || 1;

  let cos = 1;
  let sin = 0;
  if (opts?.rotateNormalize) {
    // Compute rotation: align wrist->middle_mcp to negative Y (up on screen).
    const vx = (middleMcp.x - wrist.x) / scale;
    const vy = (middleMcp.y - wrist.y) / scale;
    // angle between v and (0,-1) => rotate by -atan2(vx, -vy)
    const ang = -Math.atan2(vx, -vy);
    cos = Math.cos(ang);
    sin = Math.sin(ang);
  }

  const out = [];
  for (const p of landmarks) {
    let x = (p.x - wrist.x) / scale;
    let y = (p.y - wrist.y) / scale;
    if (opts?.rotateNormalize) {
      const r = rotate2d(x, y, cos, sin);
      x = r.x;
      y = r.y;
    }

    // Mirror Left into Right-hand orientation (keeps gesture space consistent)
    if (opts?.mirrorLeft && handedness === "Left") x = -x;

    out.push(x);
    out.push(y);
    out.push(((p.z ?? 0) - (wrist.z ?? 0)) / scale);
  }

  return out;
}

/**
 * Build a fixed-size feature vector for up to 2 hands.
 * Order: Left hand then Right hand (if available). Missing hands are zero-padded.
 *
 * @param {{ handedness: "Left"|"Right"|null, landmarks: Landmark[] }[]} hands
 * @returns {number[] | null}
 */
export function handsToFeatures(hands) {
  return handsToFeaturesWithOptions(hands, { rotateNormalize: false, mirrorLeft: true });
}

export function handsToFeaturesWithOptions(
  hands,
  opts = { rotateNormalize: false, mirrorLeft: true }
) {
  if (!hands || !hands.length) return null;

  const left = hands.find((h) => h?.handedness === "Left") ?? null;
  const right = hands.find((h) => h?.handedness === "Right") ?? null;
  const any = hands[0] ?? null;

  const aHand = left ?? any;
  const bHand = right && right !== left ? right : null;

  const a = landmarksToFeatures(aHand?.landmarks, aHand?.handedness ?? null, opts);
  const b = bHand ? landmarksToFeatures(bHand.landmarks, bHand.handedness ?? null, opts) : null;

  if (!a) return null;
  const zeros = new Array(a.length).fill(0);
  return a.concat(b ?? zeros);
}

