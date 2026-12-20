const DISCLAIMER = "Trò vui giải trí dành cho shop online";

function pickMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const types = [
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) || "";
}

function drawWrapped(ctx, text, x, y, maxWidth, lineHeight) {
  const words = text.split(" ");
  const lines = [];
  let current = "";
  words.forEach((word) => {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) current = next;
    else {
      if (current) lines.push(current);
      current = word;
    }
  });
  if (current) lines.push(current);
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
  return lines.length;
}

export function createCapture({ sceneCanvas, recorderCanvas }) {
  const ctx = recorderCanvas.getContext("2d");
  let recorder = null;
  let chunks = [];
  let blob = null;
  let recording = false;
  let mimeType = "";
  let overlay = { phase: "start", shopName: "Tiệm Nhà Mây", situation: "" };
  let stopWaiters = [];

  // Same night palette as the page: parchment text, gold accents, dark scrims, 4px corners.
  const NIGHT = "#05070f";
  const PARCHMENT = "#fbf1dc";
  const MUTED = "#d8cdb6";
  const GOLD = "#e8c88a";
  const AMBER = "#f3c56b";
  const PAINT_INTERVAL_MS = 1000 / 30 - 4; // the stream captures at 30 fps

  // Scrims and blurred text only change with the overlay, so they are drawn once into a layer
  // and composited over each video frame.
  const layer = document.createElement("canvas");
  const layerCtx = layer.getContext("2d");
  let layerKey = "";
  let lastPaint = 0;

  function drawLayer(c, width, height) {
    c.clearRect(0, 0, width, height);
    const top = c.createLinearGradient(0, 0, 0, height * 0.32);
    top.addColorStop(0, "rgba(5, 7, 15, 0.82)");
    top.addColorStop(1, "rgba(5, 7, 15, 0)");
    c.fillStyle = top;
    c.fillRect(0, 0, width, height * 0.32);
    const bottom = c.createLinearGradient(0, height - 140, 0, height);
    bottom.addColorStop(0, "rgba(5, 7, 15, 0)");
    bottom.addColorStop(1, "rgba(5, 7, 15, 0.8)");
    c.fillStyle = bottom;
    c.fillRect(0, height - 140, width, 140);

    c.textAlign = "center";
    c.textBaseline = "middle";
    c.shadowColor = "rgba(0, 0, 0, 0.85)";
    c.shadowBlur = 14;

    if (overlay.phase === "burn") {
      c.fillStyle = GOLD;
      c.font = '600 24px "Be Vietnam Pro", sans-serif';
      c.letterSpacing = "6px";
      c.fillText(overlay.shopName.toLocaleUpperCase("vi-VN"), width / 2, 140);
      c.letterSpacing = "0px";
      c.fillStyle = PARCHMENT;
      c.font = '600 60px "Lora", serif';
      c.shadowColor = "rgba(255, 150, 50, 0.6)";
      c.shadowBlur = 24;
      c.fillText("Vía lành thì ở,", width / 2, 222);
      c.fillText("vía dữ thì đi", width / 2, 294);
    }

    if (overlay.phase === "result") {
      c.shadowBlur = 0;
      c.fillStyle = "rgba(7, 9, 18, 0.78)";
      c.strokeStyle = "rgba(232, 200, 138, 0.35)";
      c.lineWidth = 2;
      c.beginPath();
      c.roundRect(48, 96, width - 96, 320, 8);
      c.fill();
      c.stroke();
      c.fillStyle = GOLD;
      c.font = '600 24px "Be Vietnam Pro", sans-serif';
      c.letterSpacing = "6px";
      c.fillText(overlay.shopName.toLocaleUpperCase("vi-VN"), width / 2, 146);
      c.letterSpacing = "0px";
      c.fillStyle = AMBER;
      c.font = '600 84px "Lora", serif';
      c.shadowColor = "rgba(233, 162, 59, 0.45)";
      c.shadowBlur = 24;
      c.fillText("Lộc tới!", width / 2, 232);
      c.shadowBlur = 0;
      c.fillStyle = PARCHMENT;
      c.font = '600 30px "Be Vietnam Pro", sans-serif';
      const lines = drawWrapped(c, `Chúc ${overlay.shopName}`, width / 2, 312, width - 140, 38);
      c.fillStyle = MUTED;
      c.font = '500 26px "Be Vietnam Pro", sans-serif';
      c.fillText("buôn may bán đắt, tiền vào như nước", width / 2, 312 + lines * 38 + 12);
    }

    c.shadowColor = "rgba(0, 0, 0, 0.85)";
    c.shadowBlur = 10;
    c.fillStyle = "#cfc4ad";
    c.font = '500 20px "Be Vietnam Pro", sans-serif';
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
    const key = `${width}x${height}|${overlay.phase}|${overlay.shopName}`;
    if (key !== layerKey) {
      layer.width = width;
      layer.height = height;
      drawLayer(layerCtx, width, height);
      layerKey = key;
    }
    ctx.fillStyle = NIGHT;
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

  function start(nextOverlay) {
    blob = null;
    chunks = [];
    setOverlay(nextOverlay);
    mimeType = pickMimeType();
    if (!mimeType || typeof recorderCanvas.captureStream !== "function") {
      recording = false;
      return { ok: false, reason: "unsupported" };
    }
    try {
      paint();
      const stream = recorderCanvas.captureStream(30);
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4_000_000 });
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        recording = false;
        blob = new Blob(chunks, { type: mimeType.split(";")[0] });
        stopWaiters.splice(0).forEach((resolve) => resolve(blob));
      };
      // Timeslice keeps Safari MP4 recordings from freezing on longer clips.
      recorder.start(1000);
      recording = true;
      return { ok: true, mimeType };
    } catch (error) {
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
    getBlob: () => blob,
    canRecord: () => Boolean(pickMimeType()) && typeof HTMLCanvasElement !== "undefined" && "captureStream" in HTMLCanvasElement.prototype,
  };
}

export async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Đốt vía online" });
      return "shared";
    } catch (error) {
      if (error && error.name === "AbortError") return "cancelled";
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIOS) {
    window.open(url, "_blank", "noopener");
    return "opened";
  }

  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return "downloaded";
}
