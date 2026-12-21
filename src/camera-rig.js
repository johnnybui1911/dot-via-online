import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { smooth } from "./util.js";

// The main angle: the whole courtyard, framed for a portrait phone as well as a desktop.
const WIDE = { position: [0, 3.1, 14], target: [0, 2.1, 0] };
const DEFAULT_GLIDE_SECONDS = 1.4;
const MIN_HEIGHT = 0.3;
const PAPER_FILL = 0.88; // share of the free screen height the sheet should cover
const PAPER_MAX_WIDTH = 0.86; // share of the screen width the sheet may cover
const MIN_DISTANCE = 1.2;

// Camera placement that shows the paper straight on, filling the free band of the screen.
// anchor: paper centre (world), size: { width, height } of the sheet (world units),
// fov in degrees (vertical), fill: share of the band the sheet covers (default PAPER_FILL), region: { top, bottom } of the free band as fractions of the
// screen height measured from the top. The camera looks horizontally along -Z.
export function paperCloseUp({ anchor, size, fov, aspect, region, fill = PAPER_FILL }) {
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov) / 2);
  const top = Math.min(Math.max(region.top, 0), 0.9);
  const bottom = Math.min(Math.max(region.bottom, top + 0.1), 1);
  const span = bottom - top;
  const byHeight = size.height / (fill * span * 2 * tanHalf);
  const byWidth = size.width / (PAPER_MAX_WIDTH * 2 * tanHalf * aspect);
  const distance = Math.max(byHeight, byWidth, MIN_DISTANCE);
  // Normalised device y of the band centre: the paper sits this far above the look-at point.
  const centreNdc = 1 - (top + bottom);
  const lift = centreNdc * distance * tanHalf;
  const target = [anchor.x, anchor.y - lift, anchor.z];
  return { position: [target[0], target[1], target[2] + distance], target };
}

// Orbit camera: drag to rotate, wheel or pinch to zoom, no pan. It only moves on input or when
// the app asks it to glide to a view; any drag or zoom cancels a glide.
// paper: the floating sheet mesh; pivot: the point the sheet circles (the fire origin), so the
// close-up is taken from the front where the sheet faces the camera squarely.
export function createCameraRig(camera, domElement, { reduceMotion, onUserMove = () => {}, paper, pivot }) {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = MIN_DISTANCE;
  controls.maxDistance = 22;
  controls.maxPolarAngle = Math.PI / 2 + 0.06;
  camera.position.fromArray(WIDE.position);
  controls.target.fromArray(WIDE.target);
  controls.update();

  let tween = null;
  const offset = new THREE.Vector3();
  const from = new THREE.Spherical();
  const to = new THREE.Spherical();
  const now = new THREE.Spherical();

  controls.addEventListener("start", () => {
    tween = null;
    onUserMove();
  });

  function paperView(region, fill) {
    paper.geometry.computeBoundingBox();
    const box = paper.geometry.boundingBox.getSize(new THREE.Vector3()).multiply(paper.scale);
    // The sheet keeps a fixed horizontal distance from the pivot on the camera's side.
    const reach = Math.hypot(paper.position.x - pivot.x, paper.position.z - pivot.z);
    return paperCloseUp({
      anchor: { x: pivot.x, y: paper.position.y, z: pivot.z + reach },
      size: { width: box.x, height: box.y },
      fov: camera.fov,
      aspect: camera.aspect,
      region,
      fill,
    });
  }

  // name: "wide" or "paper". options.region (paper only): free screen band, see paperCloseUp.
  // options.fill (paper only): share of the band the sheet covers, to pull the camera back.
  // options.seconds: glide length; options.instant skips the glide.
  function goTo(name, { region = { top: 0, bottom: 1 }, fill, seconds = DEFAULT_GLIDE_SECONDS, instant = false } = {}) {
    const view = name === "paper" ? paperView(region, fill) : WIDE;
    const endTarget = new THREE.Vector3().fromArray(view.target);
    const endPosition = new THREE.Vector3().fromArray(view.position);
    if (reduceMotion || instant) {
      controls.target.copy(endTarget);
      camera.position.copy(endPosition);
      controls.update();
      tween = null;
      return;
    }
    from.setFromVector3(offset.subVectors(camera.position, controls.target));
    to.setFromVector3(offset.subVectors(endPosition, endTarget));
    // Take the short way round.
    let dTheta = to.theta - from.theta;
    dTheta -= Math.round(dTheta / (Math.PI * 2)) * Math.PI * 2;
    tween = { t: 0, seconds, fromTarget: controls.target.clone(), toTarget: endTarget, dTheta };
  }

  function update(dt) {
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.seconds);
      const k = smooth(tween.t);
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
      now.set(
        from.radius + (to.radius - from.radius) * k,
        from.phi + (to.phi - from.phi) * k,
        from.theta + tween.dTheta * k,
      );
      camera.position.setFromSpherical(now).add(controls.target);
      if (tween.t >= 1) tween = null;
    }
    controls.update(dt);
    if (camera.position.y < MIN_HEIGHT) camera.position.y = MIN_HEIGHT;
  }

  return { controls, goTo, update, dispose: () => controls.dispose(), isGliding: () => Boolean(tween) };
}
