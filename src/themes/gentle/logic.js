// Pure helpers of the gentle theme: no DOM, no three.js, so they can be unit tested directly.

const IGNITE_AT = 0.113; // burn progress at which the brazier flares up
const PAPER_FROM = 0.145; // burn progress at which the burn front enters the sheet
const SMOULDER_FIRE = 0.25; // fire level before ignition

// Maps the shell's burn progress (0..1, and a little beyond) to the stages of the burn.
// The fortune shower, the flash and the glow belong to the result phase, which the shell enters
// at the end of the burn and cues its sound from.
export function burnStages(progress) {
  const p = Math.min(1, Math.max(0, progress));
  return {
    fire: p >= IGNITE_AT ? 1 : SMOULDER_FIRE,
    paper: Math.min(1, Math.max(0, (p - PAPER_FROM) / (1 - PAPER_FROM))),
  };
}

// Splits text into lines no wider than maxWidth. measure(text) returns the width at the current
// font. A word wider than a whole line is broken between characters.
export function wrapText(measure, text, maxWidth) {
  const lines = [];
  let current = "";
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    let rest = Array.from(word);
    while (measure(rest.join("")) > maxWidth && rest.length > 1) {
      let n = rest.length - 1;
      while (n > 1 && measure(rest.slice(0, n).join("")) > maxWidth) n--;
      if (current) {
        lines.push(current);
        current = "";
      }
      lines.push(rest.slice(0, n).join(""));
      rest = rest.slice(n);
    }
    const piece = rest.join("");
    const joined = current ? `${current} ${piece}` : piece;
    if (measure(joined) <= maxWidth) {
      current = joined;
    } else {
      if (current) lines.push(current);
      current = piece;
    }
  }
  if (current) lines.push(current);
  return lines;
}

const wordCount = (line) => line.split(" ").length;

// Picks the largest font size that fits. tiers: [maxLines, maxSize, minSize] in order of
// preference (fewer, larger lines first). measureAt(size, text) returns the text width at that size.
// topHeavy keeps shrinking while a wrapped block leaves its first line with fewer words than the next.
export function fitBlock(measureAt, text, maxWidth, tiers, { topHeavy = false } = {}) {
  for (const [maxLines, sizeMax, sizeMin] of tiers) {
    for (let size = sizeMax; size >= sizeMin; size -= 4) {
      const lines = wrapText((s) => measureAt(size, s), text, maxWidth);
      if (lines.length > maxLines) continue;
      if (topHeavy && lines.length > 1 && wordCount(lines[0]) < wordCount(lines[1]) && size - 4 >= sizeMin) continue;
      return { lines, size };
    }
  }
  const [maxLines, , sizeMin] = tiers[tiers.length - 1];
  return { lines: wrapText((s) => measureAt(sizeMin, s), text, maxWidth).slice(0, maxLines), size: sizeMin };
}

const PORTRAIT_FOV = 60;
const LANDSCAPE_FOV = 46;
const LANDSCAPE_WIDE = { position: [0, 3.6, 13.6], target: [0, 3.5, -3] };
const PORTRAIT_HALF_WIDTH = 4.7; // half the width of the shop plane that must stay in frame on a phone
const PORTRAIT_MIN_Z = 13.2;
const PORTRAIT_MAX_Z = 19;

export const fovFor = (aspect) => (aspect < 1 ? PORTRAIT_FOV : LANDSCAPE_FOV);

// The main camera pose. On a portrait screen the camera backs off until the bench on the left and
// the plants on the right stay inside the frame.
export function widePose(aspect) {
  if (aspect >= 1) return LANDSCAPE_WIDE;
  const tanHalf = Math.tan((PORTRAIT_FOV / 2) * (Math.PI / 180));
  const targetZ = -3;
  const distance = PORTRAIT_HALF_WIDTH / (tanHalf * aspect);
  const z = Math.min(PORTRAIT_MAX_Z, Math.max(PORTRAIT_MIN_Z, targetZ + distance));
  return { position: [0, 3.6, z], target: [0, 3.7, targetZ] };
}
