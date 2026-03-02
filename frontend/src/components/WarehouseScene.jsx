import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';

// ── Procedural HDR environment map for reflections & ambient lighting ──
function createWarehouseEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  // Rich multi-stop gradient for industrial warehouse sky
  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  grad.addColorStop(0.0,  '#0a0e16');  // deep ceiling
  grad.addColorStop(0.15, '#141e2e');  // upper walls
  grad.addColorStop(0.35, '#1a2840');  // mid accent
  grad.addColorStop(0.5,  '#1e293b');  // horizon
  grad.addColorStop(0.7,  '#151c28');  // lower walls
  grad.addColorStop(1.0,  '#0d1218');  // floor reflection
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);
  // Warm ceiling light spots (fluorescent fixtures overhead)
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 24; i++) {
    const rx = 60 + Math.random() * 900;
    const ry = 30 + Math.random() * 180;
    const radius = 25 + Math.random() * 55;
    const g2 = ctx.createRadialGradient(rx, ry, 0, rx, ry, radius);
    g2.addColorStop(0, 'rgba(255,244,214,0.14)');
    g2.addColorStop(0.5, 'rgba(255,230,180,0.06)');
    g2.addColorStop(1, 'rgba(255,220,160,0.0)');
    ctx.fillStyle = g2;
    ctx.beginPath();
    ctx.arc(rx, ry, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  // Cool accent reflections (from machinery/walls)
  for (let i = 0; i < 8; i++) {
    const rx = 100 + Math.random() * 824;
    const ry = 300 + Math.random() * 500;
    const g3 = ctx.createRadialGradient(rx, ry, 0, rx, ry, 40);
    g3.addColorStop(0, 'rgba(100,180,255,0.04)');
    g3.addColorStop(1, 'rgba(60,120,200,0.0)');
    ctx.fillStyle = g3;
    ctx.beginPath();
    ctx.arc(rx, ry, 40, 0, Math.PI * 2);
    ctx.fill();
  }
  // Subtle floor highlight band for ground reflections
  ctx.globalCompositeOperation = 'screen';
  const floorGrad = ctx.createLinearGradient(0, 850, 0, 1024);
  floorGrad.addColorStop(0, 'rgba(200,210,230,0.0)');
  floorGrad.addColorStop(0.5, 'rgba(180,195,220,0.03)');
  floorGrad.addColorStop(1, 'rgba(160,175,200,0.0)');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, 850, 1024, 174);
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const envMap = pmrem.fromEquirectangular(tex).texture;
  tex.dispose();
  pmrem.dispose();
  return envMap;
}

// ── Procedural HDR environment map for daylight (bright sky + sun disc) ──
function createDaylightEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const canvas = document.createElement('canvas');
  canvas.width = 1024; canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  // Bright outdoor sky gradient (zenith → horizon → warm ground)
  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  grad.addColorStop(0.00, '#5da8e0');  // zenith – deep sky blue
  grad.addColorStop(0.30, '#9dcbee');  // upper sky
  grad.addColorStop(0.50, '#c8e4f8');  // horizon haze
  grad.addColorStop(0.65, '#e0eed8');  // ground-sky boundary
  grad.addColorStop(1.00, '#d4c8b0');  // warm earth/ground
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 1024);
  // Sun disc (upper-right quadrant – high noon angle)
  ctx.globalCompositeOperation = 'screen';
  const sunR = ctx.createRadialGradient(780, 70, 0, 780, 70, 130);
  sunR.addColorStop(0.00, 'rgba(255,255,240,0.95)');
  sunR.addColorStop(0.20, 'rgba(255,252,215,0.65)');
  sunR.addColorStop(0.55, 'rgba(255,248,200,0.28)');
  sunR.addColorStop(1.00, 'rgba(255,244,185,0.00)');
  ctx.fillStyle = sunR;
  ctx.beginPath(); ctx.arc(780, 70, 130, 0, Math.PI * 2); ctx.fill();
  // Scattered cloud wisps
  for (let i = 0; i < 10; i++) {
    const rx = 60 + Math.random() * 880;
    const ry = 50 + Math.random() * 280;
    const r  = 55 + Math.random() * 110;
    const cg = ctx.createRadialGradient(rx, ry, 0, rx, ry, r);
    cg.addColorStop(0, 'rgba(255,255,255,0.30)');
    cg.addColorStop(1, 'rgba(255,255,255,0.00)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(rx, ry, r, 0, Math.PI * 2); ctx.fill();
  }
  // Warm ground-bounce highlight band (concrete/floor reflection)
  const gnd = ctx.createLinearGradient(0, 700, 0, 1024);
  gnd.addColorStop(0,   'rgba(255,238,200,0.00)');
  gnd.addColorStop(0.5, 'rgba(255,230,178,0.14)');
  gnd.addColorStop(1,   'rgba(240,215,165,0.08)');
  ctx.fillStyle = gnd;
  ctx.fillRect(0, 700, 1024, 324);
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  const envMap = pmrem.fromEquirectangular(tex).texture;
  tex.dispose();
  pmrem.dispose();
  return envMap;
}

// Forklift lift tuning constants
const FORK_BASE_LIFT = 0.25;          // resting carriage Y
const LIFT_PROXIMITY = 2.5;           // enlarged distance threshold to start lifting
const LIFT_SMOOTH_UP = 0.18;          // smoothing factor while raising
const LIFT_SMOOTH_DOWN = 0.08;        // smoothing factor while lowering
const FORK_CLEARANCE = 0.2;           // subtract from bin top so forks stop slightly below
const MAX_EXTRA_LIFT = 0.0;           // additional headroom if needed
const GLOW_PULSE_SPEED = 2.2;         // radians per second for glow pulse
const GLOW_MIN_OPACITY = 0.15;
const GLOW_MAX_OPACITY = 0.45;
const REQUIRE_AT_TARGET = false;       // force lift based on proximity even if atTarget missing
// Warehouse structural constants
const WAREHOUSE_SIZE = 200;           // matches floor size currently
const WALL_THICKNESS = 1;
const WALL_HEIGHT = 14;
const DOOR_WIDTH = 14;
const DOOR_HEIGHT = 9;
const DOOR_POSITIONS = [-40, 0, 40];  // x positions for three doors along front wall
const RECEIVING_DOOR_POSITIONS = [-60, -20, 20, 60]; // back wall receiving doors
// Forklift motion/animation tuning  (delta-time based – frame-rate independent)
const MOVE_RATE = 8.0;                // position converge rate (units/s exponent for lerp)
const ROTATE_RATE = 10.0;             // yaw converge rate
const LEAN_FACTOR = 0.40;             // how much to lean the body while turning
const LEAN_MAX = 0.24;                // cap for body lean (radians)
const LEAN_RATE = 12.0;               // lean converge rate
const BOB_MAX = 0.06;                 // max vertical bobbing amplitude
const BOB_SPEED = 8.0;                // bob speed multiplier
const BEACON_PULSE_SPEED = 6.0;       // beacon blink speed
const SUSPENSION_AMP = 0.025;         // suspension oscillation amplitude
const SUSPENSION_FREQ = 3.5;          // suspension Hz
const ACCEL_SMOOTH = 4.0;             // speed ramp up rate (units/s²)
const DECEL_SMOOTH = 6.0;             // speed ramp down rate
const WHEEL_RADIUS = 0.45;            // for rotation calc
// helper: delta-time safe lerp factor  1-e^(-rate*dt)
const dtLerp = (rate, dt) => 1 - Math.exp(-rate * dt);

// ── Robotic Arm Assembly Line (State-Machine) ──────────────────────────
function hermite01(t) { return t * t * (3 - 2 * t); }
function lerpVal(a, b, t) { return a + (b - a) * t; }

// Arm state enum
const AS = { IDLE: 0, REACHING: 1, GRABBING: 2, LIFTING: 3, WORKING: 4, LOWERING: 5, RELEASING: 6, RETRACTING: 7 };

// Target pose per state { tY: turretY, sX: shoulderX, eX: elbowX, wZ: wristZ, g: grip 0=closed 1=open }
const ARM_POSE = [
  /* IDLE       */ { tY: 0.0, sX:-0.10, eX:-0.25, wZ: 0.0, g: 1.0 },
  /* REACHING   */ { tY:-0.5, sX: 0.40, eX:-1.10, wZ: 0.0, g: 1.0 },
  /* GRABBING   */ { tY:-0.5, sX: 0.40, eX:-1.10, wZ: 0.0, g: 0.0 },
  /* LIFTING    */ { tY: 0.0, sX:-0.15, eX:-0.35, wZ: 0.1, g: 0.0 },
  /* WORKING    */ { tY: 0.3, sX:-0.05, eX:-0.25, wZ:-0.1, g: 0.0 },
  /* LOWERING   */ { tY: 0.5, sX: 0.35, eX:-1.05, wZ: 0.0, g: 0.0 },
  /* RELEASING  */ { tY: 0.5, sX: 0.35, eX:-1.05, wZ: 0.0, g: 1.0 },
  /* RETRACTING */ { tY: 0.0, sX:-0.10, eX:-0.25, wZ: 0.0, g: 1.0 },
];

// Duration of each state (seconds); IDLE = infinite (event-driven)
const ARM_DUR = [Infinity, 1.3, 0.6, 1.0, 2.5, 1.2, 0.5, 0.9];

// Automatic successor state
const ARM_NEXT = [AS.IDLE, AS.GRABBING, AS.LIFTING, AS.WORKING, AS.LOWERING, AS.RELEASING, AS.RETRACTING, AS.IDLE];

function armSetState(arm, newState) {
  arm.prevPose = {
    tY: arm.turretPivot.rotation.y,
    sX: arm.shoulderPivot.rotation.x,
    eX: arm.elbowPivot.rotation.x,
    wZ: arm.wristPivot.rotation.z,
    g: Math.max(0, Math.min(1, (arm.fingerL.rotation.z - 0.05) / 0.22)),
  };
  arm.state = newState;
  arm.stateTimer = 0;
  arm.targetPose = { ...ARM_POSE[newState] };
}

function armApplyPose(arm, frac) {
  const s = hermite01(Math.max(0, Math.min(1, frac)));
  const a = arm.prevPose, b = arm.targetPose;
  arm.turretPivot.rotation.y   = lerpVal(a.tY, b.tY, s);
  arm.shoulderPivot.rotation.x = lerpVal(a.sX, b.sX, s);
  arm.elbowPivot.rotation.x    = lerpVal(a.eX, b.eX, s);
  arm.wristPivot.rotation.z    = lerpVal(a.wZ, b.wZ, s);
  const grip = lerpVal(a.g, b.g, s);
  arm.fingerL.rotation.z =  0.05 + grip * 0.22;
  arm.fingerR.rotation.z = -0.05 - grip * 0.22;
}

function createRoboticArm(scene, x, z, hue) {
  const armGroup = new THREE.Group();
  armGroup.position.set(x, 0, z);

  const baseMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.85, roughness: 0.25 });
  const jointMat = new THREE.MeshStandardMaterial({ color: hue, metalness: 0.7, roughness: 0.3, emissive: hue, emissiveIntensity: 0.15 });
  const segmentMat = new THREE.MeshStandardMaterial({ color: 0xe0e0e0, metalness: 0.75, roughness: 0.3 });
  const gripperMat = new THREE.MeshStandardMaterial({ color: 0x444444, metalness: 0.9, roughness: 0.2 });
  const sparkMat = new THREE.MeshStandardMaterial({ color: 0xffcc00, emissive: 0xffaa00, emissiveIntensity: 2.0, transparent: true, opacity: 0.9 });

  // Base pedestal
  const baseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 0.6, 16), baseMat);
  baseMesh.position.y = 0.3; baseMesh.castShadow = true;
  armGroup.add(baseMesh);
  // Accent ring
  const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.06, 8, 24), jointMat);
  ringMesh.rotation.x = Math.PI / 2; ringMesh.position.y = 0.6;
  armGroup.add(ringMesh);
  // Status LED ring
  const ledMat = new THREE.MeshStandardMaterial({ color: 0x00ff88, emissive: 0x00ff88, emissiveIntensity: 0.8, transparent: true, opacity: 0.8 });
  const ledRing = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.03, 6, 24), ledMat);
  ledRing.rotation.x = Math.PI / 2; ledRing.position.y = 0.62;
  armGroup.add(ledRing);

  // Turret
  const turretPivot = new THREE.Group(); turretPivot.position.y = 0.6;
  armGroup.add(turretPivot);
  const turretMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 0.5, 12), jointMat);
  turretMesh.position.y = 0.25; turretMesh.castShadow = true;
  turretPivot.add(turretMesh);

  // Shoulder
  const shoulderPivot = new THREE.Group(); shoulderPivot.position.y = 0.5;
  turretPivot.add(shoulderPivot);
  shoulderPivot.add(new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 12), jointMat));
  const upperArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.8, 0.22), segmentMat);
  upperArm.position.y = 1.4; upperArm.castShadow = true;
  shoulderPivot.add(upperArm);
  // Hydraulic cylinder
  const hydro = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), baseMat);
  hydro.position.set(0.18, 1.3, 0); shoulderPivot.add(hydro);

  // Elbow
  const elbowPivot = new THREE.Group(); elbowPivot.position.y = 2.8;
  shoulderPivot.add(elbowPivot);
  elbowPivot.add(new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), jointMat));
  const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 0.18), segmentMat);
  forearm.position.y = 1.1; forearm.castShadow = true;
  elbowPivot.add(forearm);

  // Wrist
  const wristPivot = new THREE.Group(); wristPivot.position.y = 2.2;
  elbowPivot.add(wristPivot);
  wristPivot.add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), jointMat));

  // Effector
  const effectorGroup = new THREE.Group(); effectorGroup.position.y = 0.2;
  wristPivot.add(effectorGroup);
  const gripBody = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.12), gripperMat);
  gripBody.position.y = 0.25; effectorGroup.add(gripBody);
  const fingerGeo = new THREE.BoxGeometry(0.06, 0.35, 0.04);
  const fingerL = new THREE.Mesh(fingerGeo, gripperMat);
  fingerL.position.set(-0.12, 0.6, 0);
  effectorGroup.add(fingerL);
  const fingerR = new THREE.Mesh(fingerGeo, gripperMat);
  fingerR.position.set(0.12, 0.6, 0);
  effectorGroup.add(fingerR);
  // Weld spark
  const sparkMesh = new THREE.Mesh(new THREE.SphereGeometry(0.08, 6, 6), sparkMat);
  sparkMesh.position.y = 0.8; effectorGroup.add(sparkMesh);
  const sparkLight = new THREE.PointLight(0xffaa00, 0.4, 4, 2);
  sparkLight.position.copy(sparkMesh.position); effectorGroup.add(sparkLight);

  scene.add(armGroup);

  return {
    group: armGroup, turretPivot, shoulderPivot, elbowPivot, wristPivot,
    effectorGroup, sparkMesh, sparkLight, fingerL, fingerR, ledMat,
    // Runtime state for state-machine
    state: AS.IDLE, stateTimer: 0,
    prevPose: { ...ARM_POSE[AS.IDLE] },
    targetPose: { ...ARM_POSE[AS.IDLE] },
    holding: null, pickupPos: null, dropPos: null,
    _materials: [baseMat, jointMat, segmentMat, gripperMat, sparkMat, ledMat],
  };
}

// Build the conveyor table between arm stations
function createConveyorTable(scene, cx, cz, length) {
  const group = new THREE.Group();
  const tableMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, metalness: 0.6, roughness: 0.35 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x666666, metalness: 0.7, roughness: 0.3 });
  const rollerMat = new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.5, roughness: 0.4 });
  // Table surface
  const table = new THREE.Mesh(new THREE.BoxGeometry(length + 2, 0.15, 2.0), tableMat);
  table.position.set(cx, 0.85, cz); table.castShadow = true; table.receiveShadow = true;
  group.add(table);
  // Side rails
  for (const s of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(length + 2, 0.25, 0.08), railMat);
    rail.position.set(cx, 0.98, cz + s * 0.96); rail.castShadow = true;
    group.add(rail);
  }
  // Legs
  for (const xo of [-length / 2, 0, length / 2]) {
    for (const zo of [-0.8, 0.8]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.85, 0.15), tableMat);
      leg.position.set(cx + xo, 0.425, cz + zo); leg.castShadow = true;
      group.add(leg);
    }
  }
  // Rollers across the table
  const rollerCount = Math.floor(length / 0.6);
  for (let i = 0; i < rollerCount; i++) {
    const rx = cx - length / 2 + 0.6 + i * (length / rollerCount);
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.7, 8), rollerMat);
    roller.rotation.x = Math.PI / 2;
    roller.position.set(rx, 0.88, cz);
    group.add(roller);
  }
  scene.add(group);
  return { group, _materials: [tableMat, railMat, rollerMat] };
}

// Workpiece shapes/colors for variety
// ── Push Cart Builder ────────────────────────────────────────────────
function createPushCart(scene, x, z, label, cartColor = 0x3366aa) {
  const cart = new THREE.Group();
  cart.position.set(x, 0, z);

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x555555, metalness: 0.7, roughness: 0.35 });
  const bedMat   = new THREE.MeshStandardMaterial({ color: cartColor, metalness: 0.4, roughness: 0.5 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x222222, metalness: 0.3, roughness: 0.6 });
  const handleMat= new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.6, roughness: 0.3 });

  // Flat bed (platform)
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.12, 1.2), bedMat);
  bed.position.y = 0.55; bed.castShadow = true; bed.receiveShadow = true;
  cart.add(bed);

  // Low side rails (3 sides — open on handle end)
  const railGeo = new THREE.BoxGeometry(0.06, 0.35, 1.2);
  const railFront = new THREE.Mesh(railGeo, frameMat);
  railFront.position.set(-1.0, 0.78, 0); railFront.castShadow = true;
  cart.add(railFront);
  const railSideGeoL = new THREE.BoxGeometry(2.0, 0.35, 0.06);
  const railL = new THREE.Mesh(railSideGeoL, frameMat);
  railL.position.set(0, 0.78, -0.6); railL.castShadow = true;
  cart.add(railL);
  const railR = new THREE.Mesh(railSideGeoL.clone(), frameMat);
  railR.position.set(0, 0.78, 0.6); railR.castShadow = true;
  cart.add(railR);

  // 4 wheels (casters)
  const wheelGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.08, 10);
  const wheelPositions = [
    [-0.7, 0.15, -0.45], [-0.7, 0.15, 0.45],
    [ 0.7, 0.15, -0.45], [ 0.7, 0.15, 0.45],
  ];
  wheelPositions.forEach(([wx, wy, wz]) => {
    const wheel = new THREE.Mesh(wheelGeo, wheelMat);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(wx, wy, wz); wheel.castShadow = true;
    cart.add(wheel);
    // Caster fork
    const fork = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.25, 0.04), frameMat);
    fork.position.set(wx, 0.35, wz);
    cart.add(fork);
  });

  // Handle (push bar at back end)
  const hBar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.1, 8), handleMat);
  hBar.position.set(1.0, 1.3, 0); hBar.castShadow = true;
  cart.add(hBar);
  // Handle uprights
  for (const sz of [-0.45, 0.45]) {
    const upright = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 6), handleMat);
    upright.position.set(1.0, 0.93, sz); upright.castShadow = true;
    cart.add(upright);
  }

  // A few boxes/items sitting on the cart bed
  const itemMat = new THREE.MeshStandardMaterial({ color: 0xddbb77, metalness: 0.2, roughness: 0.6 });
  const box1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.45), itemMat);
  box1.position.set(-0.3, 0.82, -0.15); box1.castShadow = true;
  cart.add(box1);
  const box2 = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.35, 0.4), 
    new THREE.MeshStandardMaterial({ color: 0x88aa66, metalness: 0.2, roughness: 0.6 }));
  box2.position.set(0.25, 0.8, 0.2); box2.castShadow = true;
  cart.add(box2);

  // Label sprite floating above cart
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const fs = 64;
  ctx.font = `bold ${fs}px Arial`;
  const tw = ctx.measureText(label).width;
  canvas.width = tw + 40; canvas.height = fs + 24;
  ctx.font = `bold ${fs}px Arial`;
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'top';
  ctx.fillText(label, 18, 10);
  const tex = new THREE.CanvasTexture(canvas);
  const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
  const sprite = new THREE.Sprite(sprMat);
  sprite.scale.set(4.0, 1.4, 1);
  sprite.position.set(0, 2.2, 0);
  sprite.renderOrder = 4;
  cart.add(sprite);

  scene.add(cart);
  return { group: cart, _materials: [frameMat, bedMat, wheelMat, handleMat, itemMat, box2.material] };
}

// ── Golf Cart Patrol Waypoints ──────────────────────────────────────────────
// Each cart gets a patrol loop (array of {x,z} waypoints).  Speed in units/sec.
const GC_PATROL_SPEED = 6.0;       // world units per second
const GC_TURN_RATE   = 4.0;        // radians per second (smooth heading)
const GC_PAUSE_TIME  = 2.0;        // seconds to pause at each waypoint
const GC_PATROLS = [
  // GC-01: patrols the central east-west corridor (z ≈ -3, left lane)
  [
    { x: -4, z: -3 }, { x: -40, z: -3 }, { x: -70, z: -3 },
    { x: -70, z: -14 }, { x: -40, z: -14 }, { x: 0, z: -14 },
    { x: 30, z: -14 }, { x: 30, z: -3 }, { x: 60, z: -3 },
    { x: 60, z: -14 }, { x: 30, z: -14 }, { x: 0, z: -3 },
  ],
  // GC-02: patrols the central east-west corridor (z ≈ 3, right lane)
  [
    { x: 4, z: 3 }, { x: 40, z: 3 }, { x: 70, z: 3 },
    { x: 70, z: 14 }, { x: 40, z: 14 }, { x: 0, z: 14 },
    { x: -30, z: 14 }, { x: -30, z: 3 }, { x: -60, z: 3 },
    { x: -60, z: 14 }, { x: -30, z: 14 }, { x: 0, z: 3 },
  ],
];

