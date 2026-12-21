import { createAudio } from "./audio.js";
import { createCapture, shareOrDownload } from "./capture.js";
import { createNightScene } from "./scene.js";
import { cleanLine, escapeHtml } from "./util.js";

const DEFAULT_SHOP = "Khang Nguyên Store";
const DISCLAIMER = "Trò vui giải trí dành cho shop online";
const SITUATIONS = ["Hôm nay ế khách", "Khách ám vía"];
const SHOP_MAX = 32;
const STORY_MAX = 40;
const BURN_MS = 6200;
const REDUCED_BURN_MS = 2800;
const BURN_END = 1.08; // burn progress at which the result takes over
const WIDE_AT = 0.5; // burn progress at which the camera starts easing back to the wide view
const WIDE_GLIDE_SECONDS = 2.8;
const RESULT_RECORD_MS = 4200;
const BAND_GAP_PX = 10;

const canvas = document.getElementById("scene");
const ui = document.getElementById("ui");
const toastEl = document.getElementById("toast");
const recorderCanvas = document.getElementById("recorder");
const fallback = document.getElementById("fallback");
const soundButton = document.getElementById("sound");

// Fonts drawn into canvases (paper texture, capture overlay) must be loaded before drawing.
const CANVAS_FONTS = [
  '700 64px "Lora"',
  '600 54px "Lora"',
  '800 78px "Be Vietnam Pro"',
  '700 34px "Be Vietnam Pro"',
  '600 40px "Be Vietnam Pro"',
  '500 20px "Be Vietnam Pro"',
];

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const state = {
  phase: "intro", // intro -> form -> burn -> result -> form ...
  shopName: DEFAULT_SHOP,
  situation: "", // one of SITUATIONS, or ""
  story: "", // the viewer's own line; replaces the situation when set
  burnStartedAt: 0,
  wideStarted: false,
  // Set when the viewer drags or zooms; cleared on every step change. While set, the app does
  // not move the camera for the current step.
  cameraTouched: false,
};

const audio = createAudio();
let scene;
let capture;
let toastTimer = 0;
let recordStopTimer = 0;

const cleanShopName = (value) => cleanLine(value, SHOP_MAX) || DEFAULT_SHOP;
const dayText = () => state.story || state.situation;

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), 2600);
}

// ---------- sound toggle ----------
function syncSoundButton() {
  const on = !audio.muted;
  soundButton.setAttribute("aria-pressed", String(on));
  soundButton.dataset.on = String(on);
}

soundButton.addEventListener("click", () => {
  if (!audio.available) {
    showToast("Máy này chưa phát được âm thanh.");
    syncSoundButton();
    return;
  }
  audio.setMuted(!audio.muted);
  syncSoundButton();
});
syncSoundButton();

// ---------- camera ----------
// Free vertical band between two elements (or screen edges), as fractions of the canvas height.
function freeBand(above, below) {
  const height = canvas.clientHeight || window.innerHeight;
  const top = above ? above.getBoundingClientRect().bottom + BAND_GAP_PX : 0;
  const bottom = below ? below.getBoundingClientRect().top - BAND_GAP_PX : height;
  return { top: top / height, bottom: bottom / height };
}

// The scene places the sheet on its next update (a reset sheet starts back at full height), so a
// step change frames it one frame later, once the new screen has been laid out too.
function framePaperNextFrame() {
  requestAnimationFrame(() => {
    if (!state.cameraTouched) framePaper();
  });
}

function framePaper({ instant = false } = {}) {
  const screen = ui.querySelector(".screen");
  if (!screen) return;
  const band = freeBand(soundButton, screen.querySelector("[data-band-below]"));
  const above = screen.querySelector("[data-band-above]");
  if (above) band.top = Math.max(band.top, freeBand(above, null).top);
  scene.goToView("paper", { region: band, instant });
}

// ---------- screens ----------
function renderIntro() {
  ui.innerHTML = `
    <section class="screen" data-screen="intro">
      <h1 class="brand">Đốt vía online</h1>
      <div class="spacer"></div>
      <button class="btn btn-start" type="button" id="begin">BẮT ĐẦU</button>
    </section>
  `;
  document.getElementById("begin").addEventListener("click", () => {
    if (!audio.start()) syncSoundButton();
    enterForm();
  });
}

function renderForm() {
  const chips = SITUATIONS.map(
    (value) =>
      `<button class="chip" type="button" data-situation="${escapeHtml(value)}" aria-pressed="${state.situation === value}">${escapeHtml(value)}</button>`,
  ).join("");
  ui.innerHTML = `
    <section class="screen" data-screen="form">
      <div class="spacer"></div>
      <form class="panel" id="burn-form" data-band-below>
        <div>
          <label class="field-label" for="shop-name">Tên shop</label>
          <input id="shop-name" name="shop" type="text" maxlength="${SHOP_MAX}" autocomplete="off" enterkeyhint="done" placeholder="${escapeHtml(DEFAULT_SHOP)}" />
        </div>
        <div role="group" aria-labelledby="situation-label">
          <span class="field-label" id="situation-label">Chuyện hôm nay, không bắt buộc</span>
          <div class="chips">${chips}</div>
        </div>
        <div>
          <label class="field-label" for="story">Hoặc tự kể chuyện hôm nay</label>
          <input id="story" name="story" type="text" maxlength="${STORY_MAX}" autocomplete="off" enterkeyhint="done" />
        </div>
        <button class="btn" type="submit">Đốt vía</button>
        <p class="note">${DISCLAIMER}. Chỉ là trò vui, không hứa đổi vận.</p>
      </form>
    </section>
  `;

  const form = document.getElementById("burn-form");
  const shopInput = document.getElementById("shop-name");
  const storyInput = document.getElementById("story");
  const chipButtons = [...form.querySelectorAll(".chip")];
  shopInput.value = state.shopName === DEFAULT_SHOP ? "" : state.shopName;
  storyInput.value = state.story;

  const preview = () => scene.setPaper(cleanShopName(shopInput.value), dayText());
  const syncChips = () =>
    chipButtons.forEach((chip) => chip.setAttribute("aria-pressed", String(chip.dataset.situation === state.situation)));

  chipButtons.forEach((chip) => {
    chip.addEventListener("click", () => {
      const value = chip.dataset.situation;
      state.situation = state.situation === value ? "" : value;
      if (state.situation) {
        state.story = "";
        storyInput.value = "";
      }
      syncChips();
      preview();
    });
  });
  storyInput.addEventListener("input", () => {
    state.story = cleanLine(storyInput.value, STORY_MAX);
    if (state.story && state.situation) {
      state.situation = "";
      syncChips();
    }
    preview();
  });
  shopInput.addEventListener("input", preview);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    state.shopName = cleanShopName(shopInput.value);
    state.story = cleanLine(storyInput.value, STORY_MAX);
    beginBurn();
  });
  preview();
}

