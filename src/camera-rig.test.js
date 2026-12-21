import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { paperCloseUp } from "./camera-rig.js";

const SHEET = { width: 0.95, height: 1.48 };
const ANCHOR = { x: 0, y: 2.6, z: 0.35 };

// Projects the sheet's top and bottom edge centres with a real camera placed by paperCloseUp and
// returns them as fractions of the screen height from the top.
function sheetOnScreen({ fov, aspect, region }) {
  const view = paperCloseUp({ anchor: ANCHOR, size: SHEET, fov, aspect, region });
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, 100);
  camera.position.fromArray(view.position);
  camera.lookAt(new THREE.Vector3().fromArray(view.target));
  camera.updateMatrixWorld();
  const toScreen = (dy, dx = 0) => {
    const p = new THREE.Vector3(ANCHOR.x + dx, ANCHOR.y + dy, ANCHOR.z).project(camera);
    return { x: (p.x + 1) / 2, y: (1 - p.y) / 2 };
  };
  return {
    top: toScreen(SHEET.height / 2).y,
    bottom: toScreen(-SHEET.height / 2).y,
    left: toScreen(0, -SHEET.width / 2).x,
    right: toScreen(0, SHEET.width / 2).x,
  };
}

test("portrait phone: the sheet fills and centres in the band above the form", () => {
  const region = { top: 0.05, bottom: 0.5 };
  const s = sheetOnScreen({ fov: 62, aspect: 390 / 844, region });
  assert.ok(s.top >= region.top - 1e-6 && s.bottom <= region.bottom + 1e-6, `sheet ${s.top}..${s.bottom}`);
  assert.ok(s.bottom - s.top > 0.8 * (region.bottom - region.top), "sheet is too small");
  assert.ok(Math.abs((s.top + s.bottom) / 2 - (region.top + region.bottom) / 2) < 0.01, "sheet is not centred");
  assert.ok(s.left > 0 && s.right < 1, "sheet is cut at the sides");
});

test("narrow band: the width limit keeps the whole sheet on screen", () => {
  const s = sheetOnScreen({ fov: 62, aspect: 0.3, region: { top: 0, bottom: 1 } });
  assert.ok(s.left >= 0.06 && s.right <= 0.94, `sheet ${s.left}..${s.right}`);
});

test("desktop: the sheet stays inside the band", () => {
  const region = { top: 0.02, bottom: 0.55 };
  const s = sheetOnScreen({ fov: 50, aspect: 16 / 9, region });
  assert.ok(s.top >= region.top - 1e-6 && s.bottom <= region.bottom + 1e-6, `sheet ${s.top}..${s.bottom}`);
});

test("the camera looks horizontally at the sheet from the front", () => {
  const view = paperCloseUp({ anchor: ANCHOR, size: SHEET, fov: 62, aspect: 0.5, region: { top: 0.1, bottom: 0.5 } });
  assert.equal(view.position[0], ANCHOR.x);
  assert.equal(view.position[1], view.target[1]);
  assert.ok(view.position[2] > ANCHOR.z);
});
