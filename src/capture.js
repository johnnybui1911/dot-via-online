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

  function paint() {
    const width = recorderCanvas.width;
    const height = recorderCanvas.height;
    ctx.fillStyle = "#070814";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(sceneCanvas, 0, 0, width, height);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (overlay.phase === "burn") {
      ctx.fillStyle = "#ffd98a";
      ctx.font = '700 28px "Be Vietnam Pro", sans-serif';
      ctx.fillText(overlay.shopName.toUpperCase(), width / 2, 150);
      ctx.fillStyle = "#fff1c9";
      ctx.font = '700 54px "Lora", serif';
      ctx.shadowColor = "rgba(255, 140, 40, 0.8)";
      ctx.shadowBlur = 18;
      ctx.fillText("Vía lành thì ở,", width / 2, 230);
      ctx.fillText("vía dữ thì đi", width / 2, 296);
      ctx.shadowBlur = 0;
    }

    if (overlay.phase === "result") {
      ctx.fillStyle = "rgba(255, 244, 214, 0.9)";
      ctx.beginPath();
      ctx.roundRect(48, 108, width - 96, 300, 28);
      ctx.fill();
      ctx.fillStyle = "#7a220c";
      ctx.font = '700 26px "Be Vietnam Pro", sans-serif';
      ctx.fillText(overlay.shopName.toUpperCase(), width / 2, 150);
      ctx.font = '700 78px "Lora", serif';
      ctx.fillText("Lộc tới!", width / 2, 240);
      ctx.font = '700 30px "Be Vietnam Pro", sans-serif';
      const wish = `Chúc ${overlay.shopName}`;
      drawWrapped(ctx, wish, width / 2, 320, width - 120, 38);
      ctx.fillStyle = "#6a3414";
      ctx.font = '600 26px "Be Vietnam Pro", sans-serif';
      ctx.fillText("buôn may bán đắt, tiền vào như nước", width / 2, 372);
    }

    ctx.fillStyle = overlay.phase === "result" ? "rgba(90, 42, 16, 0.88)" : "rgba(210, 214, 220, 0.82)";
    ctx.font = '500 20px "Be Vietnam Pro", sans-serif';
    ctx.fillText(DISCLAIMER, width / 2, height - 48);
  }

  function setOverlay(next) {
    overlay = { ...overlay, ...next };
  }

  function frame() {
    if (!recording) return;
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