function renderBurn() {
  const text = dayText();
  const line = text ? `<p class="situation-line">${escapeHtml(text)}</p>` : "";
  ui.innerHTML = `
    <section class="screen" data-screen="burn">
      <div class="pray-wrap" data-band-above>
        <p class="shop-kicker">${escapeHtml(state.shopName.toLocaleUpperCase("vi-VN"))}</p>
        <p class="pray">Vía lành thì ở,<br />vía dữ thì đi</p>
        ${line}
      </div>
      <div class="spacer"></div>
      <p class="note" data-band-below>${DISCLAIMER}</p>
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
  document.getElementById("burn-again").addEventListener("click", enterForm);
}

// ---------- steps ----------
function overlay(phase) {
  return { phase, shopName: state.shopName, situation: dayText() };
}

function enterForm() {
  clearTimeout(recordStopTimer);
  if (capture.isRecording()) capture.stop();
  state.phase = "form";
  state.cameraTouched = false;
  scene.setPhase("start");
  audio.setPhase("form");
  renderForm();
  framePaperNextFrame();
}

function beginBurn() {
  state.phase = "burn";
  state.burnStartedAt = performance.now();
  state.wideStarted = false;
  state.cameraTouched = false;
  scene.setPaper(state.shopName, dayText());
  scene.setPhase("burn");
  audio.setPhase("burn");
  renderBurn();
  framePaperNextFrame();
  capture.setOverlay(overlay("burn"));
  const started = capture.start(overlay("burn"));
  if (!started.ok) {
    showToast("Máy này chưa ghi được video. Vẫn lưu ảnh được.");
  }
}

function enterResult() {
  state.phase = "result";
  scene.setPhase("result");
  audio.setPhase("result");
  renderResult();
  capture.setOverlay(overlay("result"));
  clearTimeout(recordStopTimer);
  recordStopTimer = window.setTimeout(() => capture.stop(), RESULT_RECORD_MS);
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
  const blob = await capture.saveImage(overlay("result"));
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

async function boot() {
  try {
    const probe = document.createElement("canvas");
    if (!probe.getContext("webgl2") && !probe.getContext("webgl")) throw new Error("no-webgl");
    const fonts = Promise.all(CANVAS_FONTS.map((font) => document.fonts.load(font))).catch((error) => {
      // Text still draws with the fallback face; the ritual must not block on a font.
      console.warn("Font loading failed", error);
    });
    [scene] = await Promise.all([
      createNightScene(canvas, {
        onProgress: showProgress,
        onUserCamera: () => {
          state.cameraTouched = true;
        },
      }),
      fonts,
    ]);
    capture = createCapture({ sceneCanvas: canvas, recorderCanvas, getAudioStream: () => audio.stream });
    scene.setPhase("start");
    scene.setPaper(state.shopName, dayText());
    renderIntro();
  } catch (error) {
    ui.innerHTML = "";
    fallback.hidden = false;
    console.error(error);
    return;
  }

  const onResize = () => {
    scene.resize();
    // Keep the sheet framed when the screen turns or the window changes, unless the viewer has
    // taken the camera.
    if ((state.phase === "form" || (state.phase === "burn" && !state.wideStarted)) && !state.cameraTouched) {
      framePaper({ instant: true });
    }
  };
  window.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("resize", onResize);

  const burnMs = reduceMotion ? REDUCED_BURN_MS : BURN_MS;
  let last = performance.now();
  function loop(now) {
    const time = now / 1000;
    const dt = Math.min(0.08, (now - last) / 1000 || 1 / 60);
    if (state.phase === "burn") {
      const progress = Math.min(BURN_END, (now - state.burnStartedAt) / burnMs);
      scene.setBurn(progress);
      if (progress >= WIDE_AT && !state.wideStarted) {
        state.wideStarted = true;
        if (!state.cameraTouched) scene.goToView("wide", { seconds: WIDE_GLIDE_SECONDS });
      }
      if (progress >= BURN_END) enterResult();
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
    audio: {
      get state() {
        return audio.debug.state;
      },
      get muted() {
        return audio.muted;
      },
      get speakerGain() {
        return audio.debug.speakerGain;
      },
      counts: audio.debug.counts,
      level: audio.debug.level,
      stream: () => audio.stream,
    },
    recording: () => capture.getRecordingInfo(),
    getBlob: () => capture.getBlob(),
    startBurn: () => {
      if (state.phase === "intro") document.getElementById("begin").click();
      document.getElementById("burn-form").requestSubmit();
    },
  };
  window.__sanSang = true;
}

boot();
