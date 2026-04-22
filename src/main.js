import { initHandsLoop } from "./hands.js?v=4";
import { MEMES, listGestures } from "./memes.js?v=4";
import { createGestureEngine } from "./gestures/classifier.js?v=4";
import {
  handsToFeaturesWithOptions,
  FEATURE_VERSION,
} from "./gestures/features.js?v=4";

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const elWebcam = /** @type {HTMLVideoElement} */ ($("webcam"));
const elOverlay = /** @type {HTMLCanvasElement} */ ($("overlay"));
const elRockyGif = /** @type {HTMLImageElement} */ ($("rockyGif"));
const elSubtitle = $("subtitle");
const elStatus = $("status");
const elHealth = $("health");
const elStartupError = $("startupError");
const elGesture = $("gesture");
const elConfidence = $("confidence");
const elToggleDebug = $("toggleDebug");
const elToggleKiosk = $("toggleKiosk");
const elToggleRecord = $("toggleRecord");
const elDebugPanel = $("debugPanel");
const elDebugText = $("debugText");
const elGestureList = /** @type {HTMLUListElement} */ ($("gestureList"));
const elTrainLabel = /** @type {HTMLInputElement} */ ($("trainLabel"));
const elAddLabel = $("addLabel");
const elRecordSample = $("recordSample");
const elTrainStatus = $("trainStatus");
const elLabels = $("labels");
const elClearDataset = $("clearDataset");
const elExportDataset = $("exportDataset");
const elImportDataset = $("importDataset");
const elOptRotate = /** @type {HTMLInputElement} */ ($("optRotate"));
const elOptMirror = /** @type {HTMLInputElement} */ ($("optMirror"));
const elRecBadge = $("recBadge");

let debugEnabled = false;
let subtitleTimer = null;
let lastHands = [];
let isRecording = false;
let screenRecorder = null;
let screenChunks = [];

const STORAGE_KEY = "rocky_custom_gestures_v1";
const OPTS_KEY = "rocky_feature_opts_v1";
/** @type {{ label: string, x: number[] }[]} */
let dataset = [];
/** @type {string|null} */
let activeLabel = null;

setStatus("Booting…");
setHealth("—");

const EXPECTED_FEATURE_LEN = 21 * 3 * 2; // two hands, (x,y,z)
let featureOpts = { rotateNormalize: false, mirrorLeft: true };

function loadFeatureOpts() {
  try {
    const raw = localStorage.getItem(OPTS_KEY);
    if (!raw) return { rotateNormalize: false, mirrorLeft: true };
    const o = JSON.parse(raw);
    return {
      rotateNormalize: !!o?.rotateNormalize,
      mirrorLeft: o?.mirrorLeft !== false,
    };
  } catch {
    return { rotateNormalize: false, mirrorLeft: true };
  }
}

function saveFeatureOpts(next) {
  featureOpts = next;
  try {
    localStorage.setItem(OPTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

function setStatus(text) {
  elStatus.textContent = text;
}

function setHealth(text) {
  elHealth.textContent = text;
}

function showStartupError(err) {
  const msg =
    typeof err === "string"
      ? err
      : err?.stack || err?.message || JSON.stringify(err, null, 2);
  elStartupError.textContent = `Startup error:\n${msg}`;
  elStartupError.classList.remove("hidden");
  setStatus("Startup error");
}

function setSubtitle(text) {
  if (subtitleTimer) window.clearTimeout(subtitleTimer);
  elSubtitle.textContent = text ?? "";
  if (text) {
    elSubtitle.classList.add("subtitle--show");
    subtitleTimer = window.setTimeout(() => {
      elSubtitle.classList.remove("subtitle--show");
    }, 2200);
  } else {
    elSubtitle.classList.remove("subtitle--show");
  }
}

function setDebugText(obj) {
  if (!debugEnabled) return;
  elDebugText.textContent = JSON.stringify(obj, null, 2);
}

function setGestureUI({ name, confidence }) {
  elGesture.textContent = name ?? "—";
  elConfidence.textContent =
    confidence == null ? "—" : `${Math.round(confidence * 100)}%`;
}

function setRockyPlaceholder() {
  if (elRockyGif.src) return;
  setSubtitle("Add GIFs in web/assets/rocky/");
}

function loadDataset() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && typeof s.label === "string" && Array.isArray(s.x))
      .map((s) => {
        // Back-compat: earlier versions stored 1-hand (63) vectors.
        const x = Array.isArray(s.x) ? s.x.slice(0, EXPECTED_FEATURE_LEN) : [];
        if (x.length < EXPECTED_FEATURE_LEN) {
          x.push(...new Array(EXPECTED_FEATURE_LEN - x.length).fill(0));
        }
        return { label: s.label, x, v: s.v ?? 1 };
      });
  } catch {
    return [];
  }
}

