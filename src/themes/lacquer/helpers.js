// Pure helpers of the lacquer theme: text layout for the petition sheet, the mapping from the
// shell's burn progress to what the world does, and the quality profile. No three.js, no DOM.

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const easeInOut = (x) => {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};

// ---------- petition text ----------

// Splits text into lines no wider than maxWidth at the context's current font. A word wider than a
// whole line is broken between characters. ctx only needs `measureText`.
export function wrapText(ctx, text, maxWidth) {
  const fits = (value) => ctx.measureText(value).width <= maxWidth;
  const lines = [];
  let current = "";
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const chars = Array.from(word);
    let rest = chars;
    while (rest.length > 1 && !fits(rest.join(""))) {
      let n = rest.length - 1;
      while (n > 1 && !fits(rest.slice(0, n).join(""))) n -= 1;
      if (current) {
        lines.push(current);
        current = "";
      }
      lines.push(rest.slice(0, n).join(""));
      rest = rest.slice(n);
    }
    const piece = rest.join("");
    const next = current ? `${current} ${piece}` : piece;
    if (fits(next) || !current) current = next;
    else {
      lines.push(current);
      current = piece;
    }
  }
  if (current) lines.push(current);
  return lines;
}

const wordCount = (line) => line.split(" ").length;

// Picks the largest font size that wraps into few lines. tiers: [maxLines, maxSize, minSize] in
// order of preference (fewer, larger lines first). topHeavy keeps shrinking while a wrapped block
// would leave its first line with fewer words than the second. Leaves ctx.font set to the result.
export function fitBlock(ctx, text, fontFor, maxWidth, tiers, topHeavy = false) {
  for (const [maxLines, sizeMax, sizeMin] of tiers) {
    for (let size = sizeMax; size >= sizeMin; size -= 4) {
      ctx.font = fontFor(size);
      const lines = wrapText(ctx, text, maxWidth);
      if (lines.length > maxLines) continue;
      if (topHeavy && lines.length > 1 && wordCount(lines[0]) < wordCount(lines[1]) && size - 4 >= sizeMin) continue;
      return { lines, size };
    }
  }
  const [maxLines, , sizeMin] = tiers[tiers.length - 1];
  ctx.font = fontFor(sizeMin);
  return { lines: wrapText(ctx, text, maxWidth).slice(0, maxLines), size: sizeMin };
}

// "Ngày 21 tháng 12 năm 2026", in the shop's timezone so the date does not depend on the viewer's.
export function formatSheetDate(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Singapore", day: "numeric", month: "numeric", year: "numeric" })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `Ngày ${parts.day} tháng ${parts.month} năm ${parts.year}`;
}

// ---------- ritual timeline ----------

// Burn progress (0..1.08 from the shell, over about six seconds) at which each beat happens.
export const BEATS = {
  ignite: 0.08, // the fire catches and roars
  paperFrom: 0.12, // the sheet starts to burn from its lower edge
  paperTo: 0.8, // the sheet is ash
  glow: 0.9, // the sky and lamps start to warm, just as the camera settles on the wide view
};

// What the world should be doing for a phase and a burn progress.
export function ritualTargets(phase, progress) {
  if (phase === "result") return { fire: 0.55, glow: 1, paperBurn: 1 };
  if (phase !== "burn") return { fire: 0, glow: 0, paperBurn: 0 };
  return {
    fire: progress >= BEATS.ignite ? 1 : 0.25,
    glow: progress >= BEATS.glow ? 1 : 0,
    paperBurn: clamp01((progress - BEATS.paperFrom) / (BEATS.paperTo - BEATS.paperFrom)),
  };
}

// ---------- quality ----------

// The three tiers of src/quality.js mapped onto this scene's degrade steps: the planar floor
// reflection goes first, then the pixel ratio drops to 1.
export const QUALITY_STEPS = {
  high: { reflection: true, pixelRatio: 2, fireShadowEvery: 2 },
  medium: { reflection: false, pixelRatio: 1.5, fireShadowEvery: 6 },
  low: { reflection: false, pixelRatio: 1, fireShadowEvery: 0 },
};

// Particle counts and buffer sizes: phones and small windows get lighter ones.
export function createProfile(coarse) {
  return {
    reflect: coarse ? 512 : 1024,
    msaa: coarse ? 0 : 4,
    fireShadow: coarse ? 512 : 1024,
    shadowMap: coarse ? 1024 : 2048,
    coins: coarse ? 360 : 560,
    ingots: coarse ? 70 : 110,
    notes: coarse ? 130 : 190,
    leaves: coarse ? 330 : 560,
    embers: coarse ? 160 : 280,
    glints: coarse ? 220 : 380,
  };
}
