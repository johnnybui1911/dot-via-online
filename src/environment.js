import * as THREE from "three";

const CAPTURE_POINT = new THREE.Vector3(0, 1.4, 3);

function basic(color, scale = 1) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(scale), side: THREE.DoubleSide, fog: false });
}

// Image-based light for metals (coins, ingots, bronze) captured from the actual night rather than
// a studio room: the moonlit sky and clouds, dark hills, the courtyard floor and walls as broad
// shapes, and the lamps and fire as small bright sources. Two captures are made, one before and one
// after the lamps are lit; the scene swaps between them during the transition.
// places: { lamps: Vector3[], redLamps: Vector3[], gateGlow: Vector3, fire: Vector3 }
export function buildEnvironments(renderer, atmosphere, places) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = new THREE.Scene();
  const sky = atmosphere.createEnvironmentSky();
  env.add(sky);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48).rotateX(-Math.PI / 2), basic("#120b08"));
  const walls = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 3.2, 48, 1, true).translate(0, 1.6, 0), basic("#0b0c12"));
  const gate = new THREE.Mesh(new THREE.BoxGeometry(12, 7, 1.6).translate(0, 3.5, -9.5), basic("#0d0d13"));
  env.add(ground, walls, gate);

  const lampMat = basic("#ffb35a");
  const redMat = basic("#ff4a1c");
  const fireMat = basic("#ff7a26");
  const glowMat = basic("#ffb45a");
  const bulb = new THREE.SphereGeometry(0.28, 16, 8);
  for (const p of places.lamps) env.add(new THREE.Mesh(bulb, lampMat).translateX(p.x).translateY(p.y).translateZ(p.z));
  for (const p of places.redLamps) env.add(new THREE.Mesh(bulb, redMat).translateX(p.x).translateY(p.y).translateZ(p.z));
  const fire = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 8), fireMat);
  fire.position.copy(places.fire).y += 0.8;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(3, 4), glowMat);
  glow.position.copy(places.gateGlow);
  env.add(fire, glow);

  function capture({ lamp, red, flame, gateGlow, floor, wall, skyGlow }) {
    sky.setGlow(skyGlow);
    lampMat.color.set("#ffb35a").multiplyScalar(lamp);
    redMat.color.set("#ff4a1c").multiplyScalar(red);
    fireMat.color.set("#ff7a26").multiplyScalar(flame);
    glowMat.color.set("#ffb45a").multiplyScalar(gateGlow);
    ground.material.color.set(floor);
    walls.material.color.set(wall);
    gate.material.color.set(wall);
    return pmrem.fromScene(env, 0.01, 0.1, 200, { size: 256, position: CAPTURE_POINT }).texture;
  }

  const night = capture({ lamp: 0.08, red: 0.1, flame: 0, gateGlow: 0, floor: "#0c0908", wall: "#0b0c12", skyGlow: 0 });
  const gold = capture({ lamp: 14, red: 9, flame: 10, gateGlow: 3, floor: "#6a4020", wall: "#8a6438", skyGlow: 4 });
  sky.setGlow(0);

  pmrem.dispose();
  // Geometry only: the sky material is shared with the visible sky dome.
  env.traverse((o) => o.isMesh && o.geometry.dispose());
  [lampMat, redMat, fireMat, glowMat, ground.material, walls.material, gate.material].forEach((m) => m.dispose());
  return { night, gold };
}
