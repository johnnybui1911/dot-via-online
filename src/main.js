import { createCapture, shareOrDownload } from "./capture.js";
import { CAMERA_PRESETS } from "./camera-rig.js";
import { createNightScene } from "./scene.js";

const DEFAULT_SHOP = "Tiệm Nhà Mây";
const DISCLAIMER = "Trò vui giải trí dành cho shop online";
const BURN_MS = 6200;
const RESULT_RECORD_MS = 4200;

const canvas = document.getElementById("scene");
const ui = document.getElementById("ui");
const toastEl = document.getElementById("toast");
const recorderCanvas = document.getElementById("recorder");
const fallback = document.getElementById("fallback");
const views = document.getElementById("views");

// Fonts drawn into canvases (paper texture, capture overlay) must be loaded before drawing.
const CANVAS_FONTS = [
  '700 64px "Lora"',
  '600 54px "Lora"',
  '800 78px "Be Vietnam Pro"',
  '600 40px "Be Vietnam Pro"',
  '500 20px "Be Vietnam Pro"',
];

const state = {
  phase: "start",
  shopName: DEFAULT_SHOP,
  situation: "",
  burnStartedAt: 0,
  resultStartedAt: 0,
};

let scene;
let capture;
let toastTimer = 0;
let recordStopTimer = 0;

function cleanShopName(value) {
  const trimmed = (value || "").replace(/\s+/g, " ").trim();
  return trimmed || DEFAULT_SHOP;
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), 2600);
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderStart() {
  ui.innerHTML = `
    <section class="screen" data-screen="start">
      <h1 class="brand">Đốt vía online</h1>
      <p class="lead">Ghi tên shop, chọn chuyện hôm nay nếu muốn, rồi đốt vía cho vui.</p>
      <div class="spacer"></div>
      <form class="panel" id="start-form">
        <div>
          <label class="field-label" for="shop-name">Tên shop</label>
          <input id="shop-name" name="shop" type="text" maxlength="32" autocomplete="off" enterkeyhint="done" placeholder="${DEFAULT_SHOP}" value="${escapeHtml(state.shopName === DEFAULT_SHOP ? "" : state.shopName)}" />
        </div>
        <div>
          <span class="field-label">Chuyện hôm nay, không bắt buộc</span>
          <div class="chips">
            <button class="chip" type="button" data-situation="Hôm nay ế khách" aria-pressed="${state.situation === "Hôm nay ế khách"}">Hôm nay ế khách</button>
            <button class="chip" type="button" data-situation="Khách ám vía" aria-pressed="${state.situation === "Khách ám vía"}">Khách ám vía</button>
          </div>
        </div>
        <button class="btn" type="submit">Đốt vía</button>
      </form>
      <p class="note">${DISCLAIMER}</p>
      <p class="fine">Chỉ là trò vui, không hứa đổi vận.</p>
    </section>
  `;

  const form = document.getElementById("start-form");
  const input = document.getElementById("shop-name");
  form.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const value = chip.dataset.situation;
      state.situation = state.situation === value ? "" : value;
      form.querySelectorAll(".chip").forEach((other) => {
        other.setAttribute("aria-pressed", String(other.dataset.situation === state.situation));
      });
    });
  });
  const previewPaper = () => {
    scene.setPaper(cleanShopName(input.value), state.situation);
  };
  input.addEventListener("input", previewPaper);
  form.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", previewPaper);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    state.shopName = cleanShopName(input.value);
    beginBurn();
  });
}

function renderBurn() {
  const situation = state.situation
    ? `<p class="situation-line">${escapeHtml(state.situation)}</p>`
    : "";
  ui.innerHTML = `
    <section class="screen" data-screen="burn">
      <div class="pray-wrap">
        <p class="shop-kicker">${escapeHtml(state.shopName.toLocaleUpperCase("vi-VN"))}</p>
        <p class="pray">Vía lành thì ở,<br />vía dữ thì đi</p>
        ${situation}
      </div>
      <div class="spacer"></div>
      <p class="note">${DISCLAIMER}</p>
    </section>
  `;
}

function renderResult() {
  ui.innerHTML = `
    <section class="screen" data-screen="result">
      <div class="bless">
        <p class="shop-kicker">${escapeHtml(state.shopName.toLocaleUpperCase("vi-VN"))}</p>
        <h1>Lộc tới!</h1>
        <p class="wish">Chúc ${escapeHtml(state.shopName)}<span>buôn may bán đắt, tiền vào như nước</span></p>
      </div>
      <div class="spacer"></div>
      <div class="actions">
        <div class="share">
          <button class="btn" type="button" id="save-video">Lưu video</button>
          <button class="ghost" type="button" id="save-image">Lưu ảnh</button>
        </div>
        <button class="again" type="button" id="burn-again">Đốt lại lần nữa</button>
      </div>
      <p class="note">${DISCLAIMER}</p>
    </section>
  `;

  document.getElementById("save-video").addEventListener("click", saveVideo);
  document.getElementById("save-image").addEventListener("click", saveImage);
  document.getElementById("burn-again").addEventListener("click", resetToStart);
}

