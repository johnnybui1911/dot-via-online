import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { uprightPaperGeometry } from "./paper.js";

const W = 0.95;
const H = 1.48;

// Upright and facing +Z: z is flat, u grows with x, v grows with y.
function assertUpright(geometry) {
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - W) < 1e-5 && Math.abs(size.y - H) < 1e-5, `size ${size.x} x ${size.y}`);
  for (let i = 0; i < pos.count; i++) {
    assert.ok(Math.abs(pos.getZ(i)) < 1e-6, "plane is not flat in XY");
    if (Math.abs(pos.getX(i)) > 1e-6) assert.equal(pos.getX(i) > 0, uv.getX(i) > 0.5, "u runs the wrong way");
    if (Math.abs(pos.getY(i)) > 1e-6) assert.equal(pos.getY(i) > 0, uv.getY(i) > 0.5, "v runs the wrong way");
  }
}

const cases = {
  "already upright": (g) => g,
  "lying flat face up (Blender default plane)": (g) => g.rotateX(-Math.PI / 2),
  "lying flat face down": (g) => g.rotateX(Math.PI / 2),
  "lying flat and turned 90 degrees": (g) => g.rotateX(-Math.PI / 2).rotateY(Math.PI / 2),
  "upright but mirrored": (g) => g.rotateY(Math.PI),
  "upright but upside down": (g) => g.rotateZ(Math.PI),
  "upright but on its side": (g) => g.rotateZ(Math.PI / 2),
  "standing in the YZ plane": (g) => g.rotateY(Math.PI / 2),
  "offset from the origin": (g) => g.translate(3, 1, -2),
};

for (const [name, author] of Object.entries(cases)) {
  test(`stands the paper upright when ${name}`, () => {
    assertUpright(uprightPaperGeometry(author(new THREE.PlaneGeometry(W, H, 3, 5))));
  });
}

test("rejects a plane without UVs", () => {
  const geometry = new THREE.PlaneGeometry(W, H);
  geometry.deleteAttribute("uv");
  assert.throws(() => uprightPaperGeometry(geometry), /no UVs/);
});