function saveDataset(next) {
  dataset = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dataset));
  } catch {
    // ignore storage errors
  }
}

function countsByLabel(samples) {
  const m = new Map();
  for (const s of samples) m.set(s.label, (m.get(s.label) ?? 0) + 1);
  return Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
}

function renderLabels() {
  elLabels.textContent = "";
  const counts = countsByLabel(dataset);
  if (!counts.length) {
    elTrainStatus.textContent = "No custom gestures yet. Add a label and record samples.";
    elRecordSample.textContent = isRecording ? "Stop" : "Record";
    return;
  }
  elTrainStatus.textContent = `Custom samples: ${dataset.length} (click a label to select).${isRecording ? " Recording…" : ""}`;
  elRecordSample.textContent = isRecording ? "Stop" : "Record";

  for (const [label, count] of counts) {
    const chip = document.createElement("div");
    chip.className = "chip";
    chip.dataset.label = label;

    const name = document.createElement("span");
    name.className = "chip__name";
    name.textContent = label + (label === activeLabel ? " (active)" : "");

    const c = document.createElement("span");
    c.className = "chip__count";
    c.textContent = `${count} samples`;

    const del = document.createElement("button");
    del.className = "chip__btn";
    del.type = "button";
    del.textContent = "Delete";
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      saveDataset(dataset.filter((s) => s.label !== label));
      if (activeLabel === label) activeLabel = null;
      renderLabels();
    });

    chip.addEventListener("click", () => {
      activeLabel = label;
      renderLabels();
    });

    chip.appendChild(name);
    chip.appendChild(c);
    chip.appendChild(del);
    elLabels.appendChild(chip);
  }
}

function playMeme(memeId) {
  const meme = MEMES[memeId];
  if (!meme) return;

  setSubtitle(meme.subtitleText);

  // GIF "playback": set src; to restart the animation, reassign the src with a cache-buster.
  const nextSrc = `${meme.clipFile}?t=${Date.now()}`;
  elRockyGif.src = nextSrc;
}

function wireDebugToggle() {
  elToggleDebug.addEventListener("click", () => {
    debugEnabled = !debugEnabled;
    elToggleDebug.textContent = `Debug: ${debugEnabled ? "on" : "off"}`;
    elDebugPanel.classList.toggle("hidden", !debugEnabled);
  });
}

function wireKioskToggle() {
  const setBtn = () => {
    const on = document.body.classList.contains("kiosk");
    elToggleKiosk.textContent = on ? "Exit fullscreen" : "Fullscreen";
  };

  const setKiosk = (on) => {
    document.body.classList.toggle("kiosk", on);
    setBtn();
  };

  document.addEventListener("fullscreenchange", () => {
    setKiosk(!!document.fullscreenElement);
  });

  elToggleKiosk.addEventListener("click", async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setKiosk(true);
      } else {
        await document.exitFullscreen();
        setKiosk(false);
      }
    } catch {
      // If fullscreen fails, still hide UI.
      setKiosk(!document.body.classList.contains("kiosk"));
    }
  });

  setBtn();
}

function wireTrainer(engine) {
  featureOpts = loadFeatureOpts();
  elOptRotate.checked = !!featureOpts.rotateNormalize;
  elOptMirror.checked = featureOpts.mirrorLeft !== false;

  dataset = loadDataset().filter((s) => (s.v ?? 1) === FEATURE_VERSION);
  renderLabels();
  engine.setCustomSamples(dataset);

  const optsChanged = () => {
    const next = {
      rotateNormalize: !!elOptRotate.checked,
      mirrorLeft: elOptMirror.checked !== false,
    };
    saveFeatureOpts(next);
    setSubtitle("Feature options changed. Clear + re-record for best results.");
  };
  elOptRotate.addEventListener("change", optsChanged);
  elOptMirror.addEventListener("change", optsChanged);

  elAddLabel.addEventListener("click", () => {
    const label = (elTrainLabel.value || "").trim();
    if (!label) return;
    activeLabel = label;
    elTrainLabel.value = "";
    renderLabels();
  });

  elRecordSample.addEventListener("click", () => {
    if (!activeLabel) {
      setSubtitle("Pick a label first (Debug panel).");
      return;
    }

    // Toggle recording (continuous until user stops).
    isRecording = !isRecording;
    renderLabels();
    setSubtitle(
      isRecording
        ? `Recording "${activeLabel}"… click Stop when done`
        : `Stopped recording "${activeLabel}".`
    );
  });

  elClearDataset.addEventListener("click", () => {
    saveDataset([]);
    activeLabel = null;
    engine.setCustomSamples([]);
    isRecording = false;
    renderLabels();
    setSubtitle("Cleared custom dataset.");
  });

  elExportDataset.addEventListener("click", () => {
    const payload = JSON.stringify(dataset);
    navigator.clipboard
      ?.writeText(payload)
      .then(() => setSubtitle("Copied dataset JSON to clipboard."))
      .catch(() => {
        // Fallback for clipboard-blocked environments.
        window.prompt("Copy this JSON:", payload);
      });
  });

  elImportDataset.addEventListener("click", () => {
    const raw = window.prompt("Paste dataset JSON:");
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("Not an array");
      const cleaned = parsed.filter(
        (s) => s && typeof s.label === "string" && Array.isArray(s.x)
      );
      saveDataset(cleaned);
      engine.setCustomSamples(cleaned);
      activeLabel = null;
      renderLabels();
      setSubtitle(`Imported ${cleaned.length} samples.`);
    } catch {
      setSubtitle("Import failed (invalid JSON).");
    }
  });
}