function beginBurn() {
  state.phase = "burn";
  state.holdBurn = false;
  state.burnStartedAt = performance.now();
  scene.setPaper(state.shopName, state.situation);
  scene.setPhase("burn");
  renderBurn();
  capture.setOverlay({ phase: "burn", shopName: state.shopName, situation: state.situation });
  const started = capture.start({ phase: "burn", shopName: state.shopName, situation: state.situation });
  if (!started.ok) {
    showToast("Máy này chưa ghi được video. Vẫn lưu ảnh được.");
  }
}

function enterResult() {
  state.phase = "result";
  state.resultStartedAt = performance.now();
  scene.setPhase("result");
  renderResult();
  capture.setOverlay({ phase: "result", shopName: state.shopName, situation: state.situation });
  clearTimeout(recordStopTimer);
  recordStopTimer = window.setTimeout(() => capture.stop(), RESULT_RECORD_MS);
}

function resetToStart() {
  clearTimeout(recordStopTimer);
  capture.stop();
  state.phase = "start";
  scene.setPhase("start");
  scene.setPaper(state.shopName, state.situation);
  renderStart();
}

async function saveVideo() {
  if (!capture.canRecord()) {
    showToast("Trình duyệt này chưa lưu được video. Bạn hãy lưu ảnh.");
    return;
  }
  showToast("Đang chuẩn bị video…");
  if (capture.isRecording()) capture.stop();
  const blob = await capture.whenReady();
  if (!blob || !blob.size) {
    showToast("Chưa lưu được video. Bạn hãy thử lưu ảnh.");
    return;
  }
  const ext = blob.type.includes("mp4") ? "mp4" : "webm";
  const result = await shareOrDownload(blob, `dot-via-${Date.now()}.${ext}`);
  if (result === "shared") showToast("Đã mở chia sẻ video.");
  else if (result === "opened") showToast("Video đã mở. Giữ để lưu vào máy.");
  else if (result === "downloaded") showToast("Đã lưu video.");
}

async function saveImage() {
  scene.render();
  capture.frame();
  const blob = await capture.saveImage({ phase: "result", shopName: state.shopName, situation: state.situation });
  if (!blob) {
    showToast("Chưa lưu được ảnh.");
    return;
  }
  const result = await shareOrDownload(blob, `dot-via-${Date.now()}.png`);
  if (result === "shared") showToast("Đã mở chia sẻ ảnh.");
  else if (result === "opened") showToast("Ảnh đã mở. Giữ để lưu vào máy.");
  else if (result === "downloaded") showToast("Đã lưu ảnh.");
}

function showProgress(fraction) {
  const bar = ui.querySelector("[role='progressbar']");
  if (!bar) return;
  const percent = Math.round(fraction * 100);
  bar.setAttribute("aria-valuenow", String(percent));
  bar.style.setProperty("--progress", `${percent}%`);
}

function setupViews() {
  const buttons = CAMERA_PRESETS.map((preset, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "view";
    button.textContent = preset.label;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      scene.goToView(index);
      buttons.forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
    });
    views.appendChild(button);
    return button;
  });
  views.hidden = false;
  return () => buttons.forEach((button) => button.setAttribute("aria-pressed", "false"));
}

async function boot() {
  let clearViews = () => {};
  try {
    const probe = document.createElement("canvas");
    if (!probe.getContext("webgl2") && !probe.getContext("webgl")) throw new Error("no-webgl");
    const fonts = Promise.all(CANVAS_FONTS.map((font) => document.fonts.load(font))).catch((error) => {
      // Text still draws with the fallback face; the ritual must not block on a font.
      console.warn("Font loading failed", error);
    });
    [scene] = await Promise.all([
      createNightScene(canvas, { onProgress: showProgress, onUserCamera: () => clearViews() }),
      fonts,
    ]);
    capture = createCapture({ sceneCanvas: canvas, recorderCanvas });
    scene.setPhase("start");
    scene.setPaper(state.shopName, state.situation);
    clearViews = setupViews();
    renderStart();
  } catch (error) {
    ui.innerHTML = "";
    fallback.hidden = false;
    console.error(error);
    return;
  }

  const onResize = () => scene.resize();
  window.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("resize", onResize);

  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const burnMs = reduceMotion ? 2800 : BURN_MS;
  state.holdBurn = false;

  let last = performance.now();
  function loop(now) {
    const time = now / 1000;
    const dt = Math.min(0.08, (now - last) / 1000 || 1 / 60);
    if (state.phase === "burn" && !state.holdBurn) {
      const progress = Math.min(1.08, (now - state.burnStartedAt) / burnMs);
      scene.setBurn(progress);
      if (progress >= 1.08) enterResult();
    }
    scene.update(time, dt);
    scene.render();
    capture.frame();
    last = now;
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  window.__dotVia = {
    get tier() {
      return scene.quality.tier;
    },
    get fps() {
      return scene.quality.fps;
    },
    getState: () => ({ ...state }),
    startBurn: () => {
      const input = document.getElementById("shop-name");
      state.shopName = cleanShopName(input ? input.value : state.shopName);
      beginBurn();
    },
  };
  window.__sanSang = true;
}

boot();
