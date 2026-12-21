import { THEME_IDS } from "./theme-ids.js";

// The scene themes, in the order the intro screen lists them. Each theme code-splits into its own
// chunk and is only downloaded when chosen: `load()` resolves to a module that exports
// `createScene(canvas, { onProgress, onUserCamera })`, see the README for the scene interface.
//
// The glob lists the files explicitly and tolerates one that does not exist, so a missing or broken
// theme fails at load time (and the app stays on the previous one) instead of breaking the build.
const themeModules = import.meta.glob(["./themes/lacquer.js", "./themes/gentle.js"]);

function fromFolder(name) {
  return () => {
    const load = themeModules[`./themes/${name}.js`];
    return load ? load() : Promise.reject(new Error(`Theme module "${name}" is not available`));
  };
}

const base = import.meta.env.BASE_URL;

const ENTRIES = [
  {
    id: "lacquer",
    label: "Sơn Mài",
    preview: `${base}themes/lacquer.jpg`,
    load: fromFolder("lacquer"),
    // Faces the canvas text of this theme needs loaded before it is drawn.
    canvasFonts: [
      '900 64px "Playfair Display"',
      '700 34px "Playfair Display"',
      '700 64px "Phudu"',
      '700 34px "Be Vietnam Pro"',
      '600 30px "Be Vietnam Pro"',
      '500 20px "Be Vietnam Pro"',
      '700 64px "Lora"',
      'italic 500 52px "Lora"',
    ],
  },
  {
    id: "courtyard",
    label: "Sân Đình",
    preview: `${base}themes/courtyard.jpg`,
    load: () => import("./scene.js"),
    canvasFonts: [
      '700 64px "Lora"',
      '600 54px "Lora"',
      '800 78px "Be Vietnam Pro"',
      '700 34px "Be Vietnam Pro"',
      '600 40px "Be Vietnam Pro"',
      '500 20px "Be Vietnam Pro"',
    ],
  },
  {
    id: "gentle",
    label: "Nhẹ Nhàng",
    preview: `${base}themes/gentle.jpg`,
    load: fromFolder("gentle"),
    canvasFonts: ['800 64px "Baloo 2"', '700 34px "Baloo 2"', '700 28px "Quicksand"', '600 20px "Quicksand"'],
  },
];

// Same order as THEME_IDS.
export const THEMES = THEME_IDS.map((id) => ENTRIES.find((entry) => entry.id === id));
export const themeById = (id) => THEMES.find((theme) => theme.id === id);
