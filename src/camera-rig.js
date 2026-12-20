import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { smooth } from "./util.js";

const CENTRE = [0, 2.1, 0];

export const CAMERA_PRESETS = [
  { label: "Toàn cảnh", position: [0, 3.1, 14], target: CENTRE },
  { label: "Cận lư đồng", position: [2.6, 2.7, 5], target: CENTRE },
  { label: "Sát mặt sân", position: [5.5, 0.7, 9.5], target: [0, 1.2, 0] },
  { label: "Từ trên cao", position: [-10.5, 8.5, 13], target: CENTRE },
  { label: "Từ cổng nhìn ra", position: [1.5, 3.4, -7], target: CENTRE },
];

const TWEEN_SECONDS = 1.4;
const IDLE_BEFORE_DRIFT = 4;
const DRIFT_RAMP = 3;
const DRIFT_AMPLITUDE = 0.25; // radians of azimuth either side
const DRIFT_PERIOD = 40;
const MIN_HEIGHT = 0.3;

// Orbit camera: drag to rotate, wheel or pinch to zoom, no pan. When nobody touches it the
// camera sways slowly left and right; preset buttons glide it to fixed viewpoints.
export function createCameraRig(camera, domElement, { reduceMotion, onUserMove = () => {} }) {
  const controls = new OrbitControls(camera, domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 3.5;
  controls.maxDistance = 22;
  controls.maxPolarAngle = Math.PI / 2 + 0.06;
  camera.position.fromArray(CAMERA_PRESETS[0].position);
  controls.target.fromArray(CAMERA_PRESETS[0].target);
  controls.update();

  let tween = null;
  let interacting = false;
  let idle = 0;
  let driftClock = 0;
  const offset = new THREE.Vector3();
  const from = new THREE.Spherical();
  const to = new THREE.Spherical();
  const now = new THREE.Spherical();

  controls.addEventListener("start", () => {
    interacting = true;
    tween = null;
    idle = 0;
    onUserMove();
  });
  controls.addEventListener("end", () => {
    interacting = false;
    idle = 0;
  });

  function goTo(index) {
    const preset = CAMERA_PRESETS[index];
    if (!preset) return;
    const endTarget = new THREE.Vector3().fromArray(preset.target);
    const endPosition = new THREE.Vector3().fromArray(preset.position);
    idle = 0;
    if (reduceMotion) {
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
    tween = { t: 0, fromTarget: controls.target.clone(), toTarget: endTarget, dTheta };
  }

  function update(dt) {
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / TWEEN_SECONDS);
      const k = smooth(tween.t);
      controls.target.lerpVectors(tween.fromTarget, tween.toTarget, k);
      now.set(
        from.radius + (to.radius - from.radius) * k,
        from.phi + (to.phi - from.phi) * k,
        from.theta + tween.dTheta * k,
      );
      camera.position.setFromSpherical(now).add(controls.target);
      if (tween.t >= 1) tween = null;
    } else if (!reduceMotion && !interacting) {
      idle += dt;
      const ramp = smooth((idle - IDLE_BEFORE_DRIFT) / DRIFT_RAMP);
      if (ramp > 0) {
        driftClock += dt;
        const w = (Math.PI * 2) / DRIFT_PERIOD;
        const dAz = DRIFT_AMPLITUDE * w * Math.cos(w * driftClock) * dt * ramp;
        offset.subVectors(camera.position, controls.target).applyAxisAngle(THREE.Object3D.DEFAULT_UP, dAz);
        camera.position.copy(controls.target).add(offset);
      }
    }
    controls.update(dt);
    if (camera.position.y < MIN_HEIGHT) camera.position.y = MIN_HEIGHT;
  }

  return { controls, goTo, update };
}
