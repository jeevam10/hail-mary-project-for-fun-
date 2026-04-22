// MediaPipe Hands integration (browser).
// Note: MediaPipe packages are UMD bundles (globals), not ESM exports.
// We load them via <script> tags in `index.html` and reference globals here.

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function resizeCanvasToVideo(canvas, video) {
  const w = video.videoWidth || 1280;
  const h = video.videoHeight || 720;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
}

function normalizeHandedness(handednessStr) {
  // MediaPipe returns "Left"/"Right" from the model's perspective.
  if (!handednessStr) return null;
  const s = String(handednessStr).toLowerCase();
  if (s.includes("left")) return "Left";
  if (s.includes("right")) return "Right";
  return null;
}

/**
 * @typedef {{x:number,y:number,z:number}} Landmark
 * @typedef {{
 *   handedness: "Left"|"Right"|null,
 *   landmarks: Landmark[],
 *   worldLandmarks?: Landmark[]
 * }} Hand
 */

/**
 * @param {{
 *   videoEl: HTMLVideoElement,
 *   overlayEl: HTMLCanvasElement,
 *   onFrame: (arg: { hands: Hand[], debug: any }) => void,
 *   onReady?: () => void,
 *   onError?: (err: any) => void,
 * }} opts
 */
export async function initHandsLoop(opts) {
  const {
    videoEl,
    overlayEl,
    onFrame,
    onReady,
    onError,
    // Performance knobs (defaults tuned for smoother laptops)
    targetWidth = 640,
    targetHeight = 360,
    frameSkip = 2,
    modelComplexity = 0,
    maxNumHands = 2,
    draw = true,
  } = opts;
  const ctx = overlayEl.getContext("2d", { alpha: true });
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const HandsCtor = window.Hands;
  const HAND_CONNECTIONS = window.HAND_CONNECTIONS;
  const CameraCtor = window.Camera;
  const drawConnectors = window.drawConnectors;
  const drawLandmarks = window.drawLandmarks;

  if (!HandsCtor || !HAND_CONNECTIONS || !CameraCtor || !drawConnectors || !drawLandmarks) {
    throw new Error(
      "MediaPipe globals missing. Ensure UMD scripts are loaded (hands.js, camera_utils.js, drawing_utils.js)."
    );
  }

  const hands = new HandsCtor({
    locateFile: (file) => `../node_modules/@mediapipe/hands/${file}`,
  });

  hands.setOptions({
    maxNumHands,
    modelComplexity,
    minDetectionConfidence: 0.6,
    minTrackingConfidence: 0.6,
    selfieMode: true,
  });

  hands.onResults((results) => {
    // Resize overlay to match raw video dimensions.
    resizeCanvasToVideo(overlayEl, videoEl);

    if (draw) {
      ctx.save();
      ctx.clearRect(0, 0, overlayEl.width, overlayEl.height);
    }

    const handsOut = [];

    if (results.multiHandLandmarks?.length) {
      for (let i = 0; i < results.multiHandLandmarks.length; i++) {
        const lm = results.multiHandLandmarks[i];
        const handedness = results.multiHandedness?.[i]?.label ?? null;
        const handednessNorm = normalizeHandedness(handedness);
        if (draw) {
          drawConnectors(ctx, lm, HAND_CONNECTIONS, {
            color: "rgba(139,233,253,0.85)",
            lineWidth: 1.5,
          });
          drawLandmarks(ctx, lm, {
            color: "rgba(80,250,123,0.9)",
            lineWidth: 1,
            radius: (d) =>
              clamp(d.from?.z ? 3.2 - d.from.z * 18 : 3.0, 1.4, 3.6),
          });
        }

        handsOut.push({
          handedness: handednessNorm,
          landmarks: lm.map((p) => ({ x: p.x, y: p.y, z: p.z })),
          worldLandmarks: results.multiHandWorldLandmarks?.[i]?.map((p) => ({
            x: p.x,
            y: p.y,
            z: p.z,
          })),
        });
      }
    }

    if (draw) ctx.restore();

    const debug = {
      hasHand: handsOut.length > 0,
      raw: {
        scores: (results.multiHandedness ?? []).map((h) => h?.score ?? null),
      },
    };

    onFrame({ hands: handsOut, debug });
  });

  try {
    // Start camera using MediaPipe Camera helper.
    let frame = 0;
    const camera = new CameraCtor(videoEl, {
      onFrame: async () => {
        frame += 1;
        if (frameSkip > 1 && frame % frameSkip !== 0) return;
        await hands.send({ image: videoEl });
      },
      width: targetWidth,
      height: targetHeight,
    });

    await camera.start();
    if (onReady) onReady();
  } catch (err) {
    if (onError) onError(err);
    else throw err;
  }
}

