import { createAudio } from "./audio.js";
import { createCapture, NAME_ONE_LINE_MAX, RESULT_LINES, RESULT_SMALL, canShareFiles, savesViaShare, shareFile, shareOrDownload } from "./capture.js";
import { DEFAULT_THEME, resolveTheme, themeFromSearch } from "./theme-ids.js";
import { THEMES, themeById } from "./themes.js";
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
const THEME_STORAGE_KEY = "dotvia-theme";
const NAME_MAX_PX = 96;
const NAME_MIN_PX = 18;
// Share of the free band the sheet fills at the form-to-burn close-up. The courtyard flame sits
// right behind the sheet and washes the frame out when it is filled completely.
const BURN_PAPER_FILL = { courtyard: 0.66 };

const stage = document.getElementById("stage");
let canvas = document.getElementById("scene");
const backdrop = document.getElementById("backdrop");
const ui = document.getElementById("ui");
const toastEl = document.getElementById("toast");
const recorderCanvas = document.getElementById("recorder");
const fallback = document.getElementById("fallback");
const soundButton = document.getElementById("sound");

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const state = {
  theme: DEFAULT_THEME,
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
let scene = null;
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

// ---------- on-screen keyboard ----------
// A keyboard must not move the camera. While a text field has focus the stage is pinned to the
// height it had before the keyboard opened, and the form slides up until the field sits just above
// the keyboard; whatever is below the field goes under the keyboard.
const KEYBOARD_GAP_PX = 12;
let typing = null;
let stableHeight = window.innerHeight;

function liftForm() {
  const panel = document.getElementById("burn-form");
  if (!typing || !panel) return;
  // Undo the browser's own pan towards the field, which would move the whole scene.
  if (window.scrollY) window.scrollTo(0, 0);
  const view = window.visualViewport;
  const keyboardTop = view ? view.offsetTop + view.height : window.innerHeight;
  if (stableHeight - keyboardTop < 80) {
    panel.style.transform = "";
    return;
  }
  const lifted = new DOMMatrixReadOnly(getComputedStyle(panel).transform).m42;
  const restingBottom = typing.getBoundingClientRect().bottom - lifted;
  panel.style.transform = `translateY(${Math.min(0, Math.round(keyboardTop - KEYBOARD_GAP_PX - restingBottom))}px)`;
}

function holdForKeyboard(input) {
  typing = input;
  stage.style.height = `${stableHeight}px`;
  stage.style.bottom = "auto";
  liftForm();
}

function releaseKeyboard() {
  if (!typing) return;
  typing = null;
  const panel = document.getElementById("burn-form");
  if (panel) panel.style.transform = "";
  stage.style.height = "";
  stage.style.bottom = "";
}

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
    if (scene && !state.cameraTouched) framePaper();
  });
}

function framePaper({ instant = false } = {}) {
  const screen = ui.querySelector(".screen");
  if (!screen || !scene) return;
  const band = freeBand(soundButton, screen.querySelector("[data-band-below]"));
  const above = screen.querySelector("[data-band-above]");
  if (above) band.top = Math.max(band.top, freeBand(above, null).top);
  const fill = state.phase === "burn" ? BURN_PAPER_FILL[state.theme] : undefined;
  scene.goToView("paper", { region: band, instant, fill });
}

