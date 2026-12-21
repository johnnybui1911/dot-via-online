import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { paperCloseUp } from "../../camera-rig.js";
import { smooth } from "../../util.js";
import { widePose } from "./logic.js";
import { PAPER_H, PAPER_W, PAPER_Y0 } from "./sheet.js";

const DEFAULT_GLIDE_SECONDS = 1.4;
const PAPER_CENTRE = { x: 0, y: PAPER_Y0 + PAPER_H / 2, z: 0 };

// Orbit camera with the same contract as the courtyard's rig: drag to rotate, wheel or pinch to
// zoom, no pan. It only moves on input or when the app asks it to glide to a view, and any drag or
// zoom cancels a glide.
export function createGentleCamera(camera, domElement, { reduceMotion, onUserMove = () => {} }) {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.rotateSpeed = 0.7;
  controls.minDistance = 1.2;
  controls.maxDistance = 24;
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;

  let tween = null;
  let view = "wide";
  let touched = false;
  const offset = new THREE.Vector3();
  const from = new THREE.Spherical();
  const to = new THREE.Spherical();
  const now = new THREE.Spherical();

  function setPose({ position, target }) {
    camera.position.fromArray(position);
    controls.target.fromArray(target);
    controls.update();
  }

  const onStart = () => {
    tween = null;
    touched = true;
    onUserMove();
  };
  controls.addEventListener("start", onStart);
  setPose(widePose(camera.aspect));

  function pose(name, region) {
    if (name !== "paper") return widePose(camera.aspect);
    return paperCloseUp({ anchor: PAPER_CENTRE, size: { width: PAPER_W, height: PAPER_H }, fov: camera.fov, aspect: camera.aspect, region });
  }

  // name: "wide" or "paper". options.region (paper only): free screen band as fractions of the
  // screen height. options.seconds: glide length; options.instant skips the glide.
  function goTo(name, { region = { top: 0, bottom: 1 }, seconds = DEFAULT_GLIDE_SECONDS, instant = false } = {}) {
    view = name === "paper" ? "paper" : "wide";
    touched = false;
    const end = pose(view, region);
    const endTarget = new THREE.Vector3().fromArray(end.target);
    const endPosition = new THREE.Vector3().fromArray(end.position);
    if (reduceMotion || instant || seconds <= 0) {
      tween = null;
      controls.target.copy(endTarget);
      camera.position.copy(endPosition);
      controls.update();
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
      now.set(from.radius + (to.radius - from.radius) * k, from.phi + (to.phi - from.phi) * k, from.theta + tween.dTheta * k);
      camera.position.setFromSpherical(now).add(controls.target);
      if (tween.t >= 1) tween = null;
    }
    controls.update(dt);
  }

  // After the screen changes shape the idle main view is re-posed, since its framing depends on the aspect.
  function reframeWide() {
    if (view === "wide" && !touched && !tween) setPose(widePose(camera.aspect));
  }

  return {
    controls,
    goTo,
    update,
    reframeWide,
    view: () => view,
    isGliding: () => Boolean(tween),
    dispose() {
      controls.removeEventListener("start", onStart);
      controls.dispose();
    },
  };
}