// ── Highly-Visible Golf Cart Builder ───────────────────────────────────────
function createGolfCart(scene, x, z, bodyColor = 0x2266aa, label = '') {
  const S = 1.6;  // scale factor for overall visibility
  const gc = new THREE.Group();
  gc.position.set(x, 0, z);
  gc.name = `GolfCart_${label}`;
  gc.userData.isGolfCart = true;
  gc.userData.gcLabel = label;

  const mats = [];

  // Emissive body color derived from bodyColor for glow
  const baseCol = new THREE.Color(bodyColor);
  const emissiveCol = baseCol.clone().multiplyScalar(0.35);

  // ── Ground ring (glowing disc beneath cart for easy spotting) ───────────
  const groundRingGeo = new THREE.RingGeometry(2.0 * S, 2.8 * S, 32);
  const groundRingMat = new THREE.MeshStandardMaterial({
    color: bodyColor, emissive: bodyColor, emissiveIntensity: 0.6,
    transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false
  });
  mats.push(groundRingMat);
  const groundRing = new THREE.Mesh(groundRingGeo, groundRingMat);
  groundRing.rotation.x = -Math.PI / 2;
  groundRing.position.set(0, 0.02, 0);
  gc.add(groundRing);
  gc.userData._groundRing = groundRing;

  // ── Body / Chassis ──────────────────────────────────────────────────────
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor, roughness: 0.3, metalness: 0.3,
    emissive: emissiveCol, emissiveIntensity: 0.4, envMapIntensity: 1.2
  });
  mats.push(bodyMat);
  // Lower chassis pan
  const chassisGeo = new THREE.BoxGeometry(2.6 * S, 0.3 * S, 4.4 * S);
  const chassis = new THREE.Mesh(chassisGeo, bodyMat);
  chassis.position.set(0, 0.50 * S, 0);
  chassis.castShadow = true;
  gc.add(chassis);

  // Body shell – hood + sides
  const shellGeo = new THREE.BoxGeometry(2.4 * S, 1.1 * S, 2.2 * S);
  const shell = new THREE.Mesh(shellGeo, bodyMat);
  shell.position.set(0, 1.15 * S, -0.9 * S);
  shell.castShadow = true;
  gc.add(shell);

  // Hood slope (front wedge)
  const hoodGeo = new THREE.BoxGeometry(2.2 * S, 0.45 * S, 1.1 * S);
  const hood = new THREE.Mesh(hoodGeo, bodyMat);
  hood.position.set(0, 0.9 * S, -2.0 * S);
  hood.rotation.x = -0.25;
  hood.castShadow = true;
  gc.add(hood);

  // Fenders (front wheel arches)
  const fenderMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.55, metalness: 0.15, emissive: 0x111111, emissiveIntensity: 0.1 });
  mats.push(fenderMat);
  [-1, 1].forEach(side => {
    const fender = new THREE.Mesh(new THREE.BoxGeometry(0.4 * S, 0.4 * S, 1.2 * S), fenderMat);
    fender.position.set(side * 1.15 * S, 0.70 * S, -1.7 * S);
    gc.add(fender);
  });

  // ── Rear Cargo Bed ──────────────────────────────────────────────────────
  const bedMat = new THREE.MeshStandardMaterial({ color: 0x333333, roughness: 0.6, emissive: 0x111111, emissiveIntensity: 0.1 });
  mats.push(bedMat);
  const bedFloor = new THREE.Mesh(new THREE.BoxGeometry(2.2 * S, 0.12 * S, 1.6 * S), bedMat);
  bedFloor.position.set(0, 0.70 * S, 1.3 * S);
  gc.add(bedFloor);
  // Side rails
  [-1, 1].forEach(side => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1 * S, 0.4 * S, 1.6 * S), bedMat);
    rail.position.set(side * 1.05 * S, 0.95 * S, 1.3 * S);
    gc.add(rail);
  });
  // Tail gate
  const tailgate = new THREE.Mesh(new THREE.BoxGeometry(2.2 * S, 0.4 * S, 0.1 * S), bedMat);
  tailgate.position.set(0, 0.95 * S, 2.05 * S);
  gc.add(tailgate);

  // ── Wheels (4) with hubs ────────────────────────────────────────────────
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.85 });
  const hubMat  = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.15, metalness: 0.85, emissive: 0x444444, emissiveIntensity: 0.2 });
  mats.push(tireMat, hubMat);
  const wR = 0.45 * S;
  const wheelPositions = [
    [-1.15 * S, wR - 0.06, -1.5 * S], [1.15 * S, wR - 0.06, -1.5 * S],
    [-1.15 * S, wR - 0.06,  1.3 * S], [1.15 * S, wR - 0.06,  1.3 * S],
  ];
  wheelPositions.forEach(([wx, wy, wz]) => {
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(wR, wR, 0.28 * S, 18), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(wx, wy, wz);
    tire.castShadow = true;
    gc.add(tire);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * S, 0.18 * S, 0.30 * S, 14), hubMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.set(wx + (wx > 0 ? 0.03 : -0.03), wy, wz);
    gc.add(hub);
  });

  // ── Seat ────────────────────────────────────────────────────────────────
  const seatMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.55 });
  mats.push(seatMat);
  const cushion = new THREE.Mesh(new THREE.BoxGeometry(2.0 * S, 0.22 * S, 0.9 * S), seatMat);
  cushion.position.set(0, 1.25 * S, 0.25 * S);
  gc.add(cushion);
  const backrest = new THREE.Mesh(new THREE.BoxGeometry(2.0 * S, 0.75 * S, 0.14 * S), seatMat);
  backrest.position.set(0, 1.7 * S, 0.65 * S);
  gc.add(backrest);

  // ── Steering Column + Wheel ─────────────────────────────────────────────
  const steerMat = new THREE.MeshStandardMaterial({ color: 0x444444, roughness: 0.35, metalness: 0.35 });
  mats.push(steerMat);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * S, 0.05 * S, 0.95 * S, 8), steerMat);
  col.position.set(-0.45 * S, 1.5 * S, -0.35 * S);
  col.rotation.x = -0.45;
  gc.add(col);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22 * S, 0.03 * S, 8, 22), steerMat);
  ring.position.set(-0.45 * S, 1.85 * S, -0.55 * S);
  ring.rotation.x = -0.45;
  gc.add(ring);

  // ── Roof / Canopy ──────────────────────────────────────────────────────
  const roofMat = new THREE.MeshStandardMaterial({
    color: bodyColor, roughness: 0.25, metalness: 0.25,
    emissive: emissiveCol, emissiveIntensity: 0.3
  });
  mats.push(roofMat);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.6 * S, 0.1 * S, 3.4 * S), roofMat);
  roof.position.set(0, 3.2 * S, -0.2 * S);
  roof.castShadow = true;
  gc.add(roof);

  // Roof edge trim (bright chrome)
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.15, metalness: 0.7, emissive: 0x333333, emissiveIntensity: 0.15 });
  mats.push(trimMat);
  gc.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(2.6 * S, 0.07 * S, 0.07 * S), trimMat), { position: new THREE.Vector3(0, 3.2 * S, -1.85 * S) }));
  gc.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(2.6 * S, 0.07 * S, 0.07 * S), trimMat), { position: new THREE.Vector3(0, 3.2 * S, 1.45 * S) }));

  // Support posts (4 vertical)
  const postMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.25, metalness: 0.65, emissive: 0x222222, emissiveIntensity: 0.1 });
  mats.push(postMat);
  const postH = 1.6 * S;
  const postPositions = [
    [-1.15 * S, -1.4 * S], [1.15 * S, -1.4 * S],
    [-1.15 * S,  1.0 * S], [1.15 * S,  1.0 * S],
  ];
  postPositions.forEach(([px, pz]) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * S, 0.05 * S, postH, 8), postMat);
    post.position.set(px, 3.2 * S - postH / 2, pz);
    gc.add(post);
  });

  // ── Windshield (transparent, slight blue tint) ─────────────────────────
  const windMat = new THREE.MeshStandardMaterial({
    color: 0xaaddff, transparent: true, opacity: 0.3,
    roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide,
  });
  mats.push(windMat);
  const wind = new THREE.Mesh(new THREE.PlaneGeometry(2.3 * S, 1.5 * S), windMat);
  wind.position.set(0, 2.35 * S, -1.4 * S);
  wind.rotation.x = -0.15;
  gc.add(wind);

  // ── Headlights (bright emissive, larger) ───────────────────────────────
  const lightMat = new THREE.MeshStandardMaterial({
    color: 0xffffdd, emissive: 0xffffaa, emissiveIntensity: 1.2, roughness: 0.15
  });
  mats.push(lightMat);
  [-0.75, 0.75].forEach(lx => {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.16 * S, 12, 12), lightMat);
    hl.position.set(lx * S, 0.95 * S, -2.35 * S);
    gc.add(hl);
  });
  // Headlight glow cones
  const hlGlowMat = new THREE.MeshBasicMaterial({
    color: 0xffff88, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false
  });
  mats.push(hlGlowMat);
  [-0.75, 0.75].forEach(lx => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.6 * S, 2.0 * S, 12, 1, true), hlGlowMat);
    cone.position.set(lx * S, 0.95 * S, -3.4 * S);
    cone.rotation.x = Math.PI / 2;
    gc.add(cone);
  });

  // ── Tail lights (bright red emissive) ──────────────────────────────────
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff3333, emissive: 0xff1111, emissiveIntensity: 0.8, roughness: 0.25 });
  mats.push(tailMat);
  [-0.75, 0.75].forEach(lx => {
    const tl = new THREE.Mesh(new THREE.SphereGeometry(0.12 * S, 10, 10), tailMat);
    tl.position.set(lx * S, 0.95 * S, 2.15 * S);
    gc.add(tl);
  });

  // ── Dashboard ──────────────────────────────────────────────────────────
  const dashMat = new THREE.MeshStandardMaterial({ color: 0x252525, roughness: 0.45, emissive: 0x111111, emissiveIntensity: 0.05 });
  mats.push(dashMat);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.0 * S, 0.38 * S, 0.16 * S), dashMat);
  dash.position.set(0, 1.45 * S, -0.5 * S);
  gc.add(dash);

  // ── Floor / Foot Rest ──────────────────────────────────────────────────
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.75 });
  mats.push(floorMat);
  const footRest = new THREE.Mesh(new THREE.BoxGeometry(2.0 * S, 0.07 * S, 1.0 * S), floorMat);
  footRest.position.set(0, 0.65 * S, -0.25 * S);
  gc.add(footRest);

  // ── Roof Beacon (flashing amber, highly emissive) ──────────────────────
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff8800, emissive: 0xff6600, emissiveIntensity: 1.0,
    roughness: 0.3, metalness: 0.2, transparent: true, opacity: 0.9
  });
  mats.push(beaconMat);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22 * S, 14, 14), beaconMat);
  beacon.position.set(0, 3.35 * S, -0.2 * S);
  gc.add(beacon);
  gc.userData._beacon = beacon;
  gc.userData._beaconMat = beaconMat;

  // ── Undercarriage glow strip ───────────────────────────────────────────
  const underGlowMat = new THREE.MeshBasicMaterial({
    color: bodyColor, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false
  });
  mats.push(underGlowMat);
  const underGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.4 * S, 4.0 * S), underGlowMat);
  underGlow.rotation.x = -Math.PI / 2;
  underGlow.position.set(0, 0.04, 0);
  gc.add(underGlow);

  // ── Label sprite (larger, higher, brighter) + status line ──────────────
  if (label) {
    const _buildLabelTex = (statusText) => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const fs = 72;
      const fs2 = 44;
      ctx.font = `bold ${fs}px Arial`;
      const tw = ctx.measureText(label).width;
      ctx.font = `bold ${fs2}px Arial`;
      const sw = ctx.measureText(statusText || '').width;
      const maxW = Math.max(tw, sw);
      canvas.width = maxW + 50; canvas.height = fs + fs2 + 40;
      ctx.font = `bold ${fs}px Arial`;
      ctx.fillStyle = 'rgba(0,20,50,0.85)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = '#44ccff';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
      ctx.fillStyle = '#66eeff';
      ctx.textBaseline = 'top';
      ctx.fillText(label, 20, 10);
      // Status line
      if (statusText) {
        ctx.font = `bold ${fs2}px Arial`;
        ctx.fillStyle = '#bbffbb';
        ctx.fillText(statusText, 20, fs + 16);
      }
      return new THREE.CanvasTexture(canvas);
    };
    const tex = _buildLabelTex('Patrolling');
    const spMat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
    mats.push(spMat);
    const sprite = new THREE.Sprite(spMat);
    const aspect = tex.image.width / tex.image.height;
    sprite.scale.set(aspect * 2.4, 2.4, 1);
    sprite.position.set(0, 4.5 * S, 0);
    sprite.renderOrder = 5;
    gc.add(sprite);
    // Store updater on group so animation loop can change status text
    gc.userData._labelSprite = sprite;
    gc.userData._labelSpriteMat = spMat;
    gc.userData._buildLabelTex = _buildLabelTex;
    gc.userData._lastStatus = 'Patrolling';
  }

  // ── Point light attached to cart for local illumination ────────────────
  const cartLight = new THREE.PointLight(bodyColor, 2.5, 18, 1.5);
  cartLight.position.set(0, 2.0 * S, 0);
  gc.add(cartLight);

  scene.add(gc);
  return { group: gc, _materials: mats };
}

// ── Product Storage Frame Builder (open-rack structure like Hanel) ──────────
function createStorageFrame(scene, x, z, label, opts = {}) {
  const {
    width  = 8,
    depth  = 4,
    levels = 4,
    levelH = 2.8,
    frameColor = 0x2277aa,
    shelfColor = 0x334455,
    rotY = 0,
  } = opts;

  const totalH = levels * levelH;
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = rotY;
  group.name = `StorageFrame_${label}`;

  const allMats = [];

  // Semi-transparent outer shell (optional — very faint wireframe look)
  const shellMat = new THREE.MeshStandardMaterial({
    color: frameColor, metalness: 0.45, roughness: 0.35,
    transparent: true, opacity: 0.1, side: THREE.DoubleSide
  });
  allMats.push(shellMat);
  const shell = new THREE.Mesh(new THREE.BoxGeometry(width, totalH, depth), shellMat);
  shell.position.y = totalH / 2;
  shell.receiveShadow = true;
  group.add(shell);

  // Vertical corner pillars (steel uprights)
  const pillarMat = new THREE.MeshStandardMaterial({
    color: frameColor, metalness: 0.6, roughness: 0.3,
    emissive: new THREE.Color(frameColor).multiplyScalar(0.15),
    emissiveIntensity: 0.3
  });
  allMats.push(pillarMat);
  const pillarGeo = new THREE.BoxGeometry(0.25, totalH, 0.25);
  const hw = width / 2, hd = depth / 2;
  [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]].forEach(([px, pz]) => {
    const p = new THREE.Mesh(pillarGeo, pillarMat);
    p.position.set(px, totalH / 2, pz);
    p.castShadow = true;
    group.add(p);
  });

  // Horizontal cross braces (front & back, every other level)
  const braceMat = new THREE.MeshStandardMaterial({ color: 0x445566, metalness: 0.5, roughness: 0.4 });
  allMats.push(braceMat);
  for (let lv = 1; lv <= levels; lv += 2) {
    const y = lv * levelH;
    for (const sz of [-hd, hd]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(width, 0.12, 0.12), braceMat);
      brace.position.set(0, y - levelH / 2, sz);
      group.add(brace);
    }
  }

  // Shelf plates at each level
  const shelfMat = new THREE.MeshStandardMaterial({ color: shelfColor, metalness: 0.35, roughness: 0.55 });
  allMats.push(shelfMat);
  for (let lv = 0; lv <= levels; lv++) {
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(width - 0.3, 0.12, depth - 0.3),
      shelfMat
    );
    plate.position.y = lv * levelH;
    plate.receiveShadow = true;
    group.add(plate);
  }

  // Product boxes on each shelf (random fill)
  const boxColors = [0xddbb77, 0x88aa66, 0xbb6644, 0x6688bb, 0xaa8855, 0x77aaaa];
  const boxMats = boxColors.map(c => {
    const m = new THREE.MeshStandardMaterial({ color: c, metalness: 0.2, roughness: 0.6 });
    allMats.push(m);
    return m;
  });
  for (let lv = 0; lv < levels; lv++) {
    const baseY = lv * levelH + 0.12;
    const slotsX = Math.floor((width - 1) / 1.0);  // ~1 unit spacing
    const slotsZ = Math.floor((depth - 1) / 1.0);
    for (let ix = 0; ix < slotsX; ix++) {
      for (let iz = 0; iz < slotsZ; iz++) {
        if (Math.random() < 0.35) continue; // some slots empty
        const bw = 0.5 + Math.random() * 0.35;
        const bh = 0.4 + Math.random() * 0.5;
        const bd = 0.5 + Math.random() * 0.3;
        const bx = -hw + 0.6 + ix * 1.0 + (Math.random() - 0.5) * 0.15;
        const bz = -hd + 0.6 + iz * 1.0 + (Math.random() - 0.5) * 0.15;
        const bMat = boxMats[Math.floor(Math.random() * boxMats.length)];
        const box = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), bMat);
        box.position.set(bx, baseY + bh / 2, bz);
        box.castShadow = true;
        group.add(box);
      }
    }
  }

  // Top label sprite
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const fs = 64;
  ctx.font = `bold ${fs}px Arial`;
  const tw = ctx.measureText(label).width;
  canvas.width = tw + 50; canvas.height = fs + 28;
  ctx.font = `bold ${fs}px Arial`;
  ctx.fillStyle = 'rgba(0,30,50,0.7)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#80d0ff';
  ctx.textBaseline = 'top';
  ctx.fillText(label, 22, 12);
  const tex = new THREE.CanvasTexture(canvas);
  const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
  const sprite = new THREE.Sprite(sprMat);
  sprite.scale.set(8, 2.4, 1);
  sprite.position.set(0, totalH + 2, 0);
  sprite.renderOrder = 4;
  group.add(sprite);

  scene.add(group);
  return { group, _materials: allMats };
}

const WP_COLORS = [0x4488cc, 0xcc6644, 0x44aa66, 0xaa44aa, 0xccaa33, 0x5577dd];
const WP_SHAPES = ['box', 'cylinder', 'Lshape'];
function createWorkpiece(scene, x, z) {
  const color = WP_COLORS[Math.floor(Math.random() * WP_COLORS.length)];
  const shape = WP_SHAPES[Math.floor(Math.random() * WP_SHAPES.length)];
  const mat = new THREE.MeshStandardMaterial({ color, metalness: 0.45, roughness: 0.4 });
  let mesh;
  if (shape === 'cylinder') {
    mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.35, 10), mat);
  } else if (shape === 'Lshape') {
    const g = new THREE.Group();
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.25), mat);
    const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.3, 0.25), mat);
    b2.position.set(0.125, 0, 0.25);
    g.add(b1, b2);
    mesh = g;
  } else {
    mesh = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.3, 0.35), mat);
  }
  mesh.position.set(x, 1.08, z);
  if (mesh.isMesh) { mesh.castShadow = true; }
  scene.add(mesh);
  // nextStation: 0,1,2 = which arm station to visit; 3 = done, exit
  return { mesh, mat, shape, nextStation: 0, stopped: false };
}