// ---------- themes ----------
function readStoredTheme() {
  try {
    return sessionStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

function storeTheme(id) {
  try {
    sessionStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    // Private mode: the choice just is not remembered.
  }
}

// ?theme= wins, then the choice made earlier in this session, then the default.
function initialTheme() {
  return themeFromSearch(window.location.search) ?? resolveTheme(readStoredTheme());
}

function newCanvas() {
  const fresh = document.createElement("canvas");
  fresh.id = "scene";
  fresh.setAttribute("aria-hidden", "true");
  fresh.style.visibility = "hidden"; // until its first frame; the backdrop shows meanwhile
  return fresh;
}

// Keeps the last frame of the scene on screen while the next one loads.
function freezeBackdrop() {
  if (!scene) return;
  try {
    scene.render();
    backdrop.style.backgroundImage = `url(${canvas.toDataURL("image/jpeg", 0.6)})`;
  } catch (error) {
    console.warn("Could not keep the last frame", error);
  }
}

function releaseScene() {
  const old = scene;
  scene = null;
  if (capture?.isRecording()) capture.stop();
  try {
    old?.dispose();
  } catch (error) {
    console.warn("Scene dispose failed", error);
  }
  if (old) releaseContext(old.renderer);
}

// Whatever the theme did, the old WebGL context must not outlive it: browsers cap the number of live
// contexts, and a theme that restores its context on dispose would leave one on a discarded canvas.
// The context is lost now, and lost again should the theme restore it.
function releaseContext(renderer) {
  try {
    const gl = renderer.getContext();
    const lose = () => {
      if (!gl.isContextLost()) renderer.forceContextLoss();
    };
    renderer.domElement.addEventListener("webglcontextrestored", lose);
    lose();
  } catch (error) {
    console.warn("Could not release the WebGL context", error);
  }
}

// Creates a scene for `module` on a brand-new canvas that replaces the current one, so no WebGL
// state outlives a theme.
async function mountScene(module) {
  const fresh = newCanvas();
  canvas.replaceWith(fresh);
  canvas = fresh;
  // A canvas whose scene failed stays (hidden) until the next attempt replaces it.
  scene = await module.createScene(fresh, {
    onProgress: showProgress,
    onUserCamera: () => {
      state.cameraTouched = true;
    },
  });
  capture = createCapture({ sceneCanvas: fresh, recorderCanvas, getAudioStream: () => audio.stream });
  scene.setPhase("start");
  scene.setPaper(state.shopName, dayText());
  scene.resize();
  scene.render();
  fresh.style.visibility = "";
  backdrop.style.backgroundImage = "";
  state.cameraTouched = false;
}

function applySkin(id) {
  state.theme = id;
  document.documentElement.dataset.theme = id;
  audio.setProfile(id);
  storeTheme(id);
}

// Loads and shows theme `id`. Resolves true on success. On failure the previous theme is rebuilt
// and shown again (when there was one), and the promise resolves false.
async function applyTheme(id) {
  const theme = themeById(id);
  const previous = scene ? themeById(state.theme) : null;
  let module;
  try {
    module = await theme.load();
    if (typeof module.createScene !== "function") throw new Error(`Theme "${id}" has no createScene`);
    // Fonts the canvas text of the theme draws with, loaded before anything is drawn.
    await Promise.all(theme.canvasFonts.map((font) => document.fonts.load(font))).catch((error) => {
      // Text still draws with the fallback face; the ritual must not block on a font.
      console.warn("Font loading failed", error);
    });
  } catch (error) {
    console.error(error);
    return false;
  }
  freezeBackdrop();
  releaseScene();
  try {
    await mountScene(module);
  } catch (error) {
    console.error(error);
    if (previous) {
      try {
        await mountScene(await previous.load());
      } catch (again) {
        console.error(again);
        throw again;
      }
    }
    return false;
  }
  applySkin(id);
  return true;
}

let building = false;

// Picking a theme on the intro only changes the skin and the still image behind it; the 3D scene
// is built when the viewer starts, so browsing the themes stays light.
function pickTheme(id) {
  applySkin(id);
  // Fetch the code of the chosen theme ahead of the start; a failure here surfaces at the start.
  themeById(id).load().catch(() => {});
}

// Builds the 3D scene of the chosen theme, then opens the form. Stays on the intro on failure.
async function startRitual() {
  if (building) return;
  building = true;
  const theme = themeById(state.theme);
  setThemeLoading(true);
  showThemeStatus(`Đang dựng cảnh ${theme.label}…`);
  showProgress(0);
  let ok = false;
  try {
    ok = await applyTheme(theme.id);
  } catch {
    showFatal();
    return;
  } finally {
    building = false;
  }
  if (!ok) {
    setThemeLoading(false);
    showToast(`Chưa tải được mẫu ${theme.label}. Bạn thử lại hoặc chọn mẫu khác.`);
    return;
  }
  enterForm();
}

function setThemeLoading(on) {
  const begin = document.getElementById("begin");
  const bar = ui.querySelector(".theme-progress");
  if (begin) begin.disabled = on;
  for (const radio of ui.querySelectorAll('input[name="theme"]')) radio.disabled = on;
  if (bar) bar.hidden = !on;
  if (!on) showThemeStatus("");
}

function showThemeStatus(text) {
  const status = ui.querySelector(".theme-status");
  if (status) status.textContent = text;
}

function showFatal() {
  ui.innerHTML = "";
  fallback.hidden = false;
}

// ---------- screens ----------
// The outline layer and the fill layer of display text; the parent (.lay) stacks them in one grid cell.
function layers(text) {
  const safe = escapeHtml(text);
  return `<span class="st" aria-hidden="true">${safe}</span><span class="fl">${safe}</span>`;
}

function renderIntro() {
  stage.dataset.step = "intro";
  const cards = THEMES.map(
    (theme) => `
      <label class="theme-card">
        <input class="sr-only" type="radio" name="theme" value="${theme.id}" aria-label="Mẫu ${escapeHtml(theme.label)}"${theme.id === state.theme ? " checked" : ""} />
        <span class="theme-frame"><img src="${theme.preview}" alt="" width="480" height="480" draggable="false" /></span>
        <span class="theme-name">${escapeHtml(theme.label)}</span>
      </label>`,
  ).join("");
  ui.innerHTML = `
    <section class="screen" data-screen="intro">
      <h1 class="hero">
        <span class="lay">${layers("Đốt vía")}</span>
        <span class="lay">${layers("online")}</span>
      </h1>
      <div class="spacer"></div>
      <fieldset class="picker">
        <legend class="sr-only">Chọn mẫu cảnh</legend>
        <div class="themes">${cards}</div>
        <p class="theme-status" role="status"></p>
        <div class="theme-progress" role="progressbar" aria-label="Đang tải mẫu cảnh" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" hidden>
          <div class="loading-fill"></div>
        </div>
      </fieldset>
      <button class="btn btn-start" type="button" id="begin">BẮT ĐẦU</button>
    </section>
  `;
  document.getElementById("begin").addEventListener("click", () => {
    if (!audio.start()) syncSoundButton();
    startRitual();
  });
  ui.querySelector(".themes").addEventListener("change", (event) => {
    if (event.target.name === "theme") pickTheme(event.target.value);
  });
}

function renderForm() {
  stage.dataset.step = "play";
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
          <span class="field-label" id="situation-label">Chuyện cần đốt vía hôm nay của shop</span>
          <div class="chips">${chips}</div>
        </div>
        <div>
          <label class="field-label" for="story">Hoặc tự kể chuyện hôm nay</label>
          <input id="story" name="story" type="text" maxlength="${STORY_MAX}" autocomplete="off" enterkeyhint="done" />
        </div>
        <button class="btn" type="button" id="burn-go">Đốt vía</button>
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

  const preview = () => scene?.setPaper(cleanShopName(shopInput.value), dayText());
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
  // Only the button starts the burn: Enter or the keyboard's Done key just closes the keyboard.
  form.addEventListener("submit", (event) => event.preventDefault());
  [shopInput, storyInput].forEach((input) => {
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      input.blur();
    });
    input.addEventListener("focus", () => holdForKeyboard(input));
    input.addEventListener("blur", releaseKeyboard);
  });
  document.getElementById("burn-go").addEventListener("click", () => {
    releaseKeyboard();
    state.shopName = cleanShopName(shopInput.value);
    state.story = cleanLine(storyInput.value, STORY_MAX);
    beginBurn();
  });
  preview();
}

