const DISCLAIMER = "Trò vui giải trí dành cho shop online";

const VIDEO_TYPES = ["video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
// Containers with an explicit audio codec first; the bare types still carry the browser's default.
const AUDIO_VIDEO_TYPES = [
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4;codecs=avc1,opus",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/mp4",
  "video/webm",
];

function pickMimeType(withAudio = false) {
  if (typeof MediaRecorder === "undefined") return "";
  const types = withAudio ? AUDIO_VIDEO_TYPES : VIDEO_TYPES;
  return types.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

// The result text, shared with the on-screen result.
export const RESULT_LINES = ["Vía dữ đã đi", "Tài lộc đầy nhà"];
export const RESULT_SMALL = "Buôn may bán đắt, tiền vào như nước";
// Up to this many characters the shop name stays on one line, sized to fit; longer names wrap.
export const NAME_ONE_LINE_MAX = 24;

// The saved picture is styled by the same custom properties as the page (see styles.css), so it
// follows the active theme.
function readSkin() {
  const style = getComputedStyle(document.documentElement);
  const read = (name) => style.getPropertyValue(name).trim();
  return {
    id: document.documentElement.dataset.theme || "",
    display: read("--font-display"),
    body: read("--font-body"),
    displayWeight: read("--display-weight") || "700",
    lineWeight: read("--line-weight") || "700",
    scrim: read("--scrim-rgb"),
    text: read("--text"),
    muted: read("--muted"),
    accent: read("--accent"),
        outline: read("--res-outline"),
    glow: read("--res-glow"),
    glowSoft: read("--res-glow-soft"),
    stops: [read("--res-g0"), read("--res-g1"), read("--res-g2")],
    line: read("--res-line"),
    small: read("--res-small"),
    lineUpper: read("--res-line-case") === "uppercase",
    bg: read("--bg"),
  };
}

// One thin outline under the fill and a soft glow around it: no offset, so letters never double.
function drawOutlined(c, skin, text, x, y, { fill, size, em = 0.05, blur }) {
  c.lineJoin = "round";
  c.miterLimit = 2;
  c.strokeStyle = skin.outline;
  c.lineWidth = size * em;
  c.shadowColor = skin.glowSoft;
  c.shadowBlur = blur ?? size * 0.24;
  c.shadowOffsetX = 0;
  c.shadowOffsetY = 0;
  c.strokeText(text, x, y);
  c.shadowColor = "transparent";
  c.shadowBlur = 0;
  c.fillStyle = fill;
  c.fillText(text, x, y);
}

function wrapLines(ctx, text, maxWidth) {
  const lines = [];
  let current = "";
  text.split(" ").forEach((word) => {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) current = next;
    else {
      if (current) lines.push(current);
      current = word;
    }
  });
  if (current) lines.push(current);
  return lines;
}

function drawWrapped(ctx, text, x, y, maxWidth, lineHeight, draw = (line, lx, ly) => ctx.fillText(line, lx, ly)) {
  const lines = wrapLines(ctx, text, maxWidth);
  lines.forEach((line, index) => draw(line, x, y + index * lineHeight));
  return lines.length;
}

// Size and lines for the shop name: one line sized to the width up to NAME_ONE_LINE_MAX
// characters, otherwise the largest size that wraps into two lines. Leaves ctx.font set.
export function fitName(ctx, text, { family, weight, maxWidth, maxSize = 124, minSize = 36 }) {
  const font = (size) => `${weight} ${size}px ${family}`;
  if (Array.from(text).length <= NAME_ONE_LINE_MAX) {
    ctx.font = font(100);
    const size = Math.max(minSize, Math.min(maxSize, Math.floor((100 * maxWidth) / ctx.measureText(text).width)));
    ctx.font = font(size);
    return { size, lines: [text] };
  }
  let size = Math.min(maxSize, 88);
  for (; size > minSize; size -= 4) {
    ctx.font = font(size);
    const lines = wrapLines(ctx, text, maxWidth);
    if (lines.length <= 2) return { size, lines };
  }
  ctx.font = font(minSize);
  return { size: minSize, lines: wrapLines(ctx, text, maxWidth).slice(0, 3) };
}

// getAudioStream: returns the live MediaStream of the app's sound mix, or null.
export function createCapture({ sceneCanvas, recorderCanvas, getAudioStream = () => null }) {
  const ctx = recorderCanvas.getContext("2d");
  let recorder = null;
  let chunks = [];
  let blob = null;
  let recording = false;
  let mimeType = "";
  let withAudio = false;
  let overlay = { phase: "start", shopName: "Khang Nguyên Store", situation: "" };
  let stopWaiters = [];

  const PAINT_INTERVAL_MS = 1000 / 30 - 4; // the stream captures at 30 fps

  // Scrims and blurred text only change with the overlay, so they are drawn once into a layer
  // and composited over each video frame.
  const layer = document.createElement("canvas");
  const layerCtx = layer.getContext("2d");
  let layerKey = "";
  let lastPaint = 0;
  let skin = readSkin();

  function drawLayer(c, width, height) {
    c.clearRect(0, 0, width, height);
    // The blessing is set straight on the scene, so only the burn gets the top scrim.
    if (overlay.phase !== "result") {
      const top = c.createLinearGradient(0, 0, 0, height * 0.32);
      top.addColorStop(0, `rgba(${skin.scrim}, 0.82)`);
      top.addColorStop(1, `rgba(${skin.scrim}, 0)`);
      c.fillStyle = top;
      c.fillRect(0, 0, width, height * 0.32);
    }
    const bottom = c.createLinearGradient(0, height - 140, 0, height);
    bottom.addColorStop(0, `rgba(${skin.scrim}, 0)`);
    bottom.addColorStop(1, `rgba(${skin.scrim}, 0.8)`);
    c.fillStyle = bottom;
    c.fillRect(0, height - 140, width, 140);

    c.textAlign = "center";
    c.textBaseline = "middle";
    c.shadowColor = "rgba(0, 0, 0, 0.85)";
    c.shadowBlur = 14;

    if (overlay.phase === "burn") {
      c.fillStyle = skin.accent;
      c.font = `700 24px ${skin.body}`;
      c.letterSpacing = "6px";
      c.fillText(overlay.shopName.toLocaleUpperCase("vi-VN"), width / 2, 140);
      c.letterSpacing = "0px";
      c.fillStyle = skin.text;
      c.font = `${skin.displayWeight} 60px ${skin.display}`;
      c.shadowColor = "rgba(255, 150, 50, 0.6)";
      c.shadowBlur = 24;
      c.fillText("Vía lành thì ở,", width / 2, 222);
      c.fillText("vía dữ thì đi", width / 2, 294);
      if (overlay.situation) {
        c.shadowColor = "rgba(0, 0, 0, 0.9)";
        c.shadowBlur = 12;
        c.fillStyle = skin.muted;
        c.font = `600 28px ${skin.body}`;
        drawWrapped(c, overlay.situation, width / 2, 362, width - 140, 36);
      }
    }

    if (overlay.phase === "result") {
      const room = width - 80;
      const name = fitName(c, overlay.shopName, { family: skin.display, weight: skin.displayWeight, maxWidth: room });
      const nameLine = name.size * 1.1;
      const [g0, g1, g2] = skin.stops;
      let y = 150 + name.size / 2;
      name.lines.forEach((text, index) => {
        const cy = y + index * nameLine;
        const gradient = c.createLinearGradient(0, cy - name.size * 0.6, 0, cy + name.size * 0.6);
        gradient.addColorStop(0.14, g0);
        gradient.addColorStop(0.52, g1);
        gradient.addColorStop(0.88, g2);
        drawOutlined(c, skin, text, width / 2, cy, { fill: gradient, size: name.size });
      });
      y += (name.lines.length - 1) * nameLine + name.size * 0.62;

      const lineSize = Math.max(28, Math.round(name.size * 0.52));
      c.font = `${skin.lineWeight} ${lineSize}px ${skin.display}`;
      RESULT_LINES.forEach((line) => {
        y += lineSize * 0.62;
        const text = skin.lineUpper ? line.toLocaleUpperCase("vi-VN") : line;
        drawOutlined(c, skin, text, width / 2, y, { fill: skin.line, size: lineSize, em: 0.06, blur: lineSize * 0.3 });
        y += lineSize * 0.62;
      });

      const smallSize = Math.round(Math.min(32, Math.max(24, name.size * 0.3)));
      c.font = `700 ${smallSize}px ${skin.body}`;
      y += smallSize * 0.9;
      drawOutlined(c, skin, RESULT_SMALL, width / 2, y, { fill: skin.small, size: smallSize, em: 0.06, blur: smallSize * 0.3 });
    }

    c.shadowColor = "rgba(0, 0, 0, 0.85)";
    c.shadowBlur = 10;
    c.fillStyle = skin.muted;
    c.font = `500 20px ${skin.body}`;
    c.fillText(DISCLAIMER, width / 2, height - 48);
    c.shadowBlur = 0;
  }

  // Scene canvas may have any aspect; crop it to cover the 9:16 recorder like CSS object-fit: cover.
  function drawScene(width, height) {
    const sw = sceneCanvas.width;
    const sh = sceneCanvas.height;
    if (!sw || !sh) return;
    const scale = Math.max(width / sw, height / sh);
    const cw = width / scale;
    const ch = height / scale;
    ctx.drawImage(sceneCanvas, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, width, height);
  }

  function paint() {
    const width = recorderCanvas.width;
    const height = recorderCanvas.height;
    const theme = document.documentElement.dataset.theme || "";
    const key = `${width}x${height}|${theme}|${overlay.phase}|${overlay.shopName}|${overlay.situation}`;
    if (key !== layerKey) {
      skin = readSkin();
      layer.width = width;
      layer.height = height;
      drawLayer(layerCtx, width, height);
      layerKey = key;
    }
    ctx.fillStyle = skin.bg;
    ctx.fillRect(0, 0, width, height);
    drawScene(width, height);
    ctx.drawImage(layer, 0, 0);
    lastPaint = performance.now();
  }

  function setOverlay(next) {
    overlay = { ...overlay, ...next };
  }

  // Call right after the scene renders, while its drawing buffer is still valid.
  function frame() {
    if (!recording || performance.now() - lastPaint < PAINT_INTERVAL_MS) return;
    paint();
  }

  // Tries a recorder with the sound mix first and falls back to a silent recording when the
  // browser cannot encode audio. The audio track is cloned so stopping a recording never ends
  // the live mix.
  function createRecorder(videoTracks) {
    const audioTrack = getAudioStream()?.getAudioTracks().find((track) => track.readyState === "live");
    const attempts = [];
    const audioType = audioTrack ? pickMimeType(true) : "";
    if (audioType) attempts.push({ type: audioType, audio: true });
    const videoType = pickMimeType(false);
    if (videoType) attempts.push({ type: videoType, audio: false });
    let lastError = null;
    for (const attempt of attempts) {
      const clone = attempt.audio ? audioTrack.clone() : null;
      try {
        const stream = new MediaStream(clone ? [...videoTracks, clone] : videoTracks);
        const options = { mimeType: attempt.type, videoBitsPerSecond: 4_000_000 };
        if (clone) options.audioBitsPerSecond = 128_000;
        const next = new MediaRecorder(stream, options);
        // Timeslice keeps Safari MP4 recordings from freezing on longer clips.
        next.start(1000);
        return { recorder: next, type: attempt.type, audio: Boolean(clone) };
      } catch (error) {
        clone?.stop();
        lastError = error;
        console.warn(`Recording as ${attempt.type} failed`, error);
      }
    }
    throw lastError || new Error("unsupported");
  }

  function start(nextOverlay) {
    blob = null;
    chunks = [];
    setOverlay(nextOverlay);
    if (!pickMimeType(false) || typeof recorderCanvas.captureStream !== "function") {
      recording = false;
      return { ok: false, reason: "unsupported" };
    }
    let videoTracks = [];
    try {
      paint();
      videoTracks = recorderCanvas.captureStream(30).getVideoTracks();
      const created = createRecorder(videoTracks);
      recorder = created.recorder;
      mimeType = created.type;
      withAudio = created.audio;
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        recording = false;
        blob = new Blob(chunks, { type: mimeType.split(";")[0] });
        stopWaiters.splice(0).forEach((resolve) => resolve(blob));
      };
      recorder.onerror = (event) => {
        console.error("Recording failed", event.error || event);
        stop();
      };
      recording = true;
      return { ok: true, mimeType, audio: withAudio };
    } catch (error) {
      videoTracks.forEach((track) => track.stop());
      recorder = null;
      recording = false;
      return { ok: false, reason: error.message || "failed" };
    }
  }

  function stop() {
    if (recorder && recording && recorder.state !== "inactive") {
      recorder.stop();
      recorder.stream.getTracks().forEach((track) => track.stop());
    } else if (!recording && !blob) {
      stopWaiters.splice(0).forEach((resolve) => resolve(null));
    }
  }

  function whenReady() {
    if (blob) return Promise.resolve(blob);
    if (!recording && !recorder) return Promise.resolve(null);
    return new Promise((resolve) => stopWaiters.push(resolve));
  }

  async function saveImage(nextOverlay) {
    setOverlay(nextOverlay);
    paint();
    const imageBlob = await new Promise((resolve) => recorderCanvas.toBlob(resolve, "image/png"));
    return imageBlob;
  }

  return {
    start,
    stop,
    frame,
    whenReady,
    saveImage,
    setOverlay,
    isRecording: () => recording,
    getRecordingInfo: () => ({ mimeType, audio: withAudio, tracks: recorder ? recorder.stream.getTracks().map((track) => track.kind) : [] }),
    getBlob: () => blob,
    canRecord: () => Boolean(pickMimeType(false)) && typeof HTMLCanvasElement !== "undefined" && "captureStream" in HTMLCanvasElement.prototype,
  };
}

// The share sheet is the way to save on iOS ("Save Image"), and in-app browsers (Facebook, Zalo,
// Instagram, TikTok...) usually drop file downloads silently. Android's share sheet has no save
// action, so everywhere else the file is downloaded and sharing is a separate button.
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const savesViaShare = () => isIOS() || /FBAN|FBAV|FB_IAB|Instagram|Zalo|Line\/|TikTok|; wv\)/.test(navigator.userAgent);
export const canShareFiles = () => typeof navigator.share === "function" && typeof navigator.canShare === "function";

// Resolves to "shared", "cancelled", or "unavailable" when the device cannot share this file.
export async function shareFile(blob, filename) {
  const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
  if (!canShareFiles() || !navigator.canShare({ files: [file] })) return "unavailable";
  try {
    await navigator.share({ files: [file], title: "Đốt vía online" });
    return "shared";
  } catch (error) {
    return error && error.name === "AbortError" ? "cancelled" : "unavailable";
  }
}

export async function shareOrDownload(blob, filename) {
  if (savesViaShare()) {
    const result = await shareFile(blob, filename);
    if (result !== "unavailable") return result;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();

  if (isIOS()) {
    window.open(url, "_blank", "noopener");
    return "opened";
  }

  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}