function pickMimeType() {
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  for (const t of candidates) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function setRecUI(on) {
  elRecBadge.classList.toggle("recBadge--on", on);
  elToggleRecord.textContent = on ? "Stop recording" : "Record";
}

function wireScreenRecord() {
  setRecUI(false);

  elToggleRecord.addEventListener("click", async () => {
    // Stop
    if (screenRecorder && screenRecorder.state !== "inactive") {
      screenRecorder.stop();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setSubtitle("Screen recording not supported in this browser.");
      return;
    }

    try {
      // Record the tab/window. Recommend “Chrome Tab” + “Share tab audio” for best results.
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: 30 },
        audio: true,
      });

      screenChunks = [];
      const mimeType = pickMimeType();
      screenRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

      screenRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) screenChunks.push(e.data);
      };

      screenRecorder.onstop = () => {
        setRecUI(false);
        // Stop tracks so the “sharing” indicator ends.
        for (const t of stream.getTracks()) t.stop();
        const blob = new Blob(screenChunks, {
          type: screenRecorder?.mimeType || "video/webm",
        });
        downloadBlob(blob, `rocky-gesture-${Date.now()}.webm`);
        screenChunks = [];
      };

      // If user stops sharing from browser UI, finalize.
      stream.getVideoTracks()?.[0]?.addEventListener("ended", () => {
        try {
          if (screenRecorder && screenRecorder.state !== "inactive") screenRecorder.stop();
        } catch {}
      });

      screenRecorder.start(250);
      setRecUI(true);
      setSubtitle("Recording… (click Stop recording when done)");
    } catch (err) {
      showStartupError(err);
    }
  });
}

async function main() {
  window.addEventListener("error", (e) => showStartupError(e?.error || e?.message || e));
  window.addEventListener("unhandledrejection", (e) =>
    showStartupError(e?.reason || "Unhandled promise rejection")
  );

  try {
    wireDebugToggle();
    wireKioskToggle();
    wireScreenRecord();
    listGestures(elGestureList);
    setRockyPlaceholder();

    // Gesture engine includes stability + cooldown.
    const engine = createGestureEngine({
      cooldownMs: 1400,
      stableFrames: 4,
      // KNN works best with a few samples per label.
      minConfidence: 0.35,
      knnK: 5,
      customSamples: [],
      featureOptions: featureOpts,
    });

    wireTrainer(engine);

    // Preload meme GIFs (best-effort).
    for (const meme of Object.values(MEMES)) {
      const link = document.createElement("link");
      link.rel = "preload";
      link.as = "image";
      link.href = meme.clipFile;
      document.head.appendChild(link);
    }

    setStatus("Requesting camera permission…");

    await initHandsLoop({
      videoEl: elWebcam,
      overlayEl: elOverlay,
      // Performance: lower res + lighter model + skip frames.
      targetWidth: 640,
      targetHeight: 360,
      frameSkip: 2,
      modelComplexity: 0,
      maxNumHands: 2,
      onFrame: ({ hands, debug }) => {
        lastHands = hands;

        // If recording, collect samples each frame we have a hand.
        if (isRecording) {
          if (hands?.length && activeLabel) {
            const x = handsToFeaturesWithOptions(hands, featureOpts);
            if (x) {
              const next = dataset.concat([
                { label: activeLabel, x, v: FEATURE_VERSION },
              ]);
              saveDataset(next);
              engine.setCustomSamples(next);
              // Avoid re-rendering chips every frame; update once in a while.
              if (next.length % 15 === 0) renderLabels();
            }
          }
        }

        const result = engine.update(hands);
        setHealth(
          `Hands:${hands?.length ?? 0}  Dataset:${dataset.length}  Mode:${result.debug?.source ?? "—"}`
        );
        setDebugText({ hands: debug, gesture: result.debug });
        setGestureUI(result.ui);

        if (result.triggered) {
          playMeme(result.triggered.memeId);
        }
      },
      onReady: () => setStatus("Live"),
      onError: (err) => {
        console.error(err);
        showStartupError(err);
        setSubtitle("Camera / model error. Check permissions + reload.");
      },
    });
  } catch (err) {
    console.error(err);
    showStartupError(err);
  }
}

main();