function renderBurn() {
  stage.dataset.step = "play";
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
  stage.dataset.step = "play";
  const oneLine = Array.from(state.shopName).length <= NAME_ONE_LINE_MAX;
  ui.innerHTML = `
    <section class="screen" data-screen="result">
      <div class="bless">
        <h1 class="lay name${oneLine ? " one" : ""}">${layers(state.shopName)}</h1>
        ${RESULT_LINES.map((text) => `<p class="lay plain line">${layers(text)}</p>`).join("")}
        <p class="lay plain small">${layers(RESULT_SMALL)}</p>
      </div>
      <div class="spacer"></div>
      <div class="actions">
        <div class="share">
          <button class="btn alt" type="button" id="save-video">Lưu Video</button>
          <button class="btn" type="button" id="save-image">Lưu Ảnh</button>
          ${canShareFiles() && !savesViaShare() ? '<button class="ghost" type="button" id="share-image">Chia Sẻ</button>' : ""}
        </div>
        <div class="links">
          <button class="again" type="button" id="burn-again">Đốt lại lần nữa</button>
          <button class="again" type="button" id="change-theme">Đổi mẫu</button>
        </div>
      </div>
      <p class="note">${DISCLAIMER}</p>
    </section>
  `;

  document.getElementById("save-video").addEventListener("click", saveVideo);
  document.getElementById("save-image").addEventListener("click", saveImage);
  document.getElementById("share-image")?.addEventListener("click", shareImage);
  document.getElementById("burn-again").addEventListener("click", enterForm);
  document.getElementById("change-theme").addEventListener("click", enterIntro);
  fitShopName();
}