export default function WarehouseScene({
  bins,
  forklifts,
  onSelectBin,
  onSelectForklift,
  selectedBinId,
  selectedForkliftId,
  sourceBinId,
  destBinId,
  showStructure = true,
  followSelected = false,
  socket = null,
  daylight = false
}) {
  const mountRef = useRef(null);
  const sceneRef = useRef(null);
  const rendererRef = useRef(null);
  const cameraRef = useRef(null);
  const objectsRef = useRef({ binMeshes: [], forkliftMeshes: [] });
  const animationFrameRef = useRef(null);
  const raycasterRef = useRef(new THREE.Raycaster());
  const mouseRef = useRef(new THREE.Vector2());
  const [error, setError] = useState(null);
  const resizeObserverRef = useRef(null);
  const didFitOnceRef = useRef(false);
  const controlsRef = useRef(null);
  const lastTimeRef = useRef(0);
  const composerRef = useRef(null);
  const zonesRef = useRef({ rackExtents: {}, production: [], stagingExtents: {}, stagingBins: 0 });
  // Smooth camera fly-to animation state
  const cameraAnimRef = useRef(null); // { from, to, targetFrom, targetTo, start, duration }
  // Drag-and-drop state for storage frames
  const dragRef = useRef({ active: false, frame: null, offset: new THREE.Vector3(), groundPlane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0) });

  // Latest props refs used inside handlers/loop
  const onSelectBinRef = useRef(onSelectBin);
  const onSelectForkliftRef = useRef(onSelectForklift);
  const selectedForkliftIdRef = useRef(selectedForkliftId);
  const followSelectedRef = useRef(followSelected);
  useEffect(() => { onSelectBinRef.current = onSelectBin; }, [onSelectBin]);
  useEffect(() => { onSelectForkliftRef.current = onSelectForklift; }, [onSelectForklift]);
  useEffect(() => { selectedForkliftIdRef.current = selectedForkliftId; }, [selectedForkliftId]);
  useEffect(() => { followSelectedRef.current = followSelected; }, [followSelected]);

  // Initial Three.js setup
  useEffect(() => {
    try {
      const mount = mountRef.current;
      if (!mount) return;

      // ── Daylight / Night theme palette (read once at mount) ──────────────────
      const T = daylight ? {
        bg:              0xc8e0f0,
        fogColor:        0xc8e0f0,
        fogDensity:      0.002,
        toneMapping:     THREE.ACESFilmicToneMapping,
        exposure:        0.88,
        envMapFn:        createDaylightEnvMap,
        ambientColor:    0xfff4ec,
        ambientInt:      0.90,
        hemiSky:         0xcee8ff,
        hemiGround:      0x8c7a60,
        hemiInt:         1.40,
        sunColor:        0xfff8e8,
        sunInt:          3.20,
        fillColor:       0xb8d4f0,
        fillInt:         0.75,
        rimColor:        0xfff4e8,
        rimInt:          0.22,
        bounceColor:     0xf0e8d4,
        bounceInt:       0.50,
        ceilingPanelEI:  0.50,
        ceilingPLInt:    0.80,
        floorBase:       '#cbc5bc',
        floorColor:      0xcac2b4,
        wallColor:       0xdedad4,
        wallEmissive:    0x000000,
        wallEmissiveInt: 0.0,
        gridC1:          0xb4aaa0,
        gridC2:          0xc8c0b8,
        gridOpacity:     0.22,
        bloomStr:        0.18,
        bloomRad:        0.40,
        bloomThr:        0.80,
        vigOffset:       0.50,
        vigDark:         0.65,
        gradeB:          0.020,
        gradeC:          1.02,
        gradeS:          1.05,
        grainInt:        0.012,
      } : {
        bg:              0x080c14,
        fogColor:        0x080c14,
        fogDensity:      0.0025,
        toneMapping:     THREE.CineonToneMapping,
        exposure:        1.05,
        envMapFn:        createWarehouseEnvMap,
        ambientColor:    0xc8d8ef,
        ambientInt:      0.40,
        hemiSky:         0xe8f2ff,
        hemiGround:      0x1a1428,
        hemiInt:         0.90,
        sunColor:        0xfff4e0,
        sunInt:          1.85,
        fillColor:       0xb0d0ff,
        fillInt:         0.62,
        rimColor:        0xffd6aa,
        rimInt:          0.42,
        bounceColor:     0xc8d0e0,
        bounceInt:       0.28,
        ceilingPanelEI:  1.60,
        ceilingPLInt:    1.55,
        floorBase:       '#1c2230',
        floorColor:      0x1e2430,
        wallColor:       0x3a4555,
        wallEmissive:    0x050810,
        wallEmissiveInt: 0.2,
        gridC1:          0x222c3a,
        gridC2:          0x161c28,
        gridOpacity:     0.18,
        bloomStr:        0.45,
        bloomRad:        0.55,
        bloomThr:        0.60,
        vigOffset:       0.85,
        vigDark:         1.55,
        gradeB:          0.015,
        gradeC:          1.06,
        gradeS:          1.10,
        grainInt:        0.03,
      };

      // Scene
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(T.bg);
      // Depth fog for atmospheric depth cue
      scene.fog = new THREE.FogExp2(T.fogColor, T.fogDensity);
      sceneRef.current = scene;

      // Camera
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1200);
      camera.position.set(55, 50, 65);
      cameraRef.current = camera;

      // Renderer – maximum quality
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
        stencil: false,
        preserveDrawingBuffer: true  // required for video/screenshot capture
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.0));
      renderer.setSize(mount.clientWidth || 800, mount.clientHeight || 600, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.shadowMap.autoUpdate = true;
      renderer.toneMapping = T.toneMapping;
      renderer.toneMappingExposure = T.exposure;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.info.autoReset = false;  // manual reset avoids per-frame overhead
      mount.appendChild(renderer.domElement);
      rendererRef.current = renderer;

      // Procedural environment map for reflections (day or night)
      try {
        const envMap = T.envMapFn(renderer);
        scene.environment = envMap;
      } catch {}

      // Controls – smooth zoom, pan & orbit in any direction
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping   = true;
      controls.dampingFactor   = 0.12;          // higher = snappier stop, still silky
      controls.enablePan       = true;
      controls.screenSpacePanning = true;       // pan parallel to screen (intuitive)
      controls.panSpeed        = 1.2;
      controls.rotateSpeed     = 0.8;
      controls.zoomSpeed       = 1.4;
      controls.enableZoom      = true;
      controls.zoomToCursor    = true;          // zoom toward mouse pointer
      controls.target.set(0, 2, 0);
      controls.maxPolarAngle   = Math.PI * 0.48; // prevent camera going below floor
      controls.minDistance      = 2;             // allow closer inspection
      controls.maxDistance      = 600;           // allow wider overview
      controls.update();
      controlsRef.current = controls;

      /* ── Keyboard WASD / Arrow smooth pan ─────────────────────── */
      const keyState = { w:false, a:false, s:false, d:false,
                         ArrowUp:false, ArrowDown:false, ArrowLeft:false, ArrowRight:false,
                         q:false, e:false };
      const onKeyDown = (ev) => { if (ev.key in keyState) keyState[ev.key] = true;  };
      const onKeyUp   = (ev) => { if (ev.key in keyState) keyState[ev.key] = false; };
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup',   onKeyUp);
      objectsRef.current._keyState   = keyState;
      objectsRef.current._onKeyDown  = onKeyDown;
      objectsRef.current._onKeyUp    = onKeyUp;

      // Post-processing: SMAA + SSAO + Bloom + vignette
      try {
        const w = (mount.clientWidth || 800);
        const h = (mount.clientHeight || 600);
        const composer = new EffectComposer(renderer);
        const renderPass = new RenderPass(scene, camera);
        composer.addPass(renderPass);

        // SSAO – enhanced ambient occlusion for realistic depth & contact shadows
        try {
          const ssaoPass = new SSAOPass(scene, camera, w, h);
          ssaoPass.kernelRadius = 16;        // balanced reach vs performance
          ssaoPass.kernelSize = 32;          // halved for significant speedup
          ssaoPass.minDistance = 0.0005;
          ssaoPass.maxDistance = 0.06;       // tighter = darker crevice shadows
          ssaoPass.output = SSAOPass.OUTPUT.Default;
          composer.addPass(ssaoPass);
          objectsRef.current._ssaoPass = ssaoPass;
        } catch {}

        // Bloom – cinematic light glow on emissive surfaces
        try {
          const bloomPass = new UnrealBloomPass(
            new THREE.Vector2(Math.round(w / 2), Math.round(h / 2)),
            T.bloomStr,  // glow strength (lower in daylight)
            T.bloomRad,  // halo radius
            T.bloomThr   // emissive threshold (higher in daylight = fewer blooms)
          );
          composer.addPass(bloomPass);
        } catch {}

        // Vignette – subtle edge darkening for cinematic feel
        try {
          const vignetteShader = {
            uniforms: {
              tDiffuse: { value: null },
              offset: { value: T.vigOffset },
              darkness: { value: T.vigDark }
            },
            vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
            fragmentShader: `uniform sampler2D tDiffuse; uniform float offset; uniform float darkness; varying vec2 vUv;
            void main(){ vec4 c=texture2D(tDiffuse,vUv); vec2 uv=(vUv-0.5)*2.0; float vig=clamp(pow(1.0-dot(uv,uv)*0.35,darkness),0.0,1.0);
            gl_FragColor=vec4(c.rgb*mix(1.0,vig,offset),c.a); }`
          };
          const vigPass = new ShaderPass(vignetteShader);
          composer.addPass(vigPass);
        } catch {}

        // Color grading – cinematic split-toning (warm highlights, cool shadows)
        try {
          const colorGradeShader = {
            uniforms: {
              tDiffuse: { value: null },
              brightness: { value: T.gradeB },
              contrast: { value: T.gradeC },
              saturation: { value: T.gradeS }
            },
            vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
            fragmentShader: [
              'uniform sampler2D tDiffuse;',
              'uniform float brightness, contrast, saturation;',
              'varying vec2 vUv;',
              'void main(){',
              '  vec4 c = texture2D(tDiffuse, vUv);',
              '  vec3 col = (c.rgb - 0.5) * contrast + 0.5 + brightness;',
              '  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));',
              '  col = mix(vec3(lum), col, saturation);',
              '  vec3 warm = vec3(1.03, 0.99, 0.94);',
              '  vec3 cool = vec3(0.94, 0.97, 1.05);',
              '  col *= mix(cool, warm, smoothstep(0.0, 1.0, lum));',
              '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);',
              '}'
            ].join('\n')
          };
          composer.addPass(new ShaderPass(colorGradeShader));
        } catch {}

        // Film grain – subtle analog texture for photorealism
        try {
          const filmGrainShader = {
            uniforms: {
              tDiffuse: { value: null },
              time: { value: 0.0 },
              intensity: { value: T.grainInt }
            },
            vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
            fragmentShader: [
              'uniform sampler2D tDiffuse;',
              'uniform float time, intensity;',
              'varying vec2 vUv;',
              'float rand(vec2 co){ return fract(sin(dot(co, vec2(12.9898,78.233))) * 43758.5453); }',
              'void main(){',
              '  vec4 c = texture2D(tDiffuse, vUv);',
              '  float grain = rand(vUv + fract(time)) * 2.0 - 1.0;',
              '  c.rgb += grain * intensity * (1.0 - c.rgb * 0.5);',
              '  gl_FragColor = c;',
              '}'
            ].join('\n')
          };
          const filmGrainPass = new ShaderPass(filmGrainShader);
          composer.addPass(filmGrainPass);
          objectsRef.current._filmGrainPass = filmGrainPass;
        } catch {}

        // SMAA – sharper than FXAA, less blurring
        try {
          const smaaPass = new SMAAPass(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
          composer.addPass(smaaPass);
          objectsRef.current._smaaPass = smaaPass;
        } catch {
          // Fallback to FXAA
          const fxaaPass = new ShaderPass(FXAAShader);
          const dpr = renderer.getPixelRatio();
          fxaaPass.material.uniforms['resolution'].value.set(1 / (w * dpr), 1 / (h * dpr));
          composer.addPass(fxaaPass);
        }
        composerRef.current = composer;
      } catch {}

      // ── Lights – cinematic industrial warehouse ──
      const ambient = new THREE.AmbientLight(T.ambientColor, T.ambientInt);
      scene.add(ambient);
      const hemi = new THREE.HemisphereLight(T.hemiSky, T.hemiGround, T.hemiInt);
      hemi.position.set(0, 60, 0);
      scene.add(hemi);

      // Primary sun / key light
      const dir = new THREE.DirectionalLight(T.sunColor, T.sunInt);
      dir.position.set(40, 55, -30);
      dir.castShadow = true;
      dir.shadow.mapSize.set(2048, 2048);   // balanced quality/performance
      dir.shadow.camera.near = 0.5;
      dir.shadow.camera.far = 300;
      dir.shadow.camera.left = -80;         // tighter frustum = denser texels
      dir.shadow.camera.right = 80;
      dir.shadow.camera.top = 80;
      dir.shadow.camera.bottom = -80;
      dir.shadow.bias = -0.0001;
      dir.shadow.normalBias = 0.04;
      dir.shadow.radius = 2;                // crisper edges
      scene.add(dir);

      // Secondary fill light (opposite side)
      const fill = new THREE.DirectionalLight(T.fillColor, T.fillInt);
      fill.position.set(-35, 30, 40);
      fill.castShadow = false;
      scene.add(fill);

      // Rim/back light for silhouette separation
      const rim = new THREE.DirectionalLight(T.rimColor, T.rimInt);
      rim.position.set(0, 20, -60);
      rim.castShadow = false;
      scene.add(rim);

      // Bounce light from floor (fills underside of objects)
      const bounce = new THREE.DirectionalLight(T.bounceColor, T.bounceInt);
      bounce.position.set(0, -10, 0);
      bounce.castShadow = false;
      scene.add(bounce);

      // Ceiling warehouse light fixtures (visible + functional)
      try {
        const ceilingGroup = new THREE.Group();
        ceilingGroup.name = 'CeilingLights';
        // Light fixture housing geometry (shared)
        const fixtureGeo = new THREE.BoxGeometry(3.5, 0.25, 1.2);
        const fixtureMat = new THREE.MeshStandardMaterial({ color: 0x606060, metalness: 0.6, roughness: 0.35, envMapIntensity: 0.5 });
        const panelGeo = new THREE.PlaneGeometry(3.0, 0.9);
        const panelMat = new THREE.MeshStandardMaterial({
          color: 0xfffcf0, emissive: 0xfff8e0, emissiveIntensity: T.ceilingPanelEI,
          side: THREE.DoubleSide, transparent: true, opacity: 0.9
        });
        const positions = [
          [-55, -55], [-55, 0], [-55, 55],
          [-20, -55], [-20, 0], [-20, 55],
          [20, -55], [20, 0], [20, 55],
          [55, -55], [55, 0], [55, 55]
        ];
        positions.forEach(([x, z]) => {
          // Fixture housing
          const housing = new THREE.Mesh(fixtureGeo, fixtureMat);
          housing.position.set(x, WALL_HEIGHT - 0.5, z);
          housing.castShadow = false;
          ceilingGroup.add(housing);
          // Glowing panel (underside)
          const panel = new THREE.Mesh(panelGeo, panelMat);
          panel.rotation.x = -Math.PI / 2;
          panel.position.set(x, WALL_HEIGHT - 0.65, z);
          ceilingGroup.add(panel);
          // Point light (warmer, brighter, wider range)
          const pl = new THREE.PointLight(0xfff8f0, T.ceilingPLInt, 150, 1.4);
          pl.position.set(x, WALL_HEIGHT - 1.2, z);
          pl.castShadow = false;
          ceilingGroup.add(pl);
        });
        scene.add(ceilingGroup);
      } catch {}

      // Floor – polished epoxy concrete with clearcoat reflections
      const floorGeo = new THREE.PlaneGeometry(WAREHOUSE_SIZE, WAREHOUSE_SIZE, 1, 1);

      // Procedural concrete tile texture
      const floorCanvas = document.createElement('canvas');
      floorCanvas.width = 512; floorCanvas.height = 512;
      const fctx = floorCanvas.getContext('2d');
      fctx.fillStyle = T.floorBase;
      fctx.fillRect(0, 0, 512, 512);
      // Tile grid lines (contrast adapts per theme)
      fctx.strokeStyle = daylight ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.04)';
      fctx.lineWidth = 1;
      for (let i = 0; i <= 512; i += 64) {
        fctx.beginPath(); fctx.moveTo(i, 0); fctx.lineTo(i, 512); fctx.stroke();
        fctx.beginPath(); fctx.moveTo(0, i); fctx.lineTo(512, i); fctx.stroke();
      }
      // Subtle noise speckle
      for (let i = 0; i < 4000; i++) {
        const alpha = Math.random() * 0.04;
        fctx.fillStyle = `rgba(255,255,255,${alpha})`;
        fctx.fillRect(Math.random() * 512, Math.random() * 512, 1, 1);
      }
      const floorTex = new THREE.CanvasTexture(floorCanvas);
      floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
      floorTex.repeat.set(20, 20);
      floorTex.colorSpace = THREE.SRGBColorSpace;

      const floorMat = new THREE.MeshPhysicalMaterial({
        color: T.floorColor,
        map: floorTex,
        metalness: 0.08,
        roughness: 0.38,
        envMapIntensity: 1.47,
        clearcoat: 0.37,
        clearcoatRoughness: 0.18,
        reflectivity: 0.50,
        sheen: 0.08,
        sheenColor: new THREE.Color(0x334466)
      });
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.receiveShadow = true;
      scene.add(floor);

      // Floor safety lane markings (yellow painted lines)
      try {
        const laneGroup = new THREE.Group();
        laneGroup.name = 'FloorMarkings';
        const laneMat = new THREE.MeshStandardMaterial({
          color: 0xccaa00, emissive: 0x443300, emissiveIntensity: 0.1,
          metalness: 0.0, roughness: 0.8
        });
        // Central corridor lane (y=0 in warehouse coords = z=0 in 3D)
        const corridorGeo = new THREE.PlaneGeometry(WAREHOUSE_SIZE - 10, 0.2);
        const corridorLine = new THREE.Mesh(corridorGeo, laneMat);
        corridorLine.rotation.x = -Math.PI / 2;
        corridorLine.position.set(0, 0.015, -2);
        laneGroup.add(corridorLine);
        const corridorLine2 = new THREE.Mesh(corridorGeo, laneMat);
        corridorLine2.rotation.x = -Math.PI / 2;
        corridorLine2.position.set(0, 0.015, 2);
        laneGroup.add(corridorLine2);
        // Cross aisle dashes
        const dashGeo = new THREE.PlaneGeometry(0.15, 1.8);
        for (let x = -90; x <= 90; x += 14) {
          for (let z = -90; z <= 90; z += 8) {
            if (Math.abs(z) < 4) continue; // skip corridor area
            const dash = new THREE.Mesh(dashGeo, laneMat);
            dash.rotation.x = -Math.PI / 2;
            dash.position.set(x, 0.013, z);
            laneGroup.add(dash);
          }
        }
        scene.add(laneGroup);
      } catch {}

      // Floor grid overlay for spatial reference
      try {
        const gridHelper = new THREE.GridHelper(
          WAREHOUSE_SIZE, 50,
          T.gridC1, T.gridC2
        );
        gridHelper.position.y = 0.008;
        gridHelper.material.opacity = T.gridOpacity;
        gridHelper.material.transparent = true;
        scene.add(gridHelper);
      } catch {}

      // (dust particles removed)

      // Helpful groups and maps
      objectsRef.current.binMap = new Map();
      objectsRef.current.forkliftMap = new Map();
      objectsRef.current.totes = [];
      const breadcrumbGroup = new THREE.Group();
      breadcrumbGroup.name = 'Breadcrumbs';
      scene.add(breadcrumbGroup);
      objectsRef.current.breadcrumbGroup = breadcrumbGroup;

  // Overlay group (removed mezzanine/chute/conveyor; keeping none)

      // (Instanced bins layer was reverted; using per-bin meshes for now)

      // Structure: perimeter walls and doors with colliders
      const half = WAREHOUSE_SIZE / 2;
      const wallMat = new THREE.MeshStandardMaterial({ color: T.wallColor, roughness: 0.55, metalness: 0.22, envMapIntensity: 1.0, emissive: T.wallEmissive, emissiveIntensity: T.wallEmissiveInt });
      const wallGroup = new THREE.Group();
      wallGroup.name = 'StructureGroup';

      // Front wall with door gaps (Z = -half)
      {
        const doors = [...DOOR_POSITIONS].sort((a, b) => a - b);
        let cursor = -half;
        doors.forEach(dx => {
          const gapStart = dx - DOOR_WIDTH / 2;
          const gapEnd = dx + DOOR_WIDTH / 2;
          if (gapStart > cursor) {
            const segWidth = gapStart - cursor;
            const geom = new THREE.BoxGeometry(segWidth, WALL_HEIGHT, WALL_THICKNESS);
            const seg = new THREE.Mesh(geom, wallMat);
            seg.position.set(cursor + segWidth / 2, WALL_HEIGHT / 2, -half - WALL_THICKNESS / 2);
            seg.castShadow = true; seg.receiveShadow = true;
            wallGroup.add(seg);
          }
          cursor = gapEnd;
        });
        if (cursor < half) {
          const segWidth = half - cursor;
          const geom = new THREE.BoxGeometry(segWidth, WALL_HEIGHT, WALL_THICKNESS);
          const seg = new THREE.Mesh(geom, wallMat);
          seg.position.set(cursor + segWidth / 2, WALL_HEIGHT / 2, -half - WALL_THICKNESS / 2);
          seg.castShadow = true; seg.receiveShadow = true;
          wallGroup.add(seg);
        }
      }

      // Back wall with receiving door gaps (Z = +half)
      {
        const recv = [...RECEIVING_DOOR_POSITIONS].sort((a, b) => a - b);
        let c = -half;
        recv.forEach(dx => {
          const gapStart = dx - DOOR_WIDTH / 2;
          const gapEnd = dx + DOOR_WIDTH / 2;
          if (gapStart > c) {
            const segWidth = gapStart - c;
            const geom = new THREE.BoxGeometry(segWidth, WALL_HEIGHT, WALL_THICKNESS);
            const seg = new THREE.Mesh(geom, wallMat);
            seg.position.set(c + segWidth / 2, WALL_HEIGHT / 2, half + WALL_THICKNESS / 2);
            seg.castShadow = true; seg.receiveShadow = true;
            wallGroup.add(seg);
          }
          c = gapEnd;
        });
        if (c < half) {
          const segWidth = half - c;
          const geom = new THREE.BoxGeometry(segWidth, WALL_HEIGHT, WALL_THICKNESS);
          const seg = new THREE.Mesh(geom, wallMat);
          seg.position.set(c + segWidth / 2, WALL_HEIGHT / 2, half + WALL_THICKNESS / 2);
          seg.castShadow = true; seg.receiveShadow = true;
          wallGroup.add(seg);
        }
      }

      // Left and right walls
      {
        const geom = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, WAREHOUSE_SIZE);
        const w1 = new THREE.Mesh(geom, wallMat);
        w1.position.set(-half - WALL_THICKNESS / 2, WALL_HEIGHT / 2, 0);
        w1.castShadow = true; w1.receiveShadow = true;
        wallGroup.add(w1);
      }
      {
        const geom = new THREE.BoxGeometry(WALL_THICKNESS, WALL_HEIGHT, WAREHOUSE_SIZE);
        const w2 = new THREE.Mesh(geom, wallMat);
        w2.position.set(half + WALL_THICKNESS / 2, WALL_HEIGHT / 2, 0);
        w2.castShadow = true; w2.receiveShadow = true;
        wallGroup.add(w2);
      }

      scene.add(wallGroup);
      objectsRef.current.structureGroup = wallGroup;

      // ── Wall labels (Wall 1 through Wall 4) ─────────────────────────
      {
        const wallLabelData = [
          { text: 'WALL 1 — Outbound',   x: 0,     y: WALL_HEIGHT + 2, z: -half - 2,    color: '#ffe680' },  // Front
          { text: 'WALL 2 — Right',       x: half + 2,  y: WALL_HEIGHT + 2, z: 0,         color: '#80e0ff' },  // Right
          { text: 'WALL 3 — Receiving',   x: 0,     y: WALL_HEIGHT + 2, z: half + 2,     color: '#80f5ff' },  // Back
          { text: 'WALL 4 — Left / Hanel', x: -half - 2, y: WALL_HEIGHT + 2, z: 0,       color: '#b0ff80' },  // Left
        ];
        const wallLabelGroup = new THREE.Group();
        wallLabelGroup.name = 'WallLabels';
        wallLabelData.forEach(({ text, x, y, z, color }) => {
          try {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            const fs = 72;
            ctx.font = `bold ${fs}px Arial`;
            const tw = ctx.measureText(text).width;
            canvas.width = tw + 60; canvas.height = fs + 36;
            ctx.font = `bold ${fs}px Arial`;
            ctx.fillStyle = 'rgba(0,0,0,0.65)';
            ctx.roundRect?.(0, 0, canvas.width, canvas.height, 10);
            ctx.fill?.() ?? ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = color;
            ctx.textBaseline = 'top';
            ctx.fillText(text, 28, 14);
            const tex = new THREE.CanvasTexture(canvas);
            const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
            const sprite = new THREE.Sprite(sprMat);
            sprite.scale.set(14, 3.2, 1);
            sprite.position.set(x, y, z);
            sprite.renderOrder = 4;
            wallLabelGroup.add(sprite);
          } catch {}
        });
        scene.add(wallLabelGroup);
        objectsRef.current.wallLabels = wallLabelGroup;
      }

  // Door frames & selection colliders (front/outbound)
      const frameMat = new THREE.MeshStandardMaterial({ color: 0xffd54f, emissive: 0x553300, emissiveIntensity: 0.4, metalness: 0.35, roughness: 0.45 });
      const colliderMat = new THREE.MeshBasicMaterial({ color: 0xffff99, transparent: true, opacity: 0.12, depthWrite: false });
      const doorMeshes = [];
      const doorLabels = [];
      DOOR_POSITIONS.forEach((dx, idx) => {
        const group = new THREE.Group();
        const postGeom = new THREE.BoxGeometry(0.8, DOOR_HEIGHT, WALL_THICKNESS);
        const leftPost = new THREE.Mesh(postGeom, frameMat); leftPost.position.set(dx - DOOR_WIDTH / 2 + 0.4, DOOR_HEIGHT / 2, -half - WALL_THICKNESS / 2);
        const rightPost = new THREE.Mesh(postGeom, frameMat); rightPost.position.set(dx + DOOR_WIDTH / 2 - 0.4, DOOR_HEIGHT / 2, -half - WALL_THICKNESS / 2);
        const headerGeom = new THREE.BoxGeometry(DOOR_WIDTH - 0.8 * 2, 0.8, WALL_THICKNESS);
        const header = new THREE.Mesh(headerGeom, frameMat); header.position.set(dx, DOOR_HEIGHT - 0.4, -half - WALL_THICKNESS / 2);
        [leftPost, rightPost, header].forEach(m => { m.castShadow = true; m.receiveShadow = true; group.add(m); });
        // Door collider (acts like a selectable surface)
        const colGeom = new THREE.BoxGeometry(DOOR_WIDTH, DOOR_HEIGHT, WALL_THICKNESS * 0.6);
        const collider = new THREE.Mesh(colGeom, colliderMat);
        collider.position.set(dx, DOOR_HEIGHT / 2, -half - WALL_THICKNESS / 2 + 0.02);
        collider.userData.door = `DOOR-${idx + 1}`;
        group.add(collider);
        scene.add(group);
        doorMeshes.push(collider);
        // Label sprite
        try {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          const fs = 64;
          ctx.font = `bold ${fs}px Arial`;
          const text = `Door ${idx + 1}`;
          const tw = ctx.measureText(text).width;
          canvas.width = tw + 30; canvas.height = fs + 24;
          ctx.font = `bold ${fs}px Arial`;
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#ffe680';
          ctx.textBaseline = 'top';
          ctx.fillText(text, 12, 10);
          const tex = new THREE.CanvasTexture(canvas);
          const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false });
          const sprite = new THREE.Sprite(sprMat);
          sprite.scale.set(6, 2, 1);
          sprite.position.set(dx, DOOR_HEIGHT + 1.2, -half - WALL_THICKNESS);
          sprite.renderOrder = 3;
          scene.add(sprite);
          doorLabels.push(sprite);
        } catch {}
      });
      objectsRef.current.doorMeshes = doorMeshes;
      objectsRef.current.doorLabels = doorLabels;

        // Receiving door frames, inward colliders, and bright labels (back wall)
        try {
          const recvMeshes = [];
          const recvLabels = [];
          const recvFrameMat = new THREE.MeshStandardMaterial({ color: 0x64ddff, emissive: 0x004b5a, emissiveIntensity: 0.6, metalness: 0.35, roughness: 0.45 });
          RECEIVING_DOOR_POSITIONS.forEach((dx, idx) => {
            const group = new THREE.Group();
            // Frame posts and header positioned toward interior side of back wall
            const postGeom = new THREE.BoxGeometry(0.8, DOOR_HEIGHT, WALL_THICKNESS);
            const leftPost = new THREE.Mesh(postGeom, recvFrameMat); leftPost.position.set(dx - DOOR_WIDTH / 2 + 0.4, DOOR_HEIGHT / 2, half - WALL_THICKNESS / 2);
            const rightPost = new THREE.Mesh(postGeom, recvFrameMat); rightPost.position.set(dx + DOOR_WIDTH / 2 - 0.4, DOOR_HEIGHT / 2, half - WALL_THICKNESS / 2);
            const headerGeom = new THREE.BoxGeometry(DOOR_WIDTH - 0.8 * 2, 0.8, WALL_THICKNESS);
            const header = new THREE.Mesh(headerGeom, recvFrameMat); header.position.set(dx, DOOR_HEIGHT - 0.4, half - WALL_THICKNESS / 2);
            [leftPost, rightPost, header].forEach(m => { m.castShadow = true; m.receiveShadow = true; group.add(m); });
            // Inward-facing thin collider so it's clickable from inside
            const colGeom = new THREE.BoxGeometry(DOOR_WIDTH, DOOR_HEIGHT, WALL_THICKNESS * 0.6);
            const collider = new THREE.Mesh(colGeom, colliderMat.clone());
            collider.material.color = new THREE.Color(0x99e6ff);
            collider.position.set(dx, DOOR_HEIGHT / 2, half - WALL_THICKNESS / 2 - 0.02);
            collider.userData.receiving = `recv-${idx + 1}`;
            group.add(collider);
            scene.add(group);
            recvMeshes.push(collider);
            // Bright, inward label slightly in front of the back wall
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            const fs = 72;
            ctx.font = `bold ${fs}px Arial`;
            const text = `Receiving ${idx + 1}`;
            const tw = ctx.measureText(text).width;
            canvas.width = tw + 40; canvas.height = fs + 30;
            ctx.font = `bold ${fs}px Arial`;
            ctx.fillStyle = 'rgba(0,0,0,0.6)';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.fillStyle = '#80f5ff';
            ctx.textBaseline = 'top';
            ctx.fillText(text, 16, 12);
            const tex = new THREE.CanvasTexture(canvas);
            const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
            const sprite = new THREE.Sprite(sprMat);
            sprite.scale.set(8.5, 2.8, 1);
            sprite.position.set(dx, DOOR_HEIGHT + 1.6, half - WALL_THICKNESS - 0.4);
            sprite.renderOrder = 3;
            scene.add(sprite);
            recvLabels.push(sprite);
          });
          objectsRef.current.receivingDoorMeshes = recvMeshes;
          objectsRef.current.receivingDoorLabels = recvLabels;
        } catch {}

      // Fetch zones for labeling (racks extents and production area)
      (async () => {
        try {
          const res = await fetch('/api/zones');
          if (res.ok) {
            const z = await res.json();
            zonesRef.current = z;
            // Place rack aisle labels — large signs at top of each rack + end markers
            const rackLabels = new THREE.Group();
            rackLabels.name = 'RackLabels';
            const rackEntries = Object.entries(z.rackExtents || {}).sort((a,b) => a[0].localeCompare(b[0]));
            rackEntries.forEach(([aisle, ex]) => {
              try {
                const cx = (ex.minX + ex.maxX) / 2;
                const topY = 12; // above rack shelves
                const totalBins = ex.count || 0;
                const text = `${aisle}  (${totalBins} bins)`;
                // ── Top centre label ──
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                const fs = 80;
                ctx.font = `bold ${fs}px Arial`;
                const tw = ctx.measureText(text).width;
                canvas.width = tw + 60; canvas.height = fs + 36;
                ctx.font = `bold ${fs}px Arial`;
                ctx.fillStyle = 'rgba(10,10,0,0.7)';
                ctx.roundRect?.(0, 0, canvas.width, canvas.height, 10);
                ctx.fill?.() ?? ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.fillStyle = '#ffd966';
                ctx.textBaseline = 'top';
                ctx.fillText(text, 26, 14);
                const tex = new THREE.CanvasTexture(canvas);
                const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
                const sprite = new THREE.Sprite(sprMat);
                sprite.scale.set(12, 3.2, 1);
                sprite.position.set(cx, topY, 0);
                sprite.renderOrder = 4;
                rackLabels.add(sprite);

                // ── End markers at min-Y and max-Y so racks are identifiable from both ends ──
                for (const endZ of [ex.minY - 3, ex.maxY + 3]) {
                  const ec = document.createElement('canvas');
                  const ectx = ec.getContext('2d');
                  const efs = 56;
                  ectx.font = `bold ${efs}px Arial`;
                  const eText = String(aisle);
                  const etw = ectx.measureText(eText).width;
                  ec.width = etw + 30; ec.height = efs + 20;
                  ectx.font = `bold ${efs}px Arial`;
                  ectx.fillStyle = 'rgba(10,10,0,0.55)';
                  ectx.fillRect(0, 0, ec.width, ec.height);
                  ectx.fillStyle = '#ffe599';
                  ectx.textBaseline = 'top';
                  ectx.fillText(eText, 12, 8);
                  const eTex = new THREE.CanvasTexture(ec);
                  const eSpr = new THREE.Sprite(new THREE.SpriteMaterial({ map: eTex, depthWrite: false, transparent: true }));
                  eSpr.scale.set(5, 1.8, 1);
                  eSpr.position.set(cx, 4, endZ);
                  eSpr.renderOrder = 3;
                  rackLabels.add(eSpr);
                }
              } catch {}
            });
            scene.add(rackLabels);
            objectsRef.current.rackLabels = rackLabels;

            // Production label(s)
            const prodGroup = new THREE.Group();
            prodGroup.name = 'ProductionLabels';
            (z.production || []).forEach(p => {
              try {
                const text = 'PRODUCTION AREA';
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                const fs = 82;
                ctx.font = `bold ${fs}px Arial`;
                const tw = ctx.measureText(text).width;
                canvas.width = tw + 50; canvas.height = fs + 40;
                ctx.font = `bold ${fs}px Arial`;
                ctx.fillStyle = 'rgba(30,0,40,0.65)';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.fillStyle = '#d6b3ff';
                ctx.textBaseline = 'top';
                ctx.fillText(text, 20, 16);
                const tex = new THREE.CanvasTexture(canvas);
                const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
                const sprite = new THREE.Sprite(sprMat);
                sprite.scale.set(10, 3.4, 1);
                sprite.position.set(Number(p.x)||0, (Number(p.height)||4) + 1.0, Number(p.y)||0);
                sprite.renderOrder = 3;
                prodGroup.add(sprite);
              } catch {}
            });
            scene.add(prodGroup);
            objectsRef.current.productionLabels = prodGroup;

            // ── Robotic Assembly Line in Production Area ─────────────
            try {
              const prodZone = (z.production || [])[0];
              const px = Number(prodZone?.x) || 60;
              const pz = Number(prodZone?.y) || 70;
              const conveyorZ = pz + 1.5;
              const armSpacing = 5.5;
              const armZ = pz - 1.0;
              const armDefs = [
                { x: px - armSpacing, z: armZ, color: 0xff4444 },
                { x: px,             z: armZ, color: 0x44aaff },
                { x: px + armSpacing, z: armZ, color: 0x44ff88 },
              ];
              const roboticArms = armDefs.map(d =>
                createRoboticArm(scene, d.x, d.z, d.color)
              );
              // All arms start in IDLE — they wait for workpieces
              roboticArms.forEach(a => armSetState(a, AS.IDLE));
              const conveyorTable = createConveyorTable(scene, px, conveyorZ, armSpacing * 2 + 4);
              // Station stop-zones: workpieces pause at each arm's X
              const stopZones = armDefs.map(d => d.x);
              // Pickup = arm's X (on conveyor), Dropoff = arm's X + 2 (downstream)
              const stationPickup = armDefs.map(d => d.x);
              const stationDropoff = armDefs.map(d => d.x + 2.0);
              // Seed a few workpieces entering from the left
              const workpieces = [];
              const spawnX = px - armSpacing - 5;
              for (let i = 0; i < 4; i++) {
                const wp = createWorkpiece(scene, spawnX - i * 3.0, conveyorZ);
                wp.nextStation = 0;
                workpieces.push(wp);
              }
              objectsRef.current._roboticArms = roboticArms;
              objectsRef.current._conveyorTable = conveyorTable;
              objectsRef.current._workpieces = workpieces;
              objectsRef.current._assemblyLine = {
                conveyorZ, armSpacing, px, pz,
                stopZones, stationPickup, stationDropoff,
                conveyorSpeed: 1.0,
                spawnTimer: 0,
                spawnInterval: 8.0,
              };
            } catch (e) { console.warn('Assembly line init error:', e); }

            // Hanel tower structure + label
            try {
              const he = (z.hanelExtents || {}).HANEL;
              if (he) {
                const hanelGroup = new THREE.Group();
                hanelGroup.name = 'HanelTower';
                const cx = (he.minX + he.maxX) / 2;
                const cy = (he.minY + he.maxY) / 2;
                const towerW = (he.maxX - he.minX) + 6;  // X span + padding
                const towerD = (he.maxY - he.minY) + 6;  // Y(Z) span + padding
                const levels = he.levels || 5;
                const levelH = 4;
                const totalH = levels * levelH;

                // Outer frame (semi-transparent tower shell)
                const shellGeo = new THREE.BoxGeometry(towerW, totalH, towerD);
                const shellMat = new THREE.MeshStandardMaterial({
                  color: 0x004d60, metalness: 0.5, roughness: 0.3,
                  transparent: true, opacity: 0.18, side: THREE.DoubleSide
                });
                const shell = new THREE.Mesh(shellGeo, shellMat);
                shell.position.set(cx, totalH / 2, cy);
                shell.castShadow = false;
                shell.receiveShadow = true;
                hanelGroup.add(shell);

                // Level floor plates (horizontal shelves)
                const plateMat = new THREE.MeshStandardMaterial({ color: 0x37474f, metalness: 0.4, roughness: 0.5 });
                for (let lv = 0; lv <= levels; lv++) {
                  const plateGeo = new THREE.BoxGeometry(towerW - 0.2, 0.15, towerD - 0.2);
                  const plate = new THREE.Mesh(plateGeo, plateMat);
                  plate.position.set(cx, lv * levelH, cy);
                  plate.castShadow = false;
                  hanelGroup.add(plate);
                }

                // Vertical corner pillars
                const pillarMat = new THREE.MeshStandardMaterial({ color: 0x00838f, metalness: 0.5, roughness: 0.4, emissive: 0x001a22, emissiveIntensity: 0.2 });
                const pillarGeo = new THREE.BoxGeometry(0.3, totalH, 0.3);
                const offsets = [
                  [cx - towerW/2, cy - towerD/2],
                  [cx + towerW/2, cy - towerD/2],
                  [cx - towerW/2, cy + towerD/2],
                  [cx + towerW/2, cy + towerD/2]
                ];
                offsets.forEach(([px, pz]) => {
                  const pillar = new THREE.Mesh(pillarGeo, pillarMat);
                  pillar.position.set(px, totalH / 2, pz);
                  pillar.castShadow = false;
                  hanelGroup.add(pillar);
                });

                // Label "HANEL" at top
                const text = 'HANEL';
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                const fs = 80;
                ctx.font = `bold ${fs}px Arial`;
                const tw = ctx.measureText(text).width;
                canvas.width = tw + 50; canvas.height = fs + 30;
                ctx.font = `bold ${fs}px Arial`;
                ctx.fillStyle = 'rgba(0,40,50,0.7)';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.fillStyle = '#00e5ff';
                ctx.textBaseline = 'top';
                ctx.fillText(text, 20, 12);
                const tex = new THREE.CanvasTexture(canvas);
                const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
                const sprite = new THREE.Sprite(sprMat);
                sprite.scale.set(9, 3, 1);
                sprite.position.set(cx, totalH + 3, cy);
                sprite.renderOrder = 3;
                hanelGroup.add(sprite);

                scene.add(hanelGroup);
                objectsRef.current.hanelTower = hanelGroup;
              }
            } catch {}

            // ── Product Storage Frames (corner near Wall 2 Right + Wall 3 Receiving) ──
            try {
              // Row along back wall (z≈85), near right wall corner (x≈80+)
              // Clear of receiving doors (at z=100) and racks (x≈75-95 but z<60)
              const sfZ = 85;               // near back wall (Wall 3 at z=100)
              const sfDepth = 4;            // shared depth
              const sfGap = 1.5;            // gap between frames
              const sfW = 9;                // uniform width
              const sfStartX = 65;          // first frame centre-x (toward right wall)
              const sfSpacing = sfW + sfGap; // centre-to-centre along x
              const storageFrames = [
                createStorageFrame(scene, sfStartX,               sfZ, 'STORAGE A — Raw Materials', {
                  width: sfW, depth: sfDepth, levels: 4, levelH: 2.6,
                  frameColor: 0x2277aa, shelfColor: 0x33444f, rotY: 0
                }),
                createStorageFrame(scene, sfStartX + sfSpacing,   sfZ, 'STORAGE B — Finished Goods', {
                  width: sfW, depth: sfDepth, levels: 5, levelH: 2.4,
                  frameColor: 0x338855, shelfColor: 0x3a4a3a, rotY: 0
                }),
                createStorageFrame(scene, sfStartX + sfSpacing*2, sfZ, 'STORAGE C — Spare Parts', {
                  width: sfW, depth: sfDepth, levels: 4, levelH: 2.8,
                  frameColor: 0xaa6633, shelfColor: 0x4a3d30, rotY: 0
                }),
              ];
              objectsRef.current._storageFrames = storageFrames;
            } catch (e) { console.warn('Storage frames init error:', e); }

            // ── Push Carts (grouped near production area) ─────────────
            try {
              // Place side-by-side just south of production (px=60, pz=70)
              const cartZ = 63;       // south of assembly line (arms at z≈69)
              const cartStartX = 55;  // first cart x
              const cartGap = 3.2;    // centre-to-centre spacing along x
              const pushCarts = [
                createPushCart(scene, cartStartX,              cartZ, 'CART-01 Picking', 0x3366aa),
                createPushCart(scene, cartStartX + cartGap,    cartZ, 'CART-02 Returns', 0xaa4433),
                createPushCart(scene, cartStartX + cartGap * 2,cartZ, 'CART-03 QC',      0x33885a),
              ];
              // All face the same direction, slight stagger for realism
              pushCarts[0].group.rotation.y = 0.0;
              pushCarts[1].group.rotation.y = 0.05;
              pushCarts[2].group.rotation.y = -0.05;
              objectsRef.current._pushCarts = pushCarts;
            } catch (e) { console.warn('Push carts init error:', e); }

            // Staging labels per staging aisle
            try {
              const stgGroup = new THREE.Group();
              stgGroup.name = 'StagingLabels';
              const stagingExtents = z.stagingExtents || {};
              Object.entries(stagingExtents).forEach(([aisle, ex]) => {
                const cx = (ex.minX + ex.maxX) / 2;
                const cy = (ex.minY + ex.maxY) / 2;
                const text = String(aisle);
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                const fs = 64;
                ctx.font = `bold ${fs}px Arial`;
                const tw = ctx.measureText(text).width;
                canvas.width = tw + 40; canvas.height = fs + 28;
                ctx.font = `bold ${fs}px Arial`;
                ctx.fillStyle = 'rgba(0,30,30,0.6)';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.fillStyle = '#66ffe0';
                ctx.textBaseline = 'top';
                ctx.fillText(text, 16, 10);
                const tex = new THREE.CanvasTexture(canvas);
                const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true });
                const sprite = new THREE.Sprite(sprMat);
                sprite.scale.set(7.5, 2.3, 1);
                sprite.position.set(cx, 2.2, cy);
                sprite.renderOrder = 3;
                stgGroup.add(sprite);
              });
              scene.add(stgGroup);
              objectsRef.current.stagingLabels = stgGroup;
            } catch {}
          }
        } catch {}
      })();

      // ── Golf Carts (placed in production area, synchronous init) ──────
      try {
        const golfCarts = [
          createGolfCart(scene, GC_PATROLS[0][0].x, GC_PATROLS[0][0].z, 0x3399ff, 'GC-01'),
          createGolfCart(scene, GC_PATROLS[1][0].x, GC_PATROLS[1][0].z, 0x33dd66, 'GC-02'),
        ];
        // Initialise patrol state per cart
        golfCarts.forEach((gc, idx) => {
          const patrol = GC_PATROLS[idx] || GC_PATROLS[0];
          gc._patrol = {
            waypoints: patrol,
            currentIdx: 0,
            paused: false,
            pauseRemaining: 0,
            heading: 0,
          };
          // Mark all children as golf-cart clickable
          gc.group.traverse(obj => { obj.userData.isGolfCart = true; obj.userData.gcLabel = gc.group.userData.gcLabel; });
        });
        objectsRef.current._golfCarts = golfCarts;
      } catch (e) {
        console.warn('Golf carts init error:', e);
      }

      // Resize handling (debounced to avoid thrashing during drag-resize)
      let _resizeTimer = null;
      const handleResize = () => {
        if (_resizeTimer) cancelAnimationFrame(_resizeTimer);
        _resizeTimer = requestAnimationFrame(() => {
          try {
            const el = mountRef.current;
            if (!el || !rendererRef.current || !cameraRef.current) return;
            const width = el.clientWidth;
            const height = el.clientHeight;
            rendererRef.current.setSize(width, height, false);
            cameraRef.current.aspect = Math.max(0.1, width / Math.max(1, height));
            cameraRef.current.updateProjectionMatrix();
            if (composerRef.current) {
              composerRef.current.setSize(width, height);
              const dpr = rendererRef.current.getPixelRatio();
              // Update SSAO pass dimensions
              try {
                const ssao = objectsRef.current._ssaoPass;
                if (ssao) { ssao.setSize(width, height); }
              } catch {}
              // Update SMAA pass dimensions
              try {
                const smaa = objectsRef.current._smaaPass;
                if (smaa) { smaa.setSize(width * dpr, height * dpr); }
              } catch {}
              // Fallback FXAA resolution update
              const last = composerRef.current.passes[composerRef.current.passes.length - 1];
              if (last && last.material && last.material.uniforms && last.material.uniforms['resolution']) {
                last.material.uniforms['resolution'].value.set(1 / (width * dpr), 1 / (height * dpr));
              }
            }
          } catch {}
        });
      };

      // Raycast click handler
      const handleMouseClick = (event) => {
        try {
          const el = renderer.domElement;
          const rect = el.getBoundingClientRect();
          const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
          const y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
          mouseRef.current.set(x, y);
          raycasterRef.current.setFromCamera(mouseRef.current, camera);
          const allObjects = [
            ...objectsRef.current.binMeshes,
            ...objectsRef.current.forkliftMeshes,
            ...(objectsRef.current.doorMeshes || []),
            ...(objectsRef.current.receivingDoorMeshes || [])
          ];
          // Include golf cart groups for click detection
          try {
            const gcs = objectsRef.current._golfCarts;
            if (gcs) gcs.forEach(gc => { if (gc.group) allObjects.push(gc.group); });
          } catch {}
          const intersects = raycasterRef.current.intersectObjects(allObjects, true);
          if (intersects.length > 0) {
            const clickedObject = intersects[0].object;
            // Check if a golf cart was clicked
            if (clickedObject.userData.isGolfCart || clickedObject.userData.gcLabel) {
              // Walk up to find the GolfCart group
              let gcGroup = clickedObject;
              while (gcGroup && gcGroup.parent && !gcGroup.name?.startsWith('GolfCart_')) gcGroup = gcGroup.parent;
              if (gcGroup && gcGroup.name?.startsWith('GolfCart_')) {
                const label = gcGroup.userData.gcLabel || gcGroup.name;
                // Fly camera to the golf cart
                const pos = gcGroup.position;
                cameraAnimRef.current = {
                  fromPos: camera.position.clone(),
                  toPos: new THREE.Vector3(pos.x + 12, 12, pos.z + 12),
                  fromTarget: controlsRef.current.target.clone(),
                  toTarget: new THREE.Vector3(pos.x, 2, pos.z),
                  start: performance.now(),
                  duration: 900,
                };
                console.log('Golf cart clicked:', label);
              }
            } else if (clickedObject.userData.bin) {
              onSelectBinRef.current?.(clickedObject.userData.bin);
            } else if (clickedObject.userData.forklift) {
              onSelectForkliftRef.current?.(clickedObject.userData.forklift);
            } else if (clickedObject.userData.door) {
              try {
                const id = String(clickedObject.userData.door).toLowerCase();
                // Map to actual door bin from props (bins with status==='door')
                const doorList = Array.isArray(bins) ? bins.filter(b => b.status === 'door') : [];
                const match = doorList.find(b => String(b.id).toLowerCase() === id || String(b.id).toLowerCase() === id.replace('door-','door-')) || doorList[0];
                if (match) onSelectBinRef.current?.(match);
              } catch {}
            } else if (clickedObject.userData.receiving) {
              try {
                const rid = String(clickedObject.userData.receiving).toLowerCase();
                const recvList = Array.isArray(bins) ? bins.filter(b => (b.status === 'receiving') || (String(b.zone||'').toLowerCase() === 'receiving')) : [];
                // If we don't have explicit IDs, pick the nearest receiving bin to the clicked collider X
                let match = recvList.find(b => String(b.id).toLowerCase() === rid || String(b.name||'').toLowerCase() === rid);
                if (!match && recvList.length) {
                  const cx = clickedObject.position?.x ?? 0;
                  match = recvList.reduce((best, b) => {
                    const dx = Math.abs((Number(b.x)||0) - cx);
                    if (!best || dx < best.dx) return { b, dx };
                    return best;
                  }, null);
                  match = match?.b || recvList[0];
                }
                if (match) onSelectBinRef.current?.(match);
              } catch {}
            }
          }
        } catch {}
      };

      // Fit camera to content (bins/forklifts) once available
      const fitToContent = () => {
        try {
          const binObjs = objectsRef.current.binMeshes || [];
          const fkObjs = objectsRef.current.forkliftMeshes || [];
          const targets = [...binObjs, ...fkObjs];
          if (!targets.length) return;
          const box = new THREE.Box3();
          targets.forEach(obj => box.expandByObject(obj));
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z);
          const dist = maxDim * 1.6 / Math.tan((Math.PI * camera.fov) / 360);
          const dirV = new THREE.Vector3(1, 1, 1).normalize();
          const newPos = center.clone().add(dirV.multiplyScalar(dist));
          camera.position.copy(newPos);
          camera.lookAt(center);
          camera.updateProjectionMatrix();
        } catch (e) {
          console.warn('fitToContent failed:', e);
        }
      };

      const handleResetView = () => { fitToContent(); };

      // ── Zoom-To Area: predefined camera targets ──────────────────
      const ZOOM_TARGETS = {
        production:  { pos: [70, 30, 85],  look: [60, 0, 70] },
        assembly:    { pos: [70, 20, 65],  look: [60, 2, 70] },
        racks:       { pos: [30, 45, -30], look: [0, 0, -30] },
        hanel:       { pos: [-70, 35, 10], look: [-92, 5, 0] },
        receiving:   { pos: [0, 30, 85],   look: [0, 0, 100] },
        outbound:    { pos: [0, 30, -85],  look: [0, 0, -100] },
        storage:     { pos: [85, 30, 75],  look: [75, 5, 85] },
        pushcarts:   { pos: [60, 15, 55],  look: [58, 1, 63] },
        golfcarts:   { pos: [60, 15, 50],  look: [58, 1, 58] },
        overview:    { pos: [55, 120, 65], look: [0, 0, 0] },
      };

      // Smooth ease-in-out
      const easeInOut = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      const handleZoomTo = (e) => {
        const area = (e.detail || '').toLowerCase();
        const tgt = ZOOM_TARGETS[area];
        if (!tgt || !cameraRef.current || !controlsRef.current) return;
        const cam = cameraRef.current;
        const ctrl = controlsRef.current;
        cameraAnimRef.current = {
          fromPos: cam.position.clone(),
          toPos: new THREE.Vector3(...tgt.pos),
          fromTarget: ctrl.target.clone(),
          toTarget: new THREE.Vector3(...tgt.look),
          start: performance.now(),
          duration: 1200,  // ms
        };
      };

      // ── Storage Frame Drag-and-Drop ─────────────────────────────
      const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const dragIntersect = new THREE.Vector3();
      const dragMouse = new THREE.Vector2();

      const getStorageFrameHit = (event) => {
        const el = renderer.domElement;
        const rect = el.getBoundingClientRect();
        dragMouse.set(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          -((event.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycasterRef.current.setFromCamera(dragMouse, camera);
        const frames = objectsRef.current._storageFrames;
        if (!frames || !frames.length) return null;
        const groups = frames.map(f => f.group);
        const hits = raycasterRef.current.intersectObjects(groups, true);
        if (!hits.length) return null;
        // Walk up to find which frame group owns this mesh
        let obj = hits[0].object;
        while (obj && obj.parent) {
          const idx = groups.indexOf(obj);
          if (idx !== -1) return { frame: frames[idx], point: hits[0].point };
          obj = obj.parent;
        }
        return null;
      };

      const handlePointerDown = (event) => {
        if (event.button !== 0) return; // left click only
        try {
          const hit = getStorageFrameHit(event);
          if (!hit) return;
          event.stopPropagation();
          const dr = dragRef.current;
          dr.active = true;
          dr.frame = hit.frame;
          // Compute offset between frame position and ground-plane hit
          raycasterRef.current.ray.intersectPlane(groundPlane, dragIntersect);
          dr.offset.copy(hit.frame.group.position).sub(dragIntersect);
          // Disable orbit controls during drag
          if (controlsRef.current) controlsRef.current.enabled = false;
          // Visual feedback: tint the shell slightly
          hit.frame.group.traverse(c => {
            if (c.isMesh && c.material && c.material.transparent && c.material.opacity < 0.2) {
              c.material._origOpacity = c.material.opacity;
              c.material.opacity = 0.35;
            }
          });
          renderer.domElement.style.cursor = 'grabbing';
        } catch {}
      };

      const handlePointerMove = (event) => {
        const dr = dragRef.current;
        if (!dr.active || !dr.frame) {
          // Hover cursor feedback
          try {
            const hit = getStorageFrameHit(event);
            renderer.domElement.style.cursor = hit ? 'grab' : '';
          } catch {}
          return;
        }
        try {
          const el = renderer.domElement;
          const rect = el.getBoundingClientRect();
          dragMouse.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -((event.clientY - rect.top) / rect.height) * 2 + 1
          );
          raycasterRef.current.setFromCamera(dragMouse, camera);
          if (raycasterRef.current.ray.intersectPlane(groundPlane, dragIntersect)) {
            dr.frame.group.position.x = dragIntersect.x + dr.offset.x;
            dr.frame.group.position.z = dragIntersect.z + dr.offset.z;
          }
        } catch {}
      };

      const handlePointerUp = () => {
        const dr = dragRef.current;
        if (!dr.active) return;
        try {
          // Restore shell opacity
          if (dr.frame) {
            dr.frame.group.traverse(c => {
              if (c.isMesh && c.material && c.material._origOpacity !== undefined) {
                c.material.opacity = c.material._origOpacity;
                delete c.material._origOpacity;
              }
            });
          }
          renderer.domElement.style.cursor = '';
        } catch {}
        dr.active = false;
        dr.frame = null;
        // Re-enable orbit controls
        if (controlsRef.current) controlsRef.current.enabled = true;
      };

      // ── Video Tour Recorder ──────────────────────────────────────────
      // Tour stop definitions: { label, pos, look, holdMs }
      const TOUR_STOPS = [
        { label: 'Overview',       pos: [55, 120, 65],  look: [0, 0, 0],     holdMs: 3500 },
        { label: 'Golf Carts',     pos: [15, 12, 15],   look: [0, 1, 0],     holdMs: 3000 },
        { label: 'Racks',          pos: [30, 45, -30],  look: [0, 0, -30],   holdMs: 3500 },
        { label: 'Outbound Doors', pos: [0, 30, -85],   look: [0, 0, -100],  holdMs: 3000 },
        { label: 'Hanel Tower',    pos: [-70, 35, 10],  look: [-92, 5, 0],   holdMs: 3500 },
        { label: 'Receiving',      pos: [0, 30, 85],    look: [0, 0, 100],   holdMs: 3000 },
        { label: 'Production',     pos: [70, 30, 85],   look: [60, 0, 70],   holdMs: 3500 },
        { label: 'Assembly',       pos: [70, 20, 65],   look: [60, 2, 70],   holdMs: 3000 },
        { label: 'Storage Frames', pos: [85, 30, 75],   look: [75, 5, 85],   holdMs: 3000 },
        { label: 'Push Carts',     pos: [60, 15, 55],   look: [58, 1, 63],   holdMs: 2500 },
        { label: 'Forklifts',      pos: [20, 20, 10],   look: [0, 1, 0],     holdMs: 3000 },
        { label: 'Final Overview',  pos: [55, 120, 65],  look: [0, 0, 0],     holdMs: 3000 },
      ];
      const TOUR_FLY_MS = 2000; // transition time between stops

      let _tourActive = false;
      let _tourOverlay = null;

      const handleVideoTour = async () => {
        if (_tourActive) return;
        _tourActive = true;
        const canvasEl = renderer.domElement;

        // Create overlay for tour label
        _tourOverlay = document.createElement('div');
        Object.assign(_tourOverlay.style, {
          position: 'absolute', top: '16px', left: '50%', transform: 'translateX(-50%)',
          padding: '10px 28px', background: 'rgba(0,0,0,0.75)', color: '#66eeff',
          fontSize: '22px', fontWeight: 'bold', borderRadius: '8px', zIndex: '9999',
          fontFamily: 'Arial, sans-serif', pointerEvents: 'none',
          border: '2px solid #44ccff', letterSpacing: '1px',
          transition: 'opacity 0.4s',
        });
        _tourOverlay.textContent = 'Starting Tour...';
        (canvasEl.parentElement || document.body).appendChild(_tourOverlay);

        // Recording indicator
        const recDot = document.createElement('div');
        Object.assign(recDot.style, {
          position: 'absolute', top: '16px', right: '16px',
          padding: '8px 16px', background: 'rgba(200,0,0,0.85)', color: '#fff',
          fontSize: '15px', fontWeight: 'bold', borderRadius: '6px', zIndex: '9999',
          fontFamily: 'Arial, sans-serif', pointerEvents: 'none',
        });
        recDot.innerHTML = '&#9679; REC';
        (canvasEl.parentElement || document.body).appendChild(recDot);

        // Start MediaRecorder
        const stream = canvasEl.captureStream(30); // 30 fps
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
            ? 'video/webm;codecs=vp8'
            : 'video/webm';
        const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
        const chunks = [];
        recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
        recorder.start(200); // chunk every 200ms

        // Disable orbit controls during tour
        const prevEnabled = controlsRef.current?.enabled;
        if (controlsRef.current) controlsRef.current.enabled = false;

        const sleep = ms => new Promise(r => setTimeout(r, ms));
        const flyCam = (toPos, toLook, durationMs) => {
          return new Promise(resolve => {
            const cam = cameraRef.current;
            const ctrl = controlsRef.current;
            cameraAnimRef.current = {
              fromPos: cam.position.clone(),
              toPos: new THREE.Vector3(...toPos),
              fromTarget: ctrl.target.clone(),
              toTarget: new THREE.Vector3(...toLook),
              start: performance.now(),
              duration: durationMs,
            };
            setTimeout(resolve, durationMs + 50);
          });
        };

        // Run tour
        try {
          for (let i = 0; i < TOUR_STOPS.length; i++) {
            const stop = TOUR_STOPS[i];
            if (_tourOverlay) _tourOverlay.textContent = stop.label;
            await flyCam(stop.pos, stop.look, TOUR_FLY_MS);
            await sleep(stop.holdMs);
          }
        } catch (e) {
          console.warn('Tour error:', e);
        }

        // Stop recording
        recorder.stop();
        await new Promise(r => { recorder.onstop = r; });

        // Restore controls
        if (controlsRef.current) controlsRef.current.enabled = prevEnabled !== false;
        _tourActive = false;

        // Clean up overlay
        try { _tourOverlay?.remove(); } catch {} _tourOverlay = null;
        try { recDot?.remove(); } catch {}

        // Download video
        const blob = new Blob(chunks, { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `warehouse-tour-${new Date().toISOString().replace(/[:.]/g,'-')}.webm`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 5000);

        // Dispatch event so UI can update button state
        window.dispatchEvent(new CustomEvent('video-tour-done'));
      };

      window.addEventListener('start-video-tour', handleVideoTour);
      window.addEventListener('resize', handleResize);
      renderer.domElement.addEventListener('click', handleMouseClick);
      renderer.domElement.addEventListener('pointerdown', handlePointerDown);
      renderer.domElement.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('reset-view', handleResetView);
      window.addEventListener('zoom-to-area', handleZoomTo);

      try {
        resizeObserverRef.current = new ResizeObserver(() => handleResize());
        resizeObserverRef.current.observe(mount);
      } catch {}

      // Animation loop
      // Pre-allocate a pool of breadcrumb materials to avoid per-drop GC pressure.
      // Each entry: { mat: MeshBasicMaterial, inUse: bool }
      {
        const BC_POOL_SIZE = 60;
        const pool = [];
        for (let i = 0; i < BC_POOL_SIZE; i++) {
          pool.push({ mat: new THREE.MeshBasicMaterial({ color: 0xffff55, transparent: true, opacity: 0.85 }), inUse: false });
        }
        objectsRef.current._bcMatPool = pool;
      }

      // Pre-allocate reusable vectors for the animation loop (eliminates per-frame GC).
      const _animFwd   = new THREE.Vector3();
      const _animRight = new THREE.Vector3();
      const _animMove  = new THREE.Vector3();
      const _camDesired   = new THREE.Vector3();
      const _camTargetPt  = new THREE.Vector3();

      const animate = () => {
        try {
          animationFrameRef.current = requestAnimationFrame(animate);
          const nowTime = performance.now();
          const dt = lastTimeRef.current ? Math.min(0.1, (nowTime - lastTimeRef.current) / 1000) : 1 / 60;
          lastTimeRef.current = nowTime;
          // ── Smooth camera fly-to animation ──────────────────
          const camAnim = cameraAnimRef.current;
          if (camAnim) {
            const elapsed = nowTime - camAnim.start;
            const t = Math.min(1, elapsed / camAnim.duration);
            const e = easeInOut(t);
            camera.position.lerpVectors(camAnim.fromPos, camAnim.toPos, e);
            if (controlsRef.current) {
              controlsRef.current.target.lerpVectors(camAnim.fromTarget, camAnim.toTarget, e);
            }
            if (t >= 1) cameraAnimRef.current = null;
          }
          if (controlsRef.current) controlsRef.current.update();

          // ── Keyboard WASD / Arrow smooth pan + Q/E height ────
          try {
            const ks = objectsRef.current._keyState;
            if (ks && controlsRef.current) {
              const PAN_SPEED = 40;   // units per second
              const ctrl = controlsRef.current;
              // Build forward / right vectors in world XZ plane
              camera.getWorldDirection(_animFwd);
              _animFwd.y = 0; _animFwd.normalize();
              _animRight.crossVectors(_animFwd, camera.up).normalize();
              let dx = 0, dz = 0, dy = 0;
              if (ks.w || ks.ArrowUp)    { dx += _animFwd.x; dz += _animFwd.z; }
              if (ks.s || ks.ArrowDown)  { dx -= _animFwd.x; dz -= _animFwd.z; }
              if (ks.a || ks.ArrowLeft)  { dx -= _animRight.x; dz -= _animRight.z; }
              if (ks.d || ks.ArrowRight) { dx += _animRight.x; dz += _animRight.z; }
              if (ks.q)                  { dy += 1; }
              if (ks.e)                  { dy -= 1; }
              if (dx || dz || dy) {
                _animMove.set(dx, dy, dz).normalize().multiplyScalar(PAN_SPEED * dt);
                camera.position.add(_animMove);
                ctrl.target.add(_animMove);
              }
            }
          } catch {}
          // (Removed tote animation along helix)

          // Per-frame forklift lift smoothing and animations
          try {
            const fkMap = objectsRef.current.forkliftMap;
            if (fkMap && fkMap.size) {
              const tsec = performance.now() / 1000;
              fkMap.forEach(entry => {
                // ── Per-frame position interpolation (delta-time based, 240fps ready) ──
                try {
                  const forklift = entry._fkData;
                  if (forklift) {
                    const gp = entry.group.position;
                    const nowTs = Date.now();
                    let nextX = gp.x;
                    let nextZ = gp.z;
                    let isOnPath = false;
                    const pathArr = Array.isArray(forklift.path) ? forklift.path : null;
                    if (pathArr && pathArr.length >= 2 && forklift.status === 'moving') {
                      isOnPath = true;
                      if (!entry._lastPathIdx) entry._lastPathIdx = 0;
                      let lo = Math.max(0, entry._lastPathIdx - 1);
                      while (lo < pathArr.length - 1 && pathArr[lo + 1].timestamp <= nowTs) lo++;
                      entry._lastPathIdx = lo;
                      const hi = Math.min(lo + 1, pathArr.length - 1);
                      const prevStep = pathArr[lo];
                      const nextStep = pathArr[hi];
                      if (prevStep && nextStep) {
                        if (lo === hi) {
                          nextX = nextStep.x;
                          nextZ = nextStep.y;
                        } else {
                          const span = Math.max(1, nextStep.timestamp - prevStep.timestamp);
                          const t = THREE.MathUtils.clamp((nowTs - prevStep.timestamp) / span, 0, 1);
                          // Smooth-step for buttery sub-frame interpolation
                          const ss = t * t * (3 - 2 * t);
                          nextX = prevStep.x + (nextStep.x - prevStep.x) * ss;
                          nextZ = prevStep.y + (nextStep.y - prevStep.y) * ss;
                        }
                      }
                    } else {
                      nextX = Number.isFinite(forklift.x) ? forklift.x : gp.x;
                      nextZ = Number.isFinite(forklift.y) ? forklift.y : gp.z;
                    }
                    // Delta-time safe position convergence
                    const posAlpha = dtLerp(MOVE_RATE, dt);
                    if (isOnPath) {
                      gp.x = THREE.MathUtils.lerp(gp.x, nextX, posAlpha);
                      gp.z = THREE.MathUtils.lerp(gp.z, nextZ, posAlpha);
                    } else {
                      // Idle: snap directly
                      const dx = Math.abs(gp.x - nextX);
                      const dz = Math.abs(gp.z - nextZ);
                      if (dx > 0.5 || dz > 0.5) {
                        gp.x = nextX;
                        gp.z = nextZ;
                        entry.lastPos.set(gp.x, gp.y, gp.z);
                      }
                    }
                    // Face movement direction
                    if (!entry._targetPos) entry._targetPos = new THREE.Vector3();
                    if (!entry._moveDir) entry._moveDir = new THREE.Vector3();
                    const targetPos = entry._targetPos.set(gp.x, gp.y, gp.z);
                    const moveDir = entry._moveDir.copy(targetPos).sub(entry.lastPos);
                    const moveDist = moveDir.length();
                    if (moveDist > 0.0005) {
                      entry.desiredHeading = Math.atan2(moveDir.x, moveDir.z);
                      // Accurate wheel rotation based on distance traveled
                      const wheelDelta = moveDist / WHEEL_RADIUS;
                      entry._wheelRot = (entry._wheelRot || 0) + wheelDelta;
                      (entry.wheels || []).forEach(wg => {
                        try {
                          // Rotate the cylinder mesh inside the wheel group
                          const wMesh = wg.children[0];
                          if (wMesh) wMesh.rotation.x = -entry._wheelRot;
                        } catch {}
                      });
                      // Smoothed speed with acceleration curve (dt-based)
                      const estSpeed = moveDist / Math.max(dt, 0.001);
                      const accelAlpha = dtLerp(ACCEL_SMOOTH, dt);
                      entry._speed = THREE.MathUtils.lerp(entry._speed || 0, estSpeed, accelAlpha);
                      entry.lastPos.copy(targetPos);
                      entry.stallFrames = 0;
                    } else {
                      entry.stallFrames = Math.min(120, (entry.stallFrames || 0) + 1);
                      const decelAlpha = dtLerp(DECEL_SMOOTH, dt);
                      entry._speed = THREE.MathUtils.lerp(entry._speed || 0, 0, decelAlpha);
                    }
                  }
                } catch {}
                // ── End position interpolation ──

                if (entry && entry.carriage && typeof entry.liftTargetY === 'number') {
                  const cur = entry.carriage.position.y;
                  const target = entry.liftTargetY;
                  const smooth = target > cur ? LIFT_SMOOTH_UP : LIFT_SMOOTH_DOWN;
                  const next = THREE.MathUtils.lerp(cur, target, smooth);
                  entry.carriage.position.y = next;
                  if (entry.ghostMesh) {
                    const visible = (target > FORK_BASE_LIFT + 0.05);
                    entry.ghostMesh.visible = visible;
                  }
                  if (entry.glowMesh) {
                    const active = (target > FORK_BASE_LIFT + 0.05);
                    entry.glowMesh.visible = active;
                    if (active) {
                      const phase = (Math.sin(tsec * GLOW_PULSE_SPEED) + 1) / 2;
                      const opacity = GLOW_MIN_OPACITY + (GLOW_MAX_OPACITY - GLOW_MIN_OPACITY) * phase;
                      entry.glowMesh.material.opacity = opacity;
                    }
                  }
                }
                // Keep forklift chassis grounded
                entry.group.position.y = 0;
                // Smooth yaw, lean, bob, suspension, headlights & arrow (all dt-based)
                try {
                  const curYaw = entry.group.rotation.y || 0;
                  const desired = Number.isFinite(entry.desiredHeading) ? entry.desiredHeading : curYaw;
                  let diff = desired - curYaw; diff = Math.atan2(Math.sin(diff), Math.cos(diff));
                  const yawAlpha = dtLerp(ROTATE_RATE, dt);
                  const newYaw = curYaw + diff * yawAlpha;
                  entry.group.rotation.y = newYaw;

                  const spd = entry._speed || 0;

                  if (entry.bodyMesh) {
                    // Body lean while turning (dt-based)
                    const targetLean = THREE.MathUtils.clamp(-diff * LEAN_FACTOR, -LEAN_MAX, LEAN_MAX);
                    const leanAlpha = dtLerp(LEAN_RATE, dt);
                    entry.bodyMesh.rotation.z = THREE.MathUtils.lerp(entry.bodyMesh.rotation.z || 0, targetLean, leanAlpha);

                    // Vertical bob from speed
                    entry._bobPhase = (entry._bobPhase || 0) + spd * (BOB_SPEED * dt);
                    const bobAmp = Math.min(BOB_MAX, spd * 0.012);
                    const baseY = 1.1;
                    entry.bodyMesh.position.y = baseY + Math.sin(entry._bobPhase || 0) * bobAmp;

                    // Suspension micro-oscillation (higher frequency, smaller amplitude)
                    if (spd > 0.3) {
                      entry._suspPhase = (entry._suspPhase || 0) + SUSPENSION_FREQ * Math.PI * 2 * dt;
                      const suspOffset = Math.sin(entry._suspPhase) * SUSPENSION_AMP * Math.min(1, spd * 0.15);
                      entry.group.position.y = suspOffset;
                    } else {
                      // Settle suspension
                      entry.group.position.y *= (1 - dtLerp(4.0, dt));
                    }
                  }

                  // Headlights: bright when moving, dim when idle
                  try {
                    if (entry.headlightL && entry.headlightR) {
                      const hlIntensity = spd > 0.2 ? 1.2 : 0.3;
                      entry.headlightL.material.emissiveIntensity = THREE.MathUtils.lerp(
                        entry.headlightL.material.emissiveIntensity, hlIntensity, dtLerp(3.0, dt));
                      entry.headlightR.material.emissiveIntensity = entry.headlightL.material.emissiveIntensity;
                    }
                  } catch {}

                  if (entry.beacon) {
                    const moving = entry.group?.userData?.forklift?.status === 'moving';
                    entry.beacon.visible = !!moving;
                    if (moving) {
                      const p = (Math.sin(nowTime * 0.001 * BEACON_PULSE_SPEED) + 1) / 2;
                      entry.beacon.material.emissiveIntensity = 0.4 + 0.8 * p;
                    }
                  }
                  if (entry.arrow) {
                    const showArrow = spd > 0.05 || (entry.pathLine != null);
                    entry.arrow.visible = !!showArrow;
                    if (showArrow) {
                      const yaw = entry.group.rotation.y;
                      const adx = Math.sin(yaw) * 2.6;
                      const adz = Math.cos(yaw) * 2.6;
                      entry.arrow.position.set(entry.group.position.x + adx, 0.06, entry.group.position.z + adz);
                      entry.arrow.rotation.y = yaw;
                      const pulse = 0.85 + 0.3 * (0.5 + 0.5 * Math.sin(nowTime * 0.004));
                      entry.arrow.scale.setScalar(pulse);
                    }
                  }
                } catch {}

                // Breadcrumbs (shared geo/mat to avoid GC pressure)
                try {
                  const grp = objectsRef.current.breadcrumbGroup;
                  if (grp) {
                    if (!objectsRef.current._bcGeo) {
                      objectsRef.current._bcGeo = new THREE.SphereGeometry(0.25, 6, 6);
                    }
                    const bcGeo = objectsRef.current._bcGeo;
                    const now = performance.now();
                    fkMap.forEach(e => {
                      if (!e || !e.group || !e.group.userData || !e.group.userData.forklift) return;
                      const f = e.group.userData.forklift;
                      if (!e._breadcrumbLastPos) e._breadcrumbLastPos = e.group.position.clone();
                      if (!e._breadcrumbLastDrop) e._breadcrumbLastDrop = now;
                      const distSince = e._breadcrumbLastPos.distanceTo(e.group.position);
                      if (f.status === 'moving' && (distSince > 1.5 || (now - e._breadcrumbLastDrop) > 1500)) {
                        // Acquire material from pool; fall back to fresh alloc if pool exhausted
                        const pool = objectsRef.current._bcMatPool;
                        const poolEntry = pool ? pool.find(p => !p.inUse) : null;
                        if (poolEntry) { poolEntry.inUse = true; poolEntry.mat.opacity = 0.85; }
                        const sphMat = poolEntry ? poolEntry.mat : new THREE.MeshBasicMaterial({ color: 0xffff55, transparent: true, opacity: 0.85 });
                        const dot = new THREE.Mesh(bcGeo, sphMat);
                        dot.userData.poolEntry = poolEntry || null;
                        dot.position.set(e.group.position.x, 0.2, e.group.position.z);
                        dot.userData.birth = now;
                        dot.frustumCulled = true;
                        grp.add(dot);
                        e._breadcrumbLastPos.copy(e.group.position);
                        e._breadcrumbLastDrop = now;
                      }
                    });
                    // fade and prune
                    for (let i = grp.children.length - 1; i >= 0; i--) {
                      const child = grp.children[i];
                      if (!child.userData.birth) continue;
                      const age = now - child.userData.birth;
                      if (age > 5500) {
                        try {
                          grp.remove(child);
                          const pe = child.userData.poolEntry;
                          if (pe) pe.inUse = false; // return to pool
                          else child.material?.dispose?.();
                        } catch {}
                      } else if (age > 3000) {
                        const t = (age - 3000) / 2500;
                        if (child.material && child.material.opacity !== undefined) child.material.opacity = 0.85 * (1 - t);
                      }
                    }
                  }
                } catch {}
              });

              // Camera follow selected forklift
              try {
                if (followSelectedRef.current && selectedForkliftIdRef.current) {
                  const entry = fkMap.get(selectedForkliftIdRef.current);
                  if (entry && entry.group && camera && controlsRef.current) {
                    const target = entry.group.position;
                    _camDesired.set(target.x + 16, 12, target.z + 18);
                    camera.position.lerp(_camDesired, 0.08);
                    _camTargetPt.set(target.x, 1.2, target.z);
                    controlsRef.current.target.lerp(_camTargetPt, 0.12);
                    controlsRef.current.update();
                  }
                }
              } catch {}

              // Debug snapshot (throttled to every 30 frames)
              try {
                if (!objectsRef.current._snapFrame) objectsRef.current._snapFrame = 0;
                objectsRef.current._snapFrame++;
                if (objectsRef.current._snapFrame % 30 === 0) {
                  const snap = [];
                  fkMap.forEach(e => {
                    if (!e || !e.group || !e.group.userData || !e.group.userData.forklift) return;
                    const f = e.group.userData.forklift;
                    snap.push({
                      id: f.id,
                      x: f.x, y: f.y, status: f.status,
                      targetBin: f.targetBin,
                      atTarget: f.atTarget,
                      desiredLift: e.liftTargetY,
                      carriageY: e.carriage ? +e.carriage.position.y.toFixed(3) : null
                    });
                  });
                  if (snap.length) { window.__LAST_FORKLIFTS = snap; }
                }
              } catch {}
            }
          } catch {}

          // ── Animate Robotic Assembly Line (state-machine) ──────────
          try {
            const arms = objectsRef.current._roboticArms;
            const asmLine = objectsRef.current._assemblyLine;
            const wps = objectsRef.current._workpieces;
            if (arms && arms.length && asmLine && wps) {
              const convZ = asmLine.conveyorZ;
              const conveLeft = asmLine.px - asmLine.armSpacing - 5;
              const conveRight = asmLine.px + asmLine.armSpacing + 8;
              const stopZones = asmLine.stopZones;

              // ── 1) Move workpieces along conveyor ───────────────
              for (let i = wps.length - 1; i >= 0; i--) {
                const wp = wps[i];
                if (wp._held) continue;
                // Check if workpiece should stop at its next station
                const ns = wp.nextStation;
                if (ns < stopZones.length) {
                  const stopX = stopZones[ns];
                  if (wp.mesh.position.x >= stopX - 0.3) {
                    wp.mesh.position.x = stopX;
                    wp.stopped = true;
                    continue;
                  }
                }
                wp.stopped = false;
                wp.mesh.position.x += asmLine.conveyorSpeed * dt;
                // Remove finished workpieces that exit right end
                if (wp.mesh.position.x > conveRight + 3) {
                  scene.remove(wp.mesh);
                  if (wp.mat) wp.mat.dispose();
                  wps.splice(i, 1);
                }
              }

              // ── 2) Spawn new workpieces from left ──────────────
              asmLine.spawnTimer += dt;
              if (asmLine.spawnTimer >= asmLine.spawnInterval) {
                asmLine.spawnTimer = 0;
                const wp = createWorkpiece(scene, conveLeft, convZ);
                wp.nextStation = 0;
                wps.push(wp);
              }

              // ── 3) Arm state machines ──────────────────────────
              arms.forEach((arm, armIdx) => {
                arm.stateTimer += dt;
                const dur = ARM_DUR[arm.state];
                const frac = dur < 9000 ? Math.min(1, arm.stateTimer / dur) : 1;

                // ── State transitions ────────────────────────────
                if (arm.state === AS.IDLE) {
                  // Look for a stopped workpiece at this station
                  let waiting = null;
                  for (const wp of wps) {
                    if (wp.stopped && !wp._held && wp.nextStation === armIdx) {
                      waiting = wp;
                      break;
                    }
                  }
                  if (waiting) {
                    arm.holding = waiting;
                    waiting._held = true;
                    arm.pickupPos = waiting.mesh.position.clone();
                    armSetState(arm, AS.REACHING);
                  } else {
                    armApplyPose(arm, 1); // hold idle pose
                  }
                } else if (frac >= 1.0) {
                  // State completed — handle transitions
                  const prev = arm.state;
                  const next = ARM_NEXT[prev];

                  // On entering GRABBING: save pickup position for lerp
                  if (next === AS.GRABBING && arm.holding) {
                    arm.pickupPos = arm.holding.mesh.position.clone();
                  }
                  // On completing RELEASING: detach workpiece, advance station
                  if (prev === AS.RELEASING && arm.holding) {
                    const dropX = asmLine.stationDropoff[armIdx];
                    arm.holding.mesh.position.set(dropX, 1.08, convZ);
                    arm.holding._held = false;
                    arm.holding.stopped = false;
                    arm.holding.nextStation = armIdx + 1;
                    arm.holding = null;
                  }
                  armSetState(arm, next);
                }

                // ── Apply pose interpolation ─────────────────────
                if (arm.state !== AS.IDLE) {
                  armApplyPose(arm, frac);
                }

                // ── Workpiece tracking ───────────────────────────
                if (arm.holding) {
                  arm.effectorGroup.updateWorldMatrix(true, false);
                  const effWorld = new THREE.Vector3();
                  arm.effectorGroup.getWorldPosition(effWorld);
                  const effY = effWorld.y + 0.3;

                  if (arm.state === AS.REACHING) {
                    // Workpiece stays on conveyor while arm reaches
                  } else if (arm.state === AS.GRABBING) {
                    // Smooth rise: lerp from conveyor to effector
                    const t = hermite01(frac);
                    const pp = arm.pickupPos;
                    arm.holding.mesh.position.set(
                      lerpVal(pp.x, effWorld.x, t),
                      lerpVal(pp.y, effY, t),
                      lerpVal(pp.z, effWorld.z, t)
                    );
                  } else if (arm.state === AS.RELEASING) {
                    // Smooth descent: lerp from effector back to conveyor
                    const t = hermite01(frac);
                    const dropX = asmLine.stationDropoff[armIdx];
                    arm.holding.mesh.position.set(
                      lerpVal(effWorld.x, dropX, t),
                      lerpVal(effY, 1.08, t),
                      lerpVal(effWorld.z, convZ, t)
                    );
                  } else {
                    // LIFTING, WORKING, LOWERING: track effector
                    arm.holding.mesh.position.set(effWorld.x, effY, effWorld.z);
                  }
                }

                // ── Weld sparks (only during WORKING) ────────────
                if (arm.state === AS.WORKING) {
                  const sparkPulse = 0.5 + 0.5 * Math.sin(nowTime * 0.012 + armIdx * 2.0);
                  arm.sparkMesh.visible = true;
                  arm.sparkMesh.material.emissiveIntensity = 1.5 + sparkPulse * 3.5;
                  arm.sparkMesh.scale.setScalar(0.5 + sparkPulse * 0.7);
                  arm.sparkLight.intensity = 0.5 + sparkPulse * 1.5;
                } else {
                  arm.sparkMesh.visible = false;
                  arm.sparkLight.intensity = 0;
                }

                // ── LED status ───────────────────────────────────
                const isIdle = arm.state === AS.IDLE;
                arm.ledMat.color.setHex(isIdle ? 0x00ff88 : 0xffaa00);
                arm.ledMat.emissive.setHex(isIdle ? 0x00ff88 : 0xffaa00);
              });
            }
          } catch {}

          // Update film grain time
          try {
            const fgp = objectsRef.current._filmGrainPass;
            if (fgp) fgp.material.uniforms.time.value = nowTime * 0.001;
          } catch {}

          // (dust particle animation removed)

          // ── Golf Cart patrol movement + beacon pulse + label update ─────
          try {
            const gcs = objectsRef.current._golfCarts;
            if (gcs) {
              const tsec = nowTime / 1000;
              gcs.forEach(gc => {
                if (!gc || !gc.group) return;
                const p = gc._patrol;

                // ── Patrol movement ──
                if (p && p.waypoints && p.waypoints.length > 1) {
                  if (p.paused) {
                    p.pauseRemaining -= dt;
                    if (p.pauseRemaining <= 0) {
                      p.paused = false;
                      p.currentIdx = (p.currentIdx + 1) % p.waypoints.length;
                      // Update label to 'Patrolling'
                      const newStatus = 'Patrolling';
                      if (gc.group.userData._lastStatus !== newStatus && gc.group.userData._buildLabelTex) {
                        gc.group.userData._lastStatus = newStatus;
                        const oldTex = gc.group.userData._labelSpriteMat?.map;
                        gc.group.userData._labelSpriteMat.map = gc.group.userData._buildLabelTex(newStatus);
                        gc.group.userData._labelSpriteMat.needsUpdate = true;
                        if (oldTex) oldTex.dispose();
                        const asp = gc.group.userData._labelSpriteMat.map.image.width / gc.group.userData._labelSpriteMat.map.image.height;
                        gc.group.userData._labelSprite.scale.set(asp * 2.4, 2.4, 1);
                      }
                    }
                  } else {
                    const wp = p.waypoints[p.currentIdx];
                    const gp = gc.group.position;
                    const dx = wp.x - gp.x;
                    const dz = wp.z - gp.z;
                    const dist = Math.sqrt(dx * dx + dz * dz);

                    if (dist < 0.5) {
                      // Arrived at waypoint — pause briefly
                      p.paused = true;
                      p.pauseRemaining = GC_PAUSE_TIME;
                      // Update label to 'Stopped'
                      const wpIdx = p.currentIdx + 1;
                      const newStatus = `Stopped (WP ${wpIdx}/${p.waypoints.length})`;
                      if (gc.group.userData._buildLabelTex && gc.group.userData._lastStatus !== newStatus) {
                        gc.group.userData._lastStatus = newStatus;
                        const oldTex = gc.group.userData._labelSpriteMat?.map;
                        gc.group.userData._labelSpriteMat.map = gc.group.userData._buildLabelTex(newStatus);
                        gc.group.userData._labelSpriteMat.needsUpdate = true;
                        if (oldTex) oldTex.dispose();
                        const asp = gc.group.userData._labelSpriteMat.map.image.width / gc.group.userData._labelSpriteMat.map.image.height;
                        gc.group.userData._labelSprite.scale.set(asp * 2.4, 2.4, 1);
                      }
                    } else {
                      // Move toward waypoint
                      const step = Math.min(GC_PATROL_SPEED * dt, dist);
                      gp.x += (dx / dist) * step;
                      gp.z += (dz / dist) * step;

                      // Smooth heading (turn toward waypoint)
                      const targetHeading = Math.atan2(dx, dz);
                      let headingDiff = targetHeading - p.heading;
                      // Normalise to [-PI, PI]
                      while (headingDiff >  Math.PI) headingDiff -= 2 * Math.PI;
                      while (headingDiff < -Math.PI) headingDiff += 2 * Math.PI;
                      const turnStep = GC_TURN_RATE * dt;
                      if (Math.abs(headingDiff) < turnStep) {
                        p.heading = targetHeading;
                      } else {
                        p.heading += Math.sign(headingDiff) * turnStep;
                      }
                      gc.group.rotation.y = p.heading;
                    }
                  }
                }

                // ── Beacon pulse ──
                const beacon = gc.group.userData._beacon;
                const bMat = gc.group.userData._beaconMat;
                if (beacon && bMat) {
                  const pulse = 0.5 + 0.5 * Math.sin(tsec * 5.0);
                  bMat.emissiveIntensity = 0.4 + pulse * 1.2;
                  bMat.opacity = 0.5 + pulse * 0.5;
                  beacon.scale.setScalar(0.9 + pulse * 0.25);
                }
                // ── Ground ring pulse ──
                const gRing = gc.group.userData._groundRing;
                if (gRing) {
                  gRing.material.opacity = 0.25 + 0.25 * Math.sin(tsec * 3.0);
                  gRing.rotation.z = tsec * 0.3;
                }
              });
            }
          } catch {}

          // Render
          if (composerRef.current) composerRef.current.render();
          else renderer.render(scene, camera);
        } catch (e) {
          console.error('Render loop error:', e);
        }
      };
      animate();

      // Cleanup
      return () => {
        // Remove keyboard listeners
        try {
          const kd = objectsRef.current._onKeyDown;
          const ku = objectsRef.current._onKeyUp;
          if (kd) window.removeEventListener('keydown', kd);
          if (ku) window.removeEventListener('keyup',   ku);
        } catch {}
        window.removeEventListener('start-video-tour', handleVideoTour);
        window.removeEventListener('resize', handleResize);
        window.removeEventListener('reset-view', handleResetView);
        window.removeEventListener('zoom-to-area', handleZoomTo);
        window.removeEventListener('pointerup', handlePointerUp);
        if (renderer.domElement) {
          try { renderer.domElement.removeEventListener('click', handleMouseClick); } catch {}
          try { renderer.domElement.removeEventListener('pointerdown', handlePointerDown); } catch {}
          try { renderer.domElement.removeEventListener('pointermove', handlePointerMove); } catch {}
          if (renderer.domElement.parentElement) {
            try { renderer.domElement.parentElement.removeChild(renderer.domElement); } catch {}
          }
        }
        // No bins layer to dispose in reverted state
        if (resizeObserverRef.current) {
          try { resizeObserverRef.current.disconnect(); } catch {}
          resizeObserverRef.current = null;
        }
        if (animationFrameRef.current) {
          cancelAnimationFrame(animationFrameRef.current);
        }
        if (controlsRef.current) {
          try { controlsRef.current.dispose(); } catch {}
          controlsRef.current = null;
        }
        // Remove dynamic labels groups
        try {
          if (objectsRef.current.rackLabels) scene.remove(objectsRef.current.rackLabels);
          if (objectsRef.current.productionLabels) scene.remove(objectsRef.current.productionLabels);
          if (objectsRef.current.hanelTower) scene.remove(objectsRef.current.hanelTower);
        } catch {}
        // Remove robotic assembly line
        try {
          const arms = objectsRef.current._roboticArms;
          if (arms) {
            arms.forEach(a => { scene.remove(a.group); a._materials.forEach(m => m.dispose()); });
            objectsRef.current._roboticArms = null;
          }
          const ct = objectsRef.current._conveyorTable;
          if (ct) { scene.remove(ct.group); ct._materials.forEach(m => m.dispose()); objectsRef.current._conveyorTable = null; }
          const wps = objectsRef.current._workpieces;
          if (wps) { wps.forEach(w => { scene.remove(w.mesh); if (w.mat) w.mat.dispose(); }); objectsRef.current._workpieces = null; }
          objectsRef.current._assemblyLine = null;
        } catch {}
        // Remove push carts
        try {
          const carts = objectsRef.current._pushCarts;
          if (carts) {
            carts.forEach(c => { scene.remove(c.group); c._materials.forEach(m => m.dispose()); });
            objectsRef.current._pushCarts = null;
          }
        } catch {}
        // Remove storage frames
        try {
          const frames = objectsRef.current._storageFrames;
          if (frames) {
            frames.forEach(f => { scene.remove(f.group); f._materials.forEach(m => m.dispose()); });
            objectsRef.current._storageFrames = null;
          }
        } catch {}
        // Remove golf carts
        try {
          const gcs = objectsRef.current._golfCarts;
          if (gcs) {
            gcs.forEach(g => { scene.remove(g.group); g._materials.forEach(m => m.dispose()); });
            objectsRef.current._golfCarts = null;
          }
        } catch {}
        try { renderer.dispose(); } catch {}
      };
    } catch (err) {
      console.error('Three.js initialization error:', err);
      setError(err.message);
    }
  }, []);

  // Respond to showStructure prop changes (toggle visibility)
  useEffect(() => {
    try {
      if (objectsRef.current.structureGroup) {
        objectsRef.current.structureGroup.visible = showStructure;
      }
      if (objectsRef.current.doorMeshes) {
        objectsRef.current.doorMeshes.forEach(m => { if (m && m.parent) m.parent.visible = showStructure; });
      }
      if (objectsRef.current.doorLabels) {
        objectsRef.current.doorLabels.forEach(l => { l.visible = showStructure; });
      }
      if (objectsRef.current.receivingDoorMeshes) {
        objectsRef.current.receivingDoorMeshes.forEach(m => { if (m && m.parent) m.parent.visible = showStructure; });
      }
      if (objectsRef.current.receivingDoorLabels) {
        objectsRef.current.receivingDoorLabels.forEach(l => { l.visible = showStructure; });
      }
    } catch {}
  }, [showStructure]);

  // (Removed mezzanine/chute/conveyor overlays)

  // Update bins in scene (reuse meshes for performance/stability)
  useEffect(() => {
    if (!sceneRef.current) return;
    try {
      const scene = sceneRef.current;
      const binMap = objectsRef.current.binMap;

      // Prepare materials (memoized to avoid recreation every update)
      const materials = materialsRef.current;

      const seen = new Set();
      (bins || []).forEach(bin => {
        const id = bin.id;
        seen.add(id);
        const px = Number(bin.x);
        const py = Number(bin.y);
        const pz = Number(bin.z);
        const ph = Number(bin.height);
        const safeX = Number.isFinite(px) ? px : 0;
        const safeY = (Number.isFinite(ph) ? ph : 3) / 2 + (Number.isFinite(pz) ? pz : 0);
        const safeZ = Number.isFinite(py) ? py : 0;
        const w = Number.isFinite(Number(bin.width)) ? Number(bin.width) : 2;
        const h = Number.isFinite(Number(bin.height)) ? Number(bin.height) : 3;
        const l = Number.isFinite(Number(bin.length)) ? Number(bin.length) : 2;

        let mesh = binMap.get(id);
        const isSelected = selectedBinId && id === selectedBinId;
        const isSource = sourceBinId && id === sourceBinId;
    const isDest = destBinId && id === destBinId;
    // Priority: explicit selected > source/dest > status-based
    let desiredMaterial = materials.empty;
        if (isSelected) desiredMaterial = materials.selected;
        else if (isSource && isDest) desiredMaterial = materials.selected; // same bin
        else if (isSource) desiredMaterial = materials.source;
        else if (isDest) desiredMaterial = materials.dest;
    else if (bin.status === 'occupied') desiredMaterial = materials.occupied;
    else if (bin.status === 'active') desiredMaterial = materials.active;
  else if (bin.status === 'receiving') desiredMaterial = materials.receiving;
  else if (bin.status === 'staging') desiredMaterial = materials.staging;
  else if (bin.status === 'production' || bin.status === 'prod-bin') desiredMaterial = materials.production;
  else if (bin.status === 'hanel') desiredMaterial = materials.hanel;

        if (!mesh) {
          const geometry = new THREE.BoxGeometry(l, h, w);
          mesh = new THREE.Mesh(geometry, desiredMaterial);
          mesh.castShadow = false;   // bins don't cast shadows (584 bins would thrash GPU)
          mesh.receiveShadow = true;
          mesh.frustumCulled = true;
          mesh.userData.bin = bin;
          scene.add(mesh);
          binMap.set(id, mesh);
        } else {
          // Update material reference if changed
          if (mesh.material !== desiredMaterial) {
            mesh.material = desiredMaterial;
          }
          // Update geometry dims if changed (recreate for simplicity)
          const g = mesh.geometry;
          if (
            !(g.parameters && g.parameters.width === l && g.parameters.height === h && g.parameters.depth === w)
          ) {
            if (g && typeof g.dispose === 'function') g.dispose();
            mesh.geometry = new THREE.BoxGeometry(l, h, w);
            // If outline exists, refresh its geometry
            if (mesh.userData.outline && mesh.userData.outline.geometry) {
              try {
                mesh.userData.outline.geometry.dispose();
              } catch {}
              mesh.userData.outline.geometry = new THREE.EdgesGeometry(mesh.geometry);
            }
          }
          mesh.userData.bin = bin;
        }
        mesh.position.set(safeX, safeY, safeZ);
        // Scale up selected/source/dest for emphasis
        if (isSelected || isSource || isDest) mesh.scale.set(1.12, 1.12, 1.12);
        else mesh.scale.set(1, 1, 1);

        // Outline highlight management
        let role = null;
        if (isSelected) role = 'selected';
        else if (isSource && isDest) role = 'selected';
        else if (isSource) role = 'source';
        else if (isDest) role = 'dest';

        const roleColor = role === 'selected' ? 0x22ff22 : role === 'source' ? 0x00ffcc : role === 'dest' ? 0xffcc00 : null;
        const hasOutline = !!mesh.userData.outline;
        const existingRole = mesh.userData.outlineRole;
        if (!roleColor) {
          if (hasOutline) {
            try {
              mesh.remove(mesh.userData.outline);
              if (mesh.userData.outline.geometry) mesh.userData.outline.geometry.dispose();
              if (mesh.userData.outline.material) mesh.userData.outline.material.dispose();
            } catch {}
            mesh.userData.outline = null;
            mesh.userData.outlineRole = null;
          }
        } else {
          if (!hasOutline || existingRole !== role) {
            if (hasOutline) {
              try {
                mesh.remove(mesh.userData.outline);
                if (mesh.userData.outline.geometry) mesh.userData.outline.geometry.dispose();
                if (mesh.userData.outline.material) mesh.userData.outline.material.dispose();
              } catch {}
            }
            const egeo = new THREE.EdgesGeometry(mesh.geometry);
            const emat = new THREE.LineBasicMaterial({ color: roleColor });
            const outline = new THREE.LineSegments(egeo, emat);
            outline.renderOrder = 2;
            outline.userData.bin = bin;
            mesh.add(outline);
            mesh.userData.outline = outline;
            mesh.userData.outlineRole = role;
          } else {
            // ensure outline color matches role
            if (mesh.userData.outline && mesh.userData.outline.material && mesh.userData.outline.material.color) {
              mesh.userData.outline.material.color.setHex(roleColor);
            }
          }
        }
      });

      // Remove stale bins
      for (const [id, mesh] of binMap.entries()) {
        if (!seen.has(id)) {
          try {
            scene.remove(mesh);
            if (mesh.geometry && typeof mesh.geometry.dispose === 'function') mesh.geometry.dispose();
            if (mesh.userData && mesh.userData.outline) {
              try {
                mesh.remove(mesh.userData.outline);
                if (mesh.userData.outline.geometry) mesh.userData.outline.geometry.dispose();
                if (mesh.userData.outline.material) mesh.userData.outline.material.dispose();
              } catch {}
            }
            // material may be shared; do not dispose here
          } catch {}
          binMap.delete(id);
        }
      }
      // Maintain legacy array for other logic
      objectsRef.current.binMeshes = Array.from(binMap.values());
    } catch (err) {
      console.error('Error updating bins:', err);
    }
  }, [bins, selectedBinId, sourceBinId, destBinId]);

  // Memoized materials (once per component instance) - cinematic PBR quality
  const materialsRef = useRef(null);
  if (!materialsRef.current) {
    const mkMat = (color, opts = {}) => new THREE.MeshPhysicalMaterial({
      color,
      metalness: opts.metalness ?? 0.15,
      roughness: opts.roughness ?? 0.45,
      emissive: opts.emissive ?? 0x000000,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      envMapIntensity: opts.envMapIntensity ?? 0.8,
      ...opts
    });
    materialsRef.current = {
      empty:       mkMat(0x4a5568, { roughness: 0.55, metalness: 0.12, clearcoat: 0.3, clearcoatRoughness: 0.4 }),
      occupied:    mkMat(0xef4444, { emissive: 0x550000, emissiveIntensity: 0.22, metalness: 0.12 }),
      active:      mkMat(0x3b82f6, { emissive: 0x001155, emissiveIntensity: 0.28, metalness: 0.14 }),
      selected:    mkMat(0x22c55e, { emissive: 0x005500, emissiveIntensity: 0.38, metalness: 0.20 }),
      source:      mkMat(0x06d6a0, { emissive: 0x005544, emissiveIntensity: 0.28, metalness: 0.16 }),
      dest:        mkMat(0xfbbf24, { emissive: 0x553300, emissiveIntensity: 0.28, metalness: 0.16 }),
      door:        mkMat(0xb8a038, { roughness: 0.35, metalness: 0.30, envMapIntensity: 1.0 }),
      receiving:   mkMat(0x22d3ee, { emissive: 0x004455, emissiveIntensity: 0.22, metalness: 0.14 }),
      staging:     mkMat(0x34d399, { emissive: 0x003322, emissiveIntensity: 0.18, metalness: 0.12 }),
      production:  mkMat(0xa78bfa, { emissive: 0x220044, emissiveIntensity: 0.28, metalness: 0.15 }),
      hanel:       mkMat(0x00bcd4, { emissive: 0x005566, emissiveIntensity: 0.45, metalness: 0.55, roughness: 0.18, clearcoat: 0.6, clearcoatRoughness: 0.1, envMapIntensity: 1.5 }),
    };
  }

  // Update forklifts in scene (reuse groups and optionally update path)
  useEffect(() => {
    if (!sceneRef.current) return;
    try {
      const scene = sceneRef.current;
      const fkMap = objectsRef.current.forkliftMap;

      // Materials (memoized via ref to avoid re-creation per update)
      if (!objectsRef.current._fkMaterials) {
        objectsRef.current._fkMaterials = {
          idle: new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.3, roughness: 0.35, envMapIntensity: 0.8 }),
          moving: new THREE.MeshStandardMaterial({ color: 0x3b82f6, metalness: 0.25, roughness: 0.4, emissive: 0x001144, emissiveIntensity: 0.2, envMapIntensity: 0.8 }),
          selected: new THREE.MeshStandardMaterial({ color: 0x22c55e, metalness: 0.25, roughness: 0.35, emissive: 0x003300, emissiveIntensity: 0.25, envMapIntensity: 0.8 })
        };
      }
      const materials = objectsRef.current._fkMaterials;

      const seen = new Set();
      (forklifts || []).forEach(forklift => {
        const id = forklift.id;
        seen.add(id);
        let entry = fkMap.get(id);
        const isSelected = selectedForkliftId && id === selectedForkliftId;

        if (!entry) {
          // Build group
          const group = new THREE.Group();

          // ── Contact shadow (fake soft shadow disc under forklift) ──
          try {
            const cShadowGeo = new THREE.PlaneGeometry(4.5, 5.5);
            const cShadowMat = new THREE.MeshBasicMaterial({
              color: 0x000000, transparent: true, opacity: 0.32,
              depthWrite: false, side: THREE.DoubleSide
            });
            const contactShadow = new THREE.Mesh(cShadowGeo, cShadowMat);
            contactShadow.rotation.x = -Math.PI / 2;
            contactShadow.position.y = 0.03;
            contactShadow.renderOrder = -1;
            group.add(contactShadow);
          } catch {}

          // ── Chassis / main body (lower slab) ──
          const chassisGeo = new THREE.BoxGeometry(2.1, 0.5, 4.2);
          const chassisMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.75, metalness: 0.2 });
          const chassis = new THREE.Mesh(chassisGeo, chassisMat);
          chassis.position.set(0, 0.35, 0);
          chassis.castShadow = true; chassis.receiveShadow = true;
          group.add(chassis);

          // ── Body / cab housing ──
          const bodyGeometry = new THREE.BoxGeometry(1.9, 1.0, 2.4);
          const bodyMesh = new THREE.Mesh(bodyGeometry, materials.idle);
          bodyMesh.position.set(0, 1.1, -0.6);
          bodyMesh.castShadow = true;
          group.add(bodyMesh);

          // ── Cab canopy (transparent glass roof) ──
          try {
            const canopyGeo = new THREE.BoxGeometry(1.85, 0.12, 2.3);
            const canopyMat = new THREE.MeshPhysicalMaterial({ color: 0x88ccff, metalness: 0.0, roughness: 0.1, transmission: 0.7, thickness: 0.3, transparent: true, opacity: 0.5, depthWrite: false });
            const canopy = new THREE.Mesh(canopyGeo, canopyMat);
            canopy.position.set(0, 1.66, -0.6);
            canopy.castShadow = false;
            group.add(canopy);
          } catch {}

          // ── Cab pillars (4 vertical posts) ──
          try {
            const pillarGeo = new THREE.BoxGeometry(0.08, 0.55, 0.08);
            const pillarMat = new THREE.MeshStandardMaterial({ color: 0x444444, metalness: 0.4, roughness: 0.5 });
            [[-0.88, -1.7], [-0.88, 0.45], [0.88, -1.7], [0.88, 0.45]].forEach(([px, pz]) => {
              const p = new THREE.Mesh(pillarGeo, pillarMat);
              p.position.set(px, 1.38, pz);
              p.castShadow = true;
              group.add(p);
            });
          } catch {}

          // ── Counterweight (rear block, heavier look) ──
          try {
            const cwGeo = new THREE.BoxGeometry(1.8, 0.9, 0.8);
            const cwMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.85, metalness: 0.3 });
            const cw = new THREE.Mesh(cwGeo, cwMat);
            cw.position.set(0, 0.75, -2.0);
            cw.castShadow = true;
            group.add(cw);
          } catch {}

          // ── Exhaust stack ──
          try {
            const exGeo = new THREE.CylinderGeometry(0.06, 0.08, 0.7, 8);
            const exMat = new THREE.MeshStandardMaterial({ color: 0x555555, metalness: 0.5, roughness: 0.4 });
            const exhaust = new THREE.Mesh(exGeo, exMat);
            exhaust.position.set(-0.7, 1.9, -1.5);
            exhaust.castShadow = true;
            group.add(exhaust);
          } catch {}

          // ── Seat ──
          try {
            const seatGeo = new THREE.BoxGeometry(0.6, 0.55, 0.5);
            const seatMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.9, metalness: 0.0 });
            const seat = new THREE.Mesh(seatGeo, seatMat);
            seat.position.set(0, 0.88, -0.4);
            group.add(seat);
            // seat back
            const backGeo = new THREE.BoxGeometry(0.55, 0.5, 0.1);
            const back = new THREE.Mesh(backGeo, seatMat);
            back.position.set(0, 1.18, -0.65);
            group.add(back);
          } catch {}

          // ── Steering column + wheel ──
          try {
            const colGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.5, 8);
            const colMat = new THREE.MeshStandardMaterial({ color: 0x333333 });
            const col = new THREE.Mesh(colGeo, colMat);
            col.position.set(0, 1.2, 0.1);
            col.rotation.x = -0.45;
            group.add(col);
            const swGeo = new THREE.TorusGeometry(0.15, 0.025, 8, 16);
            const swMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 });
            const sw = new THREE.Mesh(swGeo, swMat);
            sw.position.set(0, 1.42, 0.3);
            sw.rotation.x = -0.45;
            group.add(sw);
          } catch {}

          // ── Headlights (two small emissive spheres) ──
          let headlightL = null, headlightR = null;
          try {
            const hlGeo = new THREE.SphereGeometry(0.12, 12, 12);
            const hlMat = new THREE.MeshStandardMaterial({ color: 0xffffee, emissive: 0xffffaa, emissiveIntensity: 0.8, roughness: 0.2, metalness: 0.0 });
            headlightL = new THREE.Mesh(hlGeo, hlMat);
            headlightL.position.set(-0.7, 0.75, 1.9);
            group.add(headlightL);
            headlightR = new THREE.Mesh(hlGeo, hlMat);
            headlightR.position.set(0.7, 0.75, 1.9);
            group.add(headlightR);
          } catch {}

          // ── Tail / brake lights ──
          try {
            const tlGeo = new THREE.BoxGeometry(0.18, 0.12, 0.06);
            const tlMat = new THREE.MeshStandardMaterial({ color: 0xff2200, emissive: 0xff1100, emissiveIntensity: 0.4 });
            const tl1 = new THREE.Mesh(tlGeo, tlMat);
            tl1.position.set(-0.8, 0.85, -2.38);
            group.add(tl1);
            const tl2 = new THREE.Mesh(tlGeo, tlMat);
            tl2.position.set(0.8, 0.85, -2.38);
            group.add(tl2);
          } catch {}

          // ── Side reflectors ──
          try {
            const refGeo = new THREE.BoxGeometry(0.04, 0.12, 0.22);
            const refMatL = new THREE.MeshStandardMaterial({ color: 0xff8800, emissive: 0xff6600, emissiveIntensity: 0.2 });
            const refMatR = new THREE.MeshStandardMaterial({ color: 0xff8800, emissive: 0xff6600, emissiveIntensity: 0.2 });
            const rl = new THREE.Mesh(refGeo, refMatL);
            rl.position.set(-1.07, 0.7, 0.0);
            group.add(rl);
            const rr = new THREE.Mesh(refGeo, refMatR);
            rr.position.set(1.07, 0.7, 0.0);
            group.add(rr);
          } catch {}

          // Roof beacon (emissive)
          let beacon = null;
          try {
            const beaconGeo = new THREE.SphereGeometry(0.18, 16, 16);
            const beaconMat = new THREE.MeshStandardMaterial({ color: 0xff6600, emissive: 0xff5500, emissiveIntensity: 0.6, roughness: 0.4, metalness: 0.2 });
            beacon = new THREE.Mesh(beaconGeo, beaconMat);
            beacon.position.set(0.0, 1.82, -0.6);
            beacon.castShadow = false;
            group.add(beacon);
          } catch {}

          // ── Mast (vertical column at front) ──
          const mastHeight = 10;
          const mastGeo = new THREE.BoxGeometry(0.25, mastHeight, 0.25);
          const mastMat = new THREE.MeshStandardMaterial({ color: 0x555555, metalness: 0.3, roughness: 0.5 });
          const mast = new THREE.Mesh(mastGeo, mastMat);
          mast.position.set(0, mastHeight / 2, 1.5);
          mast.castShadow = true; mast.receiveShadow = true;
          group.add(mast);

          // ── Hydraulic cylinders (two slim cylinders alongside mast) ──
          try {
            const hcGeo = new THREE.CylinderGeometry(0.035, 0.035, mastHeight * 0.7, 8);
            const hcMat = new THREE.MeshStandardMaterial({ color: 0xaaaaaa, metalness: 0.6, roughness: 0.3 });
            const hcL = new THREE.Mesh(hcGeo, hcMat);
            hcL.position.set(-0.2, mastHeight * 0.35, 1.5);
            group.add(hcL);
            const hcR = new THREE.Mesh(hcGeo, hcMat);
            hcR.position.set(0.2, mastHeight * 0.35, 1.5);
            group.add(hcR);
          } catch {}

          // Carriage that moves up along mast, carrying forks
          const carriage = new THREE.Group();
          carriage.position.set(0, FORK_BASE_LIFT, 1.5);
          group.add(carriage);

          // ── Carriage back-plate ──
          try {
            const bpGeo = new THREE.BoxGeometry(1.4, 0.6, 0.1);
            const bpMat = new THREE.MeshStandardMaterial({ color: 0x666666, metalness: 0.3, roughness: 0.5 });
            const bp = new THREE.Mesh(bpGeo, bpMat);
            bp.position.set(0, 0.0, -0.05);
            carriage.add(bp);
          } catch {}

          // ── Forks (slightly thicker, with bevelled tip) ──
          const forkGeometry = new THREE.BoxGeometry(0.18, 0.12, 2.2);
          const forkMaterial = new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.35, roughness: 0.45, emissive: 0x000000, emissiveIntensity: 0.8 });
          const leftFork = new THREE.Mesh(forkGeometry, forkMaterial);
          leftFork.position.set(-0.45, -0.06, 1.4);
          leftFork.castShadow = true; leftFork.receiveShadow = true;
          carriage.add(leftFork);
          const rightFork = new THREE.Mesh(forkGeometry, forkMaterial);
          rightFork.position.set(0.45, -0.06, 1.4);
          rightFork.castShadow = true; rightFork.receiveShadow = true;
          carriage.add(rightFork);

          // ── Fork tips (tapered ends) ──
          try {
            const tipGeo = new THREE.BoxGeometry(0.18, 0.06, 0.3);
            const tipMat = forkMaterial;
            const tipL = new THREE.Mesh(tipGeo, tipMat);
            tipL.position.set(-0.45, -0.09, 2.6);
            carriage.add(tipL);
            const tipR = new THREE.Mesh(tipGeo, tipMat);
            tipR.position.set(0.45, -0.09, 2.6);
            carriage.add(tipR);
          } catch {}

          // ── Wheels with tread detail ──
          const wheelGeo = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.38, 20);
          const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.92, metalness: 0.05 });
          // Hub caps
          const hubGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.40, 12);
          const hubMat = new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 0.5, roughness: 0.35 });
          // Rim ring
          const rimGeo = new THREE.TorusGeometry(WHEEL_RADIUS, 0.04, 8, 20);
          const rimMat = new THREE.MeshStandardMaterial({ color: 0xb0b0b0, metalness: 0.6, roughness: 0.3 });

          const makeWheel = (x, z) => {
            const wGroup = new THREE.Group();
            const w = new THREE.Mesh(wheelGeo, wheelMat);
            w.rotation.z = Math.PI / 2;
            w.castShadow = true; w.receiveShadow = true;
            wGroup.add(w);
            const hub = new THREE.Mesh(hubGeo, hubMat);
            hub.rotation.z = Math.PI / 2;
            wGroup.add(hub);
            const rim = new THREE.Mesh(rimGeo, rimMat);
            rim.rotation.z = Math.PI / 2;
            wGroup.add(rim);
            wGroup.position.set(x, WHEEL_RADIUS - 0.08, z);
            return wGroup;
          };
          const w1 = makeWheel(-1.15, -1.55); group.add(w1);
          const w2 = makeWheel(1.15, -1.55);  group.add(w2);
          const w3 = makeWheel(-1.15, 1.35);  group.add(w3);
          const w4 = makeWheel(1.15, 1.35);   group.add(w4);

          // Forward direction arrow (cone)
          let arrow = null;
          try {
            const coneGeo = new THREE.ConeGeometry(0.35, 0.9, 18);
            const coneMat = new THREE.MeshBasicMaterial({ color: 0x00ff88, transparent: true, opacity: 0.9 });
            arrow = new THREE.Mesh(coneGeo, coneMat);
            arrow.rotation.x = Math.PI / 2; // point along +Z initially
            arrow.position.set(0, 0.06, 2.6);
            arrow.visible = false;
            scene.add(arrow);
          } catch {}
          // mark children clickable with forklift ref
          group.userData.forklift = forklift;
          group.traverse(obj => { obj.userData.forklift = forklift; });
          // Set initial position immediately (don't wait for animate loop)
          group.position.set(
            Number.isFinite(forklift.x) ? forklift.x : 0,
            0,
            Number.isFinite(forklift.y) ? forklift.y : 0
          );
          scene.add(group);
          // Overhead label sprite (forklift id)
          let labelSprite = null;
          try {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            const fs = 64;
            ctx.font = `bold ${fs}px Arial`;
            const text = forklift.id || 'FK';
            const tw = ctx.measureText(text).width;
            canvas.width = tw + 30; canvas.height = fs + 24;
            ctx.font = `bold ${fs}px Arial`;
            ctx.fillStyle = 'rgba(0,0,0,0.65)';
            ctx.fillRect(0,0,canvas.width,canvas.height);
            ctx.fillStyle = '#ffffff';
            ctx.textBaseline = 'top';
            ctx.fillText(text, 12, 10);
            const tex = new THREE.CanvasTexture(canvas);
            tex.anisotropy = 4;
            const sprMat = new THREE.SpriteMaterial({ map: tex, depthWrite: false });
            labelSprite = new THREE.Sprite(sprMat);
            labelSprite.scale.set(4, 1.2, 1);
            labelSprite.position.set(0, 2.6, 0);
            group.add(labelSprite);
          } catch {}

          entry = { group, bodyMesh, beacon, arrow, pathLine: null, pathDotsGroup: null, pathSig: '', wheels: [w1, w2, w3, w4], lastPos: new THREE.Vector3(forklift.x||0, forklift.z||0, forklift.y||0), mast, mastHeight, carriage, forkLeft: leftFork, forkRight: rightFork, liftTargetY: FORK_BASE_LIFT, labelSprite, headlightL: headlightL || null, headlightR: headlightR || null, desiredHeading: group.rotation.y || 0, _speed: 0, _bobPhase: 0, _suspPhase: 0, _wheelRot: 0 };
          fkMap.set(id, entry);
        }

        // Update position/material
        const mat = isSelected ? materials.selected : (forklift.status === 'moving' ? materials.moving : materials.idle);
        if (entry.bodyMesh.material !== mat) entry.bodyMesh.material = mat;

        // Store forklift data for the animate() loop's per-frame position interpolation.
        // Position is now computed at 60fps in animate(), NOT here in the useEffect.
        entry._fkData = forklift;
        // Reset path index when a new path arrives (different length or endpoints)
        const pathArr = Array.isArray(forklift.path) ? forklift.path : null;
        const newPathSig = pathArr ? `${pathArr.length}:${pathArr[0]?.timestamp}` : '';
        if (entry._pathDataSig !== newPathSig) {
          entry._pathDataSig = newPathSig;
          entry._lastPathIdx = 0;
        }

        entry.group.userData.forklift = forklift;
        // Update forklift ref on direct children only (avoid full traverse per frame)
        entry.group.children.forEach(obj => { obj.userData.forklift = forklift; });

        // Vertical lift logic: compute target lift using forklift.targetBin directly and atTarget flag
        let desiredLift = FORK_BASE_LIFT;
        try {
          const targetBinId = forklift.targetBin;
            if (targetBinId) {
              const targetBin = (bins || []).find(b => b.id === targetBinId);
              if (targetBin) {
                const dx = (forklift.x || 0) - (Number(targetBin.x) || 0);
                const dz = (forklift.y || 0) - (Number(targetBin.y) || 0);
                const dist = Math.hypot(dx, dz);
                const atTargetOk = !REQUIRE_AT_TARGET || forklift.atTarget || (!('atTarget' in forklift) && forklift.status === 'idle');
                if (dist <= LIFT_PROXIMITY && atTargetOk) {
                  const binH = Number.isFinite(Number(targetBin.height)) ? Number(targetBin.height) : 3;
                  const zOffset = Number.isFinite(Number(targetBin.z)) ? Number(targetBin.z) : 0;
                  const targetY = zOffset + Math.max(0.5, binH - FORK_CLEARANCE) + MAX_EXTRA_LIFT;
                  const maxLift = Math.max(FORK_BASE_LIFT, (entry.mastHeight || 10) - 0.4);
                  desiredLift = THREE.MathUtils.clamp(targetY, FORK_BASE_LIFT, maxLift);
                  // Highlight forks while lifting
                  if (entry.forkLeft && entry.forkRight) {
                    entry.forkLeft.material.emissive.setHex(0xffaa00);
                    entry.forkRight.material.emissive.setHex(0xffaa00);
                  }
                  // Ensure ghost outline exists
                  if (!entry.ghostMesh) {
                    try {
                      const gGeo = new THREE.BoxGeometry(2, binH, 2); // approximate bin footprint
                      const gMat = new THREE.MeshBasicMaterial({ color: 0xffff00, transparent: true, opacity: 0.18, depthWrite: false });
                      const ghost = new THREE.Mesh(gGeo, gMat);
                      ghost.position.set((Number(targetBin.x)||0), zOffset + binH/2, (Number(targetBin.y)||0));
                      ghost.renderOrder = 1;
                      ghost.visible = true;
                      scene.add(ghost);
                      entry.ghostMesh = ghost;
                    } catch {}
                  } else {
                    // Update ghost position/size in case bin properties changed
                    try {
                      entry.ghostMesh.position.set((Number(targetBin.x)||0), zOffset + binH/2, (Number(targetBin.y)||0));
                      // If height changed significantly, recreate geometry
                      if (entry.ghostMesh.geometry.parameters && entry.ghostMesh.geometry.parameters.height !== binH) {
                        const oldGeo = entry.ghostMesh.geometry;
                        entry.ghostMesh.geometry = new THREE.BoxGeometry(2, binH, 2);
                        if (oldGeo && oldGeo.dispose) oldGeo.dispose();
                      }
                    } catch {}
                  }
                  // Create glow mesh (slightly larger, additive) if missing
                  if (!entry.glowMesh) {
                    try {
                      const glowGeo = new THREE.SphereGeometry(Math.max(binH, 2) * 0.45, 20, 20);
                      const glowMat = new THREE.MeshBasicMaterial({ color: 0xffee55, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });
                      const glow = new THREE.Mesh(glowGeo, glowMat);
                      glow.position.set((Number(targetBin.x)||0), zOffset + binH*0.55, (Number(targetBin.y)||0));
                      glow.visible = true;
                      glow.renderOrder = 0;
                      scene.add(glow);
                      entry.glowMesh = glow;
                    } catch {}
                  } else {
                    try {
                      entry.glowMesh.position.set((Number(targetBin.x)||0), zOffset + binH*0.55, (Number(targetBin.y)||0));
                    } catch {}
                  }
                } else {
                  // Too far or not yet at target: hide ghost/glow
                  if (entry.ghostMesh) entry.ghostMesh.visible = false;
                  if (entry.glowMesh) entry.glowMesh.visible = false;
                    if (entry.forkLeft && entry.forkRight) {
                      entry.forkLeft.material.emissive.setHex(0x000000);
                      entry.forkRight.material.emissive.setHex(0x000000);
                    }
                }
                if (typeof window !== 'undefined' && window.__LIFT_DEBUG) {
                  // Lightweight debug info per forklift
                  console.debug('[LiftDebug]', forklift.id, { targetBinId, dist: dist.toFixed(2), atTarget: forklift.atTarget, status: forklift.status, desiredLift });
                }
              }
            }
        } catch {}
        entry.liftTargetY = desiredLift; // used by render loop smoothing
        if (desiredLift === FORK_BASE_LIFT && entry.ghostMesh) {
          entry.ghostMesh.visible = false;
        }
        if (desiredLift === FORK_BASE_LIFT && entry.glowMesh) {
          entry.glowMesh.visible = false;
        }

        // Target bin marker (diagnostic ring) - attach/update per forklift
        try {
          if (!entry.targetMarker) {
            const ringGeo = new THREE.RingGeometry(0.35, 0.5, 24, 1);
            const ringMat = new THREE.MeshBasicMaterial({ color: 0xffff00, side: THREE.DoubleSide, transparent: true, opacity: 0.6, depthWrite: false });
            const ring = new THREE.Mesh(ringGeo, ringMat);
            ring.rotation.x = -Math.PI / 2; // flat on ground
            ring.visible = false;
            scene.add(ring);
            entry.targetMarker = ring;
          }
          const marker = entry.targetMarker;
          if (forklift.targetBin) {
            const tBin = (bins || []).find(b => b.id === forklift.targetBin);
            if (tBin) {
              marker.position.set((Number(tBin.x)||0), 0.03, (Number(tBin.y)||0));
              marker.visible = true;
              const dxm = (forklift.x||0) - (Number(tBin.x)||0);
              const dzm = (forklift.y||0) - (Number(tBin.y)||0);
              const distm = Math.hypot(dxm, dzm);
              const pulse = (Math.sin(performance.now()*0.004) + 1) * 0.5 + 0.1; // 0.1 - 1.1
              marker.material.opacity = Math.min(1, pulse);
              const scale = THREE.MathUtils.clamp(1.4 - (distm/12), 0.5, 1.4);
              marker.scale.setScalar(scale);
            } else {
              marker.visible = false;
            }
          } else if (marker) {
            marker.visible = false;
          }
        } catch {}

        // Update path drawing only when changed (show ONLY for actively moving forklifts)
        const isMoving = forklift.status === 'moving';
        const path = isMoving && Array.isArray(forklift.path) ? forklift.path : null;
        const sig = path && path.length ? `${path.length}:${path[0].x},${path[0].y}->${path[path.length-1].x},${path[path.length-1].y}` : '';
        const shouldShowPath = isMoving && !!sig;
        if (entry.pathSig !== sig) {
          // Remove old
          if (entry.pathLine) {
            try {
              scene.remove(entry.pathLine);
              if (entry.pathLine.geometry && typeof entry.pathLine.geometry.dispose === 'function') entry.pathLine.geometry.dispose();
              if (entry.pathLine.material && typeof entry.pathLine.material.dispose === 'function') entry.pathLine.material.dispose();
            } catch {}
            entry.pathLine = null;
          }
          if (entry.pathDotsGroup) {
            try {
              entry.pathDotsGroup.children.forEach(ch => {
                if (ch.geometry && ch.geometry.dispose) ch.geometry.dispose();
                if (ch.material && ch.material.dispose) ch.material.dispose();
              });
              scene.remove(entry.pathDotsGroup);
            } catch {}
            entry.pathDotsGroup = null;
          }
          entry.pathSig = sig;
          if (shouldShowPath) {
            const pathMat = new THREE.LineBasicMaterial({ color: 0xffff55 });
            const pts = path.map(p => new THREE.Vector3(p.x, 0.05, p.y));
            const geo = new THREE.BufferGeometry().setFromPoints(pts);
            const line = new THREE.Line(geo, pathMat);
            scene.add(line);
            entry.pathLine = line;

            // Dotted markers along path for clarity
            try {
              const groupDots = new THREE.Group();
              groupDots.renderOrder = 1;
              const c1 = new THREE.MeshBasicMaterial({ color: 0xffcc00 });
              const c2 = new THREE.MeshBasicMaterial({ color: 0xff6600 });
              for (let i = 0; i < pts.length; i += 3) {
                const mat = ((i/3) % 2 === 0) ? c1 : c2;
                const discGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.04, 18);
                const disc = new THREE.Mesh(discGeo, mat);
                disc.position.set(pts[i].x, 0.03, pts[i].z);
                disc.rotation.x = Math.PI / 2;
                groupDots.add(disc);
              }
              scene.add(groupDots);
              entry.pathDotsGroup = groupDots;
            } catch {}
          }
        }
      });

      // Remove stale forklifts
      for (const [id, entry] of fkMap.entries()) {
        if (!seen.has(id)) {
          try {
            if (entry.pathLine) {
              scene.remove(entry.pathLine);
              if (entry.pathLine.geometry && typeof entry.pathLine.geometry.dispose === 'function') entry.pathLine.geometry.dispose();
              if (entry.pathLine.material && typeof entry.pathLine.material.dispose === 'function') entry.pathLine.material.dispose();
            }
            if (entry.pathDotsGroup) {
              entry.pathDotsGroup.children.forEach(ch => {
                try { if (ch.geometry) ch.geometry.dispose(); if (ch.material) ch.material.dispose(); } catch {}
              });
              scene.remove(entry.pathDotsGroup);
            }
            if (entry.arrow) {
              try {
                scene.remove(entry.arrow);
                if (entry.arrow.geometry) entry.arrow.geometry.dispose();
                if (entry.arrow.material) entry.arrow.material.dispose();
              } catch {}
            }
            scene.remove(entry.group);
          } catch {}
          fkMap.delete(id);
        }
      }

      // Maintain legacy array for any other logic
      objectsRef.current.forkliftMeshes = Array.from(fkMap.values()).map(e => e.group);
    } catch (err) {
      console.error('Error updating forklifts:', err);
    }
  }, [forklifts, selectedForkliftId, bins]);

  // Fit camera after first data load
  useEffect(() => {
    if (objectsRef.current && !didFitOnceRef.current) {
      const binsLoaded = (objectsRef.current.binMeshes || []).length > 0;
      if (binsLoaded && cameraRef.current) {
        didFitOnceRef.current = true;
        window.dispatchEvent(new Event('reset-view'));
      }
    }
  }, [bins]);

  if (error) {
    return (
      <div style={{ 
        width: '100%', 
        height: '100%', 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'center',
        flexDirection: 'column',
        color: 'red',
        backgroundColor: '#f8f8f8',
        padding: '20px'
      }}>
        <h3>3D Scene Error</h3>
        <p>{error}</p>
        <p>Please check the browser console for more details.</p>
      </div>
    );
  }

  return <div ref={mountRef} style={{ width: '100%', height: '100%' }} />;
}