// Sizes the shop name from its measured width so a name of up to NAME_ONE_LINE_MAX characters
// stays on one line, however narrow the screen; the lines under it follow at about half its size.
function fitShopName() {
  const bless = ui.querySelector(".bless");
  const fill = bless?.querySelector(".name .fl");
  if (!fill) return;
  const room = bless.clientWidth - 44;
  const biggest = Math.min(NAME_MAX_PX, Math.max(NAME_MIN_PX, Math.round(bless.clientWidth * 0.12)));
  const oneLine = bless.querySelector(".name").classList.contains("one");
  let size = oneLine ? biggest : Math.round(biggest * 0.8);
  bless.style.setProperty("--nm", `${size}px`);
  if (oneLine && room > 0) {
    const range = document.createRange();
    range.selectNodeContents(fill);
    const wide = range.getBoundingClientRect().width;
    if (wide > room) size = Math.max(NAME_MIN_PX, Math.floor((size * room) / wide));
  }
  bless.style.setProperty("--nm", `${size}px`);
}

// ---------- steps ----------
function overlay(phase) {
  return { phase, shopName: state.shopName, situation: dayText() };
}

function enterIntro() {
  clearTimeout(recordStopTimer);
  if (capture?.isRecording()) capture.stop();
  state.phase = "intro";
  state.cameraTouched = false;
  // The intro shows a still image, so the 3D scene is freed until the next start.
  releaseScene();
  audio.setPhase("form");
  renderIntro();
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
  else if (result === "downloaded") showToast("Đã lưu video vào mục Tải về.");
}

async function resultImage() {
  scene.render();
  capture.frame();
  return capture.saveImage(overlay("result"));
}

async function shareImage() {
  const blob = await resultImage();
  const result = blob ? await shareFile(blob, `dot-via-${Date.now()}.png`) : "unavailable";
  if (result === "unavailable") showToast("Máy này chưa chia sẻ được ảnh. Bạn hãy lưu ảnh.");
}

async function saveImage() {
  const blob = await resultImage();
  if (!blob) {
    showToast("Chưa lưu được ảnh.");
    return;
  }
  const result = await shareOrDownload(blob, `dot-via-${Date.now()}.png`);
  if (result === "shared") showToast("Đã mở chia sẻ ảnh.");
  else if (result === "opened") showToast("Ảnh đã mở. Giữ để lưu vào máy.");
  else if (result === "downloaded") showToast("Đã lưu ảnh vào mục Tải về.");
}

function showProgress(fraction) {
  const bar = ui.querySelector("[role='progressbar']");
  if (!bar) return;
  const percent = Math.round(fraction * 100);
  bar.setAttribute("aria-valuenow", String(percent));
  bar.style.setProperty("--progress", `${percent}%`);
}

// Probes for WebGL on a throwaway canvas and releases the context straight away.
function webglAvailable() {
  const probe = document.createElement("canvas");
  const gl = probe.getContext("webgl2") || probe.getContext("webgl");
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return Boolean(gl);
}

async function boot() {
  try {
    if (!webglAvailable()) throw new Error("no-webgl");
    pickTheme(initialTheme());
    renderIntro();
  } catch (error) {
    showFatal();
    console.error(error);
    return;
  }

  const onResize = () => {
    // While the keyboard is up the stage keeps its size, so the scene and camera stay put.
    if (typing) {
      liftForm();
      return;
    }
    stableHeight = window.innerHeight;
    if (!scene) return;
    scene.resize();
    fitShopName();
    // Keep the sheet framed when the screen turns or the window changes, unless the viewer has
    // taken the camera.
    if ((state.phase === "form" || (state.phase === "burn" && !state.wideStarted)) && !state.cameraTouched) {
      framePaper({ instant: true });
    }
  };
  window.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("resize", onResize);
  window.visualViewport?.addEventListener("scroll", () => typing && liftForm());
  // A late font changes the width of the name.
  document.fonts?.addEventListener("loadingdone", fitShopName);
  document.fonts?.ready.then(fitShopName).catch(() => {});

  const burnMs = reduceMotion ? REDUCED_BURN_MS : BURN_MS;
  let last = performance.now();
  function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.08, (now - last) / 1000 || 1 / 60);
    last = now;
    if (!scene) return; // a theme change is in flight
    const time = now / 1000;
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
  }
  requestAnimationFrame(loop);

  window.__dotVia = {
    get tier() {
      return scene?.quality.tier;
    },
    get fps() {
      return scene?.quality.fps;
    },
    get theme() {
      return state.theme;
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
