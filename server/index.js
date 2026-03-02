import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import chokidar from 'chokidar';
import { fileURLToPath } from 'url';
import https from 'https';
import { pipeline } from 'stream';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = createServer(app);
const io = new Server(server, {
  path: '/socket.io',
  transports: ['websocket', 'polling'],
  allowUpgrades: true,
  pingTimeout: 60000,  // 60 seconds
  pingInterval: 25000, // 25 seconds
  // Allow longer client connection attempts (connection timeout is client-side; this is for completeness)
  connectTimeout: 45000, // 45 seconds
  maxHttpBufferSize: 1e8, // 100MB
  cors: {
    origin: (origin, callback) => callback(null, true),
    methods: ["GET", "POST"],
    credentials: true
  },
  allowEIO3: true,
  heartbeatInterval: 30000, // Extra heartbeat
  heartbeatTimeout: 60000,
  // Enable connection state recovery so clients can resume after brief disconnects (sleep, tab switch, Wi-Fi blip)
  connectionStateRecovery: {
    // accept packets for up to 2 minutes after disconnect
    maxDisconnectionDuration: 120000,
    skipMiddlewares: true
  }
});

const PORT = process.env.PORT || 3001;
// Helper: broadcast trip assignment event (non-critical informational)
function emitTripAssigned(details = {}) {
  try {
    io.emit('tripAssigned', { status: 'success', ts: Date.now(), ...details });
  } catch {}
}


// In-memory UI settings shared across clients (can be persisted later)
let uiSettings = {
  followSelected: false,
  showConveyors: false
};

// Shared UI selection state (so UI5 and React stay in sync)
let uiSelection = {
  selectedForkliftId: "",
  selectedSourceBinId: "",
  selectedDestBinId: ""
};

// Door / wall related constants (keep in sync with frontend WarehouseScene.jsx)
const WAREHOUSE_SIZE = 200; // matches Three.js floor size
const DOOR_POSITIONS = [-40, 0, 40];
const DOOR_WIDTH = 14;
const DOOR_HEIGHT = 9;
// Receiving doors on the back wall (y = +half)
const RECEIVING_DOOR_POSITIONS = [-60, -20, 20, 60];

// Conveyor config/model (minimal read-only stub for design & visualization)
const conveyorConfigPath = path.join(__dirname, '../data/conveyor-config.json');
let conveyorModel = { nodes: [], segments: [], lanes: [], diverters: [] };
function getDefaultConveyorModel() {
  return {
    nodes: [
      { id: 'R1-IN', x: -40, y: -20, z: 0.5, type: 'infeed' },
      { id: 'R2-IN', x: -20, y: -20, z: 0.5, type: 'infeed' },
      { id: 'MT-A',  x: 0,   y: 0,    z: 0.5 },
      { id: 'DIV-1', x: 70,  y: 0,    z: 0.5, type: 'diverter' },
      { id: 'P-IB1', x: 78,  y: 6,    z: 0.5, type: 'buffer-entry' },
      { id: 'P-IB2', x: 82,  y: 6,    z: 0.5, type: 'buffer-entry' },
      { id: 'P-IB3', x: 86,  y: 6,    z: 0.5, type: 'buffer-entry' },
      { id: 'P-IB4', x: 90,  y: 6,    z: 0.5, type: 'buffer-entry' }
    ],
    segments: [
      { id: 'S-R1-A', from: 'R1-IN', to: 'MT-A',  type: 'belt', speed: 0.6, zones: 3 },
      { id: 'S-R2-A', from: 'R2-IN', to: 'MT-A',  type: 'zpa',  speed: 0.6, zones: 6 },
      { id: 'S-MT-1', from: 'MT-A',  to: 'DIV-1', type: 'zpa',  speed: 0.6, zones: 20 },
      { id: 'S-P1-1', from: 'DIV-1', to: 'P-IB1', type: 'zpa',  speed: 0.6, zones: 3 },
      { id: 'S-P2-1', from: 'DIV-1', to: 'P-IB2', type: 'zpa',  speed: 0.6, zones: 3 },
      { id: 'S-P3-1', from: 'DIV-1', to: 'P-IB3', type: 'zpa',  speed: 0.6, zones: 3 },
      { id: 'S-P4-1', from: 'DIV-1', to: 'P-IB4', type: 'zpa',  speed: 0.6, zones: 3 }
    ],
    lanes: [
      { id: 'P-IB-1', segments: ['S-P1-1'], capacityZones: 3 },
      { id: 'P-IB-2', segments: ['S-P2-1'], capacityZones: 3 },
      { id: 'P-IB-3', segments: ['S-P3-1'], capacityZones: 3 },
      { id: 'P-IB-4', segments: ['S-P4-1'], capacityZones: 3 }
    ],
    diverters: [
      { id: 'DIV-1', routes: ['P-IB-1','P-IB-2','P-IB-3','P-IB-4'], mode: 'round-robin' }
    ]
  };
}
function loadConveyorModel() {
  try {
    if (fs.existsSync(conveyorConfigPath)) {
      const raw = fs.readFileSync(conveyorConfigPath, 'utf8');
      conveyorModel = JSON.parse(raw);
      logEvent('conveyor', 'Loaded conveyor config', { nodes: conveyorModel.nodes?.length||0, segments: conveyorModel.segments?.length||0 });
      return;
    }
    // Persist default if file missing
    conveyorModel = getDefaultConveyorModel();
    const dir = path.dirname(conveyorConfigPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(conveyorConfigPath, JSON.stringify(conveyorModel, null, 2));
    logEvent('conveyor', 'Created default conveyor config', { path: conveyorConfigPath });
  } catch (e) {
    console.warn('loadConveyorModel failed', e);
    conveyorModel = getDefaultConveyorModel();
  }
}

// Movement / path tuning constants
const PATH_STEP = 2; // larger steps → fewer waypoints, smoother client interpolation
const MIN_VISIBLE_STEPS = 6; // ensure at least this many steps so movement is perceptible
const DOOR_CORRIDOR_MODE = false; // always route through central corridor AND reach actual door

// Ensure special door bins exist in data model so they show up in dropdowns / path logic
function ensureDoorBins(data) {
  try {
    if (!data) return;
    if (!Array.isArray(data.bins)) data.bins = [];
    const half = WAREHOUSE_SIZE / 2; // front wall is at y = -half in scene mapping (bin.y -> scene Z)
    const frontY = -half; // negative Z direction
    DOOR_POSITIONS.forEach((xPos, idx) => {
      const id = `door-${idx + 1}`;
      if (!data.bins.find(b => b.id === id)) {
        data.bins.push({
          id,
          x: xPos,
          y: frontY,
          z: 0,
          aisle: 'DOOR',
          position: idx + 1,
            side: 'F',
          level: 1,
          status: 'door',
          // Dimensions mapped: length -> X, width -> Z, height -> Y (vertical) as per frontend convention
          length: DOOR_WIDTH,
          width: 2,
          height: DOOR_HEIGHT,
          capacity: null,
          currentLoad: 0
        });
      }
    });
  } catch (e) {
    console.warn('ensureDoorBins failed', e);
  }
}

// Ensure receiving door bins exist on the back wall
function ensureReceivingDoorBins(data) {
  try {
    if (!data) return;
    if (!Array.isArray(data.bins)) data.bins = [];
    const half = WAREHOUSE_SIZE / 2; // back wall is at y = +half
    const backY = half; // positive Z direction
    RECEIVING_DOOR_POSITIONS.forEach((xPos, idx) => {
      const id = `recv-${idx + 1}`;
      if (!data.bins.find(b => b.id === id)) {
        data.bins.push({
          id,
          x: xPos,
          y: backY,
          z: 0,
          aisle: 'RECV',
          position: idx + 1,
          side: 'B',
          level: 1,
          status: 'receiving',
          length: DOOR_WIDTH,
          width: 2,
          height: DOOR_HEIGHT,
          capacity: null,
          currentLoad: 0
        });
      }
    });
  } catch (e) {
    console.warn('ensureReceivingDoorBins failed', e);
  }
}

// Ensure a production area node exists (modeled as a special bin-like zone)
function rectsOverlap(a, b) {
  // a,b: {x,y,l,w} where x/y are centers and l (length along X), w (width along Y/corridor)
  try {
    const ax1 = a.x - a.l / 2, ax2 = a.x + a.l / 2;
    const ay1 = a.y - a.w / 2, ay2 = a.y + a.w / 2;
    const bx1 = b.x - b.l / 2, bx2 = b.x + b.l / 2;
    const by1 = b.y - b.w / 2, by2 = b.y + b.w / 2;
    return !(ax2 <= bx1 || ax1 >= bx2 || ay2 <= by1 || ay1 >= by2);
  } catch { return true; }
}

// Fixed production area position — placed in clear empty space between FA bins
// (max y=56) and staging (min y=92), right of FA bins (max x=48).
const PRODUCTION_X = 60;
const PRODUCTION_Y = 70;
const PRODUCTION_LENGTH = 20;  // along X
const PRODUCTION_WIDTH  = 14; // along Y

function ensureProductionArea(data) {
  try {
    if (!data) return;
    if (!Array.isArray(data.bins)) data.bins = [];
    const id = 'production-1';
    const existing = data.bins.find(b => b.id === id);
    const desired = { length: PRODUCTION_LENGTH, width: PRODUCTION_WIDTH, height: 0.5 };
    if (!existing) {
      data.bins.push({
        id,
        x: PRODUCTION_X,
        y: PRODUCTION_Y,
        z: 0,
        aisle: 'PROD',
        position: 1,
        side: 'C',
        level: 1,
        status: 'production',
        length: desired.length,
        width: desired.width,
        height: desired.height,
        capacity: null,
        currentLoad: 0
      });
    } else {
      // Force to correct position and dimensions
      existing.x = PRODUCTION_X;
      existing.y = PRODUCTION_Y;
      existing.length = desired.length;
      existing.width  = desired.width;
      existing.height = 0.5;
      existing.status = 'production';
      existing.aisle = existing.aisle || 'PROD';
    }
  } catch (e) {
    console.warn('ensureProductionArea failed', e);
  }
}

// Create production BINs inside the production area rectangle (non-overlapping with racks/storage)
function ensureProductionBins(data) {
  try {
    if (!data || !Array.isArray(data.bins)) return;
    // Find production area zone
    const prodArea = data.bins.find(b => b && b.id === 'production-1' && b.status === 'production');
    if (!prodArea) return;
    const areaL = Math.max(6, Number(prodArea.length) || 30);
    const areaW = Math.max(6, Number(prodArea.width) || 18);
    const cx = Number(prodArea.x) || 0;
    const cy = Number(prodArea.y) || 0;
    const margin = 1.5; // keep bins outside the area
    const binL = 2.0, binW = 2.0, binH = 3.0;
    const pitchY = 3.2; // spacing along corridor axis (same Y grid as before)
    // Plan: Two vertical columns flanking the production area on left and right (outside the area)
    const colOffsetX = (areaL / 2) + margin + (binL / 2); // distance from center to place columns
    const half = WAREHOUSE_SIZE / 2;
    // Compute how many rows we can fit alongside the production area height (areaW)
    const rows = Math.max(2, Math.floor((areaW - 1.0) / pitchY));
    const startY = cy - (rows - 1) * pitchY / 2;
    const targets = [cx - colOffsetX, cx + colOffsetX]; // left and right columns
    // Build rect list of existing non-production-area bins to avoid overlap
    const rects = (data.bins || []).filter(b => b && !(b.id === 'production-1' && b.status === 'production') && b.status !== 'prod-bin').map(b => ({
      x: Number(b.x) || 0,
      y: Number(b.y) || 0,
      l: Math.max(0.5, Number(b.length) || 2),
      w: Math.max(0.5, Number(b.width) || 2)
    }));
    // Remove any existing prod-bin (interior legacy) to enforce new layout
    const before = data.bins.length;
    data.bins = data.bins.filter(b => !(b && b.status === 'prod-bin'));
    const removed = before - data.bins.length;
    let created = 0; let counter = 1;
    for (const x of targets) {
      // Keep columns inside warehouse bounds
      const safeX = Math.max(-half + binL, Math.min(half - binL, x));
      for (let r = 0; r < rows; r++) {
        const y = startY + r * pitchY;
        // Ensure bin is aligned alongside production area (do not intrude into area)
        const outsideLeft = safeX < (cx - areaL / 2 - margin * 0.5);
        const outsideRight = safeX > (cx + areaL / 2 + margin * 0.5);
        if (!(outsideLeft || outsideRight)) continue; // skip if would be inside area
        if (y < -half + binW / 2 || y > half - binW / 2) continue; // stay in bounds
        const cand = { x: safeX, y, l: binL, w: binW };
        let clash = false; for (const rct of rects) { if (rectsOverlap(cand, rct)) { clash = true; break; } }
        if (clash) continue;
        const id = `PROD-P${String(counter++).padStart(2,'0')}`;
        data.bins.push({
          id,
          x: safeX,
          y,
          z: 0,
          aisle: 'PROD',
          position: counter - 1,
          side: safeX < cx ? 'L' : 'R',
          level: 1,
          status: 'prod-bin',
          length: binL,
          width: binW,
          height: binH,
          capacity: 100,
          currentLoad: 0
        });
        created++;
      }
    }
    if (removed > 0 || created > 0) {
      logEvent('generate', 'Seeded production bins (side columns)', { removed, created, rows, colOffsetX });
    }
  } catch (e) {
    console.warn('ensureProductionBins failed', e);
  }
}

// Ensure staging areas with bins for each receiving door
function ensureStagingAreas(data) {
  try {
    if (!data) return;
    if (!Array.isArray(data.bins)) data.bins = [];
    const bins = data.bins;
    const half = WAREHOUSE_SIZE / 2;
    // Find receiving doors
    const recvs = bins.filter(b => b && b.status === 'receiving');
    const createdAll = [];
    recvs.forEach(rx => {
      const doorId = String(rx.id || 'recv-?');
      // Make an aisle key for grouping and labeling
      const stageAisle = `STG-${doorId.toUpperCase()}`; // e.g., STG-RECV-1
      // Check if already seeded
      const exists = bins.some(b => b.aisle === stageAisle && b.status === 'staging');
      if (exists) return;
      // Place a 2x3 grid just inside the back wall near this door X
      const cols = 3, rows = 2;
      const binL = 2.0, binW = 2.0, binH = 3.0;
      const pitchX = 2.6, pitchY = 3.0;
      const baseX = Number(rx.x) || 0;
      const baseY = half - 6; // 6m inward from back wall
      let counter = 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const x = baseX + (c - (cols - 1) / 2) * pitchX;
          const y = baseY + (r - (rows - 1) / 2) * pitchY;
          // Bounds guard
          if (y > half - binW / 2) continue;
          const id = `${stageAisle}-P${String(counter++).padStart(2,'0')}`;
          bins.push({
            id,
            x,
            y,
            z: 0,
            aisle: stageAisle,
            position: counter - 1,
            side: 'C',
            level: 1,
            status: 'staging',
            length: binL,
            width: binW,
            height: binH,
            capacity: 100,
            currentLoad: 0
          });
          createdAll.push(id);
        }
      }
    });
    if (createdAll.length) {
      logEvent('generate', 'Seeded staging areas for receiving', { created: createdAll.length });
    }
  } catch (e) {
    console.warn('ensureStagingAreas failed', e);
  }
}

// Ensure 3 rack aisles at fixed X positions on the right side of the warehouse
// (well separated from production area to avoid overlap)
const RACK_AISLES_X = [75, 85, 95]; // fixed centre-line X for RACK1, RACK2, RACK3

function ensureRightRacks(data) {
  try {
    if (!data) return;
    if (!Array.isArray(data.bins)) data.bins = [];
    const half = WAREHOUSE_SIZE / 2;
    const aisleDepth = 2.2; // half-depth offset for left/right bin faces
    const positions = 25; // per side
    const spacing = 4; // corridor axis spacing
    const levels = 3; // vertical levels
    const levelHeight = 3.5;
    const height = 3; // bin height
    const width = 2; // bin width (Z)
    const length = 2; // bin length (X)

    const makeId = (rackIdx, pos, side, lvl) => `R${rackIdx}-P${String(pos).padStart(2,'0')}-S${side}-L${lvl}`;
    const aislesX = RACK_AISLES_X;

    // Remove any existing rack bins before reseeding to ensure we truly halve the count
    const beforeCount = data.bins.length;
    const nonRack = (data.bins || []).filter(b => !(/^RACK\d+$/i.test(String(b.aisle||''))));
    const removed = beforeCount - nonRack.length;
    if (removed > 0) {
      data.bins = nonRack;
      logEvent('data', 'Removed existing rack bins for reseed', { removed });
    }

    aislesX.forEach((ax, rackIdx0) => {
      const rackIdx = rackIdx0 + 1;
      for (let p = 1; p <= positions; p++) {
        // Map positions across corridor Y from negative to positive
        const y = Math.max(-(half - 2), Math.min((half - 2), (p - (positions + 1) / 2) * spacing));
        for (const side of ['L', 'R']) {
          const bx = ax + (side === 'L' ? -aisleDepth : aisleDepth);
          for (let lvl = 1; lvl <= levels; lvl++) {
            const id = makeId(rackIdx, p, side, lvl);
            if (!data.bins.find(b => b.id === id)) {
              data.bins.push({
                id,
                x: bx,
                y,
                z: (lvl - 1) * levelHeight,
                aisle: `RACK${rackIdx}`,
                position: p,
                side,
                level: lvl,
                status: 'empty',
                length,
                width,
                height,
                capacity: 100,
                currentLoad: 0
              });
            }
          }
        }
      }
    });

    // Persist if we removed or added racks (ensure current layout saved)
    try {
      const afterCount = data.bins.length;
      if (removed > 0 || afterCount !== beforeCount) {
        fs.writeFileSync(dataPath, JSON.stringify(data, null, 2));
        lastDataWriteTs = Date.now();
        logEvent('data', 'Persisted rack reseed (halved)', { before: beforeCount, after: afterCount, removed, added: afterCount - Math.max(0, beforeCount - removed) });
      }
    } catch (e) {
      console.warn('ensureRightRacks: failed to persist reseed', e);
    }
  } catch (e) {
    console.warn('ensureRightRacks failed', e);
  }
}

// ---------------------------------------------------------------------------
// Ensure a dense grid of floor-level storage bins covering the warehouse floor.
// Creates 10 aisles (FA1-FA10) spanning the available floor area with clear
// corridors between them so forklifts have multiple navigable pathways.
// Existing bins/zones are respected via collision detection.
// ---------------------------------------------------------------------------
function ensureFloorGrid(data) {
  try {
    if (!data) return;
    if (!Array.isArray(data.bins)) data.bins = [];

    // Skip if already seeded (look for floor-aisle prefix)
    if (data.bins.some(b => b.aisle && /^FA\d+$/.test(b.aisle))) return;

    const half = WAREHOUSE_SIZE / 2; // 100
    // Layout parameters
    const aisleCount   = 10;
    const aisleStartX  = -80;        // left edge of first aisle
    const aisleGap     = 14;         // X distance between aisle centers (corridor width ~10)
    const binDepth     = 2;          // half-depth from aisle center to bin face
    const positionsPerSide = 18;     // bins per side along Y
    const posSpacing   = 7;          // Y spacing between positions
    const posStartY    = -63;        // first position Y (leaves space near walls/doors)
    const binL = 2, binW = 2, binH = 3;

    // Build rectangles of existing bins for collision avoidance
    const existingRects = data.bins.map(b => ({
      x: Number(b.x) || 0,
      y: Number(b.y) || 0,
      l: Math.max(0.5, Number(b.length) || 2) + 2, // add 2m clearance
      w: Math.max(0.5, Number(b.width) || 2) + 2
    }));

    let created = 0;
    let binCounter = 1;
    for (let a = 0; a < aisleCount; a++) {
      const aisleX = aisleStartX + a * aisleGap;
      const aisleName = `FA${a + 1}`;
      for (let p = 0; p < positionsPerSide; p++) {
        const posY = posStartY + p * posSpacing;
        // Skip positions too close to front or back walls (doors)
        if (posY < -(half - 8) || posY > (half - 8)) continue;
        // Keep main forklift corridor clear (Y ≈ 0)
        if (Math.abs(posY) <= 5) continue;
        for (const side of ['L', 'R']) {
          const bx = aisleX + (side === 'L' ? -binDepth : binDepth);
          // Bounds check
          if (bx < -(half - 3) || bx > (half - 3)) continue;
          // Collision check against existing bins
          const cand = { x: bx, y: posY, l: binL + 1, w: binW + 1 };
          let clash = false;
          for (const r of existingRects) {
            if (rectsOverlap(cand, r)) { clash = true; break; }
          }
          if (clash) continue;

          const id = `FB-${String(binCounter++).padStart(3, '0')}`;
          const bin = {
            id,
            x: bx,
            y: posY,
            z: 0,
            aisle: aisleName,
            position: p + 1,
            side,
            level: 1,
            status: Math.random() < 0.25 ? 'occupied' : 'empty',
            length: binL,
            width: binW,
            height: binH,
            capacity: 100,
            currentLoad: Math.random() > 0.75 ? Math.floor(Math.random() * 80) : 0
          };
          data.bins.push(bin);
          // Also register in collision list so subsequent bins don't overlap
          existingRects.push({ x: bx, y: posY, l: binL + 2, w: binW + 2 });
          created++;
        }
      }
    }
    if (created > 0) {
      logEvent('generate', 'Seeded floor grid bins', { aisles: aisleCount, created });
    }
  } catch (e) {
    console.warn('ensureFloorGrid failed', e);
  }
}

// ---------------------------------------------------------------------------
// Hanel Vertical Lift Module — 5 stories, 10 bins per level = 50 bins
// Placed along the left wall in the open space (X ~ -96 to -88)
// The Hanel is a tall narrow tower; bins are arranged 2 columns × 5 rows per level
// ---------------------------------------------------------------------------
const HANEL_CENTER_X = -92;  // near left wall
const HANEL_CENTER_Y = 0;    // centered on main corridor
const HANEL_LEVELS = 5;
const HANEL_BINS_PER_LEVEL = 10; // 2 columns × 5 rows
const HANEL_COL_SPACING = 3;     // X spacing between columns
const HANEL_ROW_SPACING = 4;     // Y spacing between rows
const HANEL_LEVEL_HEIGHT = 4;    // vertical height per level
const HANEL_BIN_WIDTH = 2;
const HANEL_BIN_LENGTH = 2.5;
const HANEL_BIN_HEIGHT = 3;

function ensureHanelStorage(data) {
  try {
    if (!data) return;
    if (!Array.isArray(data.bins)) data.bins = [];

    let created = 0;
    for (let level = 1; level <= HANEL_LEVELS; level++) {
      for (let row = 0; row < 5; row++) {
        for (let col = 0; col < 2; col++) {
          const binNum = (level - 1) * HANEL_BINS_PER_LEVEL + row * 2 + col + 1;
          const id = `HNL-L${level}-${String(binNum).padStart(2, '0')}`;
          if (data.bins.find(b => b.id === id)) continue;

          const x = HANEL_CENTER_X + (col - 0.5) * HANEL_COL_SPACING;
          const y = HANEL_CENTER_Y + (row - 2) * HANEL_ROW_SPACING;  // rows range -8 to +8
          const z = (level - 1) * HANEL_LEVEL_HEIGHT;

          data.bins.push({
            id,
            x,
            y,
            z,
            aisle: 'HANEL',
            position: binNum,
            side: col === 0 ? 'L' : 'R',
            level,
            status: 'hanel',
            length: HANEL_BIN_LENGTH,
            width: HANEL_BIN_WIDTH,
            height: HANEL_BIN_HEIGHT,
            capacity: 80,
            currentLoad: 0
          });
          created++;
        }
      }
    }
    if (created > 0) {
      logEvent('generate', 'Seeded Hanel vertical storage', { created, levels: HANEL_LEVELS, total: HANEL_LEVELS * HANEL_BINS_PER_LEVEL });
    }
  } catch (e) {
    console.warn('ensureHanelStorage failed', e);
  }
}

// Convenience to ensure all zones are present
function ensureZones(data) {
  ensureDoorBins(data);
  ensureReceivingDoorBins(data);
  ensureFloorGrid(data); // ← must run before production/racks so collision avoidance works
  ensureProductionArea(data);
  ensureProductionBins(data);
  ensureRightRacks(data);
  ensureStagingAreas(data);
  ensureHanelStorage(data);
}

// Middleware
app.use(cors());
app.use(express.json());

// Always communicate server PID to clients via response headers
app.use((req, res, next) => {
  try {
    res.setHeader('X-Server-PID', String(process.pid));
    res.setHeader('X-Server-Port', String(PORT));
    
    // Set Content Security Policy for UI5 apps and general pages
    if (req.path.startsWith('/ui5')) {
      res.setHeader('Content-Security-Policy', 
        "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; " +
        "connect-src 'self' ws: wss: https://ui5.sap.com http://localhost:* ws://localhost:*; " +
        "img-src 'self' data: https:; " +
        "font-src 'self' data: https://ui5.sap.com; " +
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://ui5.sap.com; " +
        "style-src 'self' 'unsafe-inline' https://ui5.sap.com;"
      );
    } else {
      // More permissive CSP for the main 3D app
      res.setHeader('Content-Security-Policy', 
        "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; " +
        "connect-src 'self' ws: wss: http://localhost:* ws://localhost:*; " +
        "img-src 'self' data: https:; " +
        "font-src 'self' data:; " +
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'; " +
        "style-src 'self' 'unsafe-inline';"
      );
    }
  } catch {}
  next();
});

// Global error handlers to prevent process crash and log root causes
// Avoid writing to stdout/stderr here to prevent EPIPE when output is piped
function _appendFatalToFile(type, payload) {
  try {
    const line = `[${new Date().toISOString()}] ${type}: ${payload}\n`;
    const fatalLog = path.join(__dirname, '../server-fatal.log');
    fs.appendFileSync(fatalLog, line, { encoding: 'utf8' });
  } catch {}
}

process.on('uncaughtException', (err) => {
  try {
    const msg = String(err?.stack || err);
    logEvent('fatal', 'uncaughtException', { error: msg });
    _appendFatalToFile('uncaughtException', msg);
    // Don't exit; try to continue (no console writes here)
  } catch {}
});

process.on('unhandledRejection', (reason) => {
  try {
    const msg = String(reason?.stack || reason);
    logEvent('fatal', 'unhandledRejection', { error: msg });
    _appendFatalToFile('unhandledRejection', msg);
    // Don't exit; try to continue (no console writes here)
  } catch {}
});

// Add process monitoring
setInterval(() => {
  try {
    const mem = process.memoryUsage();
    if (mem.heapUsed > 500 * 1024 * 1024) { // 500MB
      console.warn('[MEMORY] High memory usage detected:', Math.round(mem.heapUsed / 1024 / 1024) + 'MB');
      if (global.gc) {
        global.gc();
        console.log('[MEMORY] Forced garbage collection');
      }
    }
  } catch (e) {
    console.error('[MONITOR] Memory check failed:', e);
  }
}, 30000); // Check every 30 seconds

// Ensure a non-enumerable timer slot on forklift objects to prevent circular JSON
function ensureNonEnumerableTimerProperty(obj) {
  try {
    if (!obj || typeof obj !== 'object') return;
    const desc = Object.getOwnPropertyDescriptor(obj, '_movementTimer');
    if (!desc) {
      Object.defineProperty(obj, '_movementTimer', { value: null, writable: true, configurable: true, enumerable: false });
    } else if (desc.enumerable) {
      // Re-define as non-enumerable preserving current value
      const current = obj._movementTimer;
      try { delete obj._movementTimer; } catch {}
      Object.defineProperty(obj, '_movementTimer', { value: current || null, writable: true, configurable: true, enumerable: false });
    }
  } catch {}
}

// In-memory debug event log
const debugEvents = [];
function logEvent(type, message, details = {}) {
  try {
    const evt = { ts: new Date().toISOString(), type, message, details };
    debugEvents.push(evt);
    // keep last 200 events
    if (debugEvents.length > 200) debugEvents.splice(0, debugEvents.length - 200);
    if (process.env.DEBUG_LOG_CONSOLE === '1') {
      console.log(`[DBG][${evt.ts}] ${type}: ${message}`, Object.keys(details).length ? details : '');
    }
  } catch {}
}

// Serve static frontend build files with cache control
const frontendDistPath = path.join(__dirname, '../frontend/dist');
if (fs.existsSync(frontendDistPath)) {
  console.log('Serving frontend from', frontendDistPath);
  app.use(express.static(frontendDistPath, {
    setHeaders: (res, filePath) => {
      try {
        const ext = path.extname(filePath).toLowerCase();
        const isHtml = ext === '.html';
        const isAsset = filePath.includes(`${path.sep}assets${path.sep}`);
        if (isHtml) {
          // Ensure latest index.html so hashed bundle references are fresh
          res.setHeader('Cache-Control', 'no-store');
        } else if (isAsset) {
          // Cache immutable assets (hashed filenames)
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      } catch {}
    }
  }));
}

// Serve SAP UI5 app at /ui5 and /ui5app/
const ui5AppPath = path.join(__dirname, '../ui5app');
if (fs.existsSync(ui5AppPath)) {
  console.log('Serving UI5 app from', ui5AppPath);
  const ui5StaticConfig = {
    setHeaders: (res, filePath) => {
      try {
        const ext = path.extname(filePath).toLowerCase();
        const isHtml = ext === '.html' || path.basename(filePath).toLowerCase() === 'index.html';
        res.setHeader('Cache-Control', isHtml ? 'no-store' : 'public, max-age=3600');
        
        // Set proper MIME types
        switch (ext) {
          case '.js':
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            break;
          case '.json':
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            break;
          case '.xml':
            res.setHeader('Content-Type', 'application/xml; charset=utf-8');
            break;
          case '.css':
            res.setHeader('Content-Type', 'text/css; charset=utf-8');
            break;
          case '.html':
            res.setHeader('Content-Type', 'text/html; charset=utf-8');
            break;
        }
      } catch {}
    }
  };
  
  // Serve UI5 app webapp directory at both /ui5 and /ui5app/ endpoints
  const ui5WebappPath = path.join(ui5AppPath, 'webapp');
  
  app.use('/ui5', express.static(ui5WebappPath, ui5StaticConfig));
  app.use('/ui5app', express.static(ui5WebappPath, ui5StaticConfig));
  
  // Serve UI5 app index.html for /ui5app/ root requests
  app.get('/ui5app/', (req, res) => {
    const indexPath = path.join(ui5WebappPath, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/html');
      res.sendFile(indexPath);
    } else {
      res.status(404).json({ error: 'UI5 app index.html not found' });
    }
  });
  
  // Serve UI5 app index.html for /ui5/ root requests
  app.get('/ui5/', (req, res) => {
    const indexPath = path.join(ui5WebappPath, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/html');
      res.sendFile(indexPath);
    } else {
      res.status(404).json({ error: 'UI5 app index.html not found' });
    }
  });
}

// Lightweight proxy for SAP UI5 resources to avoid CORS by same-origin routing
app.get('/resources/*', (req, res) => {
  try {
    const subPath = (req.params && req.params[0]) ? req.params[0] : req.originalUrl.replace(/^\/resources\/?/, '');
    const url = `https://ui5.sap.com/resources/${subPath}`;
    const upstreamReq = https.get(url, (upstream) => {
      try {
        res.status(upstream.statusCode || 200);
        const hdrs = upstream.headers || {};
        Object.keys(hdrs).forEach((k) => {
          const lk = k.toLowerCase();
          if (lk === 'content-length' || lk === 'transfer-encoding') return;
          res.setHeader(k, hdrs[k]);
        });
        pipeline(upstream, res, (err) => {
          if (err) {
            try { if (!res.headersSent) res.status(502).end('Proxy pipeline error'); else res.end(); } catch {}
            logEvent('proxy', 'UI5 pipeline error', { error: String(err), path: subPath });
          }
        });
      } catch (e) {
        try { if (!res.headersSent) res.status(500).end('Proxy error'); } catch {}
        logEvent('proxy', 'UI5 proxy handler error', { error: String(e), path: subPath });
      }
    });
    upstreamReq.setTimeout(15000, () => { try { upstreamReq.destroy(new Error('timeout')); } catch {} });
    upstreamReq.on('error', (err) => {
      try { if (!res.headersSent) res.status(502).end('Upstream error'); else res.end(); } catch {}
      logEvent('proxy', 'UI5 upstream error', { error: String(err), path: subPath });
    });
    req.on('close', () => { try { upstreamReq.destroy(); } catch {} });
  } catch (e) {
    try { if (!res.headersSent) res.status(500).end('Proxy handler error'); } catch {}
    logEvent('proxy', 'UI5 proxy outer error', { error: String(e) });
  }
});

// (removed) Express logging for /socket.io to avoid interference

// Mock data storage
let warehouseData = {};
const dataPath = path.join(__dirname, '../data/warehouse.json');
// Guards for file writes vs watcher reloads
let lastDataWriteTs = 0;
let fileReloadTimer = null;

function clearMovementTimers() {
  try {
    if (warehouseData && Array.isArray(warehouseData.forklifts)) {
      warehouseData.forklifts.forEach(f => {
        ensureNonEnumerableTimerProperty(f);
        if (f && f._movementTimer) {
          clearInterval(f._movementTimer);
          try { Object.defineProperty(f, '_movementTimer', { value: null, writable: true, configurable: true, enumerable: false }); } catch { f._movementTimer = null }
        }
      });
      logEvent('move', 'Cleared movement timers', { forklifts: warehouseData.forklifts.length });
    }
  } catch (e) {
    logEvent('error', 'Error clearing movement timers', { error: String(e) });
  }
}

// Normalize forklifts to a configurable count (default 5)
function normalizeForkliftsToCount(count = 5, opts = {}) {
  try {
    const desired = Math.max(1, Number(count) || 5);
    if (!warehouseData || !Array.isArray(warehouseData.forklifts)) {
      warehouseData.forklifts = [];
    }
    // Stop timers on existing forklifts first
    clearMovementTimers();

    // Helper: compute aisle centers (x) from bins of aisle A1..An
    const bins = Array.isArray(warehouseData.bins) ? warehouseData.bins : [];
    const aisleCenters = [];
    try {
      const aisles = {};
      bins.forEach(b => {
        const m = String(b.aisle || '').match(/^A(\d+)$/i);
        if (m) {
          const key = m[0].toUpperCase();
          if (!aisles[key]) aisles[key] = { xs: [] };
          aisles[key].xs.push(Number(b.x) || 0);
        }
      });
      const entries = Object.entries(aisles).sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1)));
      entries.forEach(([key, val]) => {
        if (val.xs.length) {
          // bins are stored at +/- aisleDepth; center is approximately mean x
          const mean = val.xs.reduce((s, v) => s + v, 0) / val.xs.length;
          aisleCenters.push({ aisle: key, x: mean });
        }
      });
    } catch {}

    // Trim or expand to desired forklifts
    // Default visible positions for forklifts (well inside walls, on open floor)
    const defaultPositions = [
      { x: -40, y: -60 },  // near outbound area
      { x: 0,   y: -20 },  // center of warehouse
      { x: 65,  y: -16 },  // near racks corridor
      { x: -75, y: -8  },  // Hanel area corridor
      { x: -20, y: 60  },  // staging area
      { x: 30,  y: 40  },  // mid-warehouse
      { x: -50, y: 20  },  // left corridor
      { x: 50,  y: -50 },  // right side
    ];
    const base = warehouseData.forklifts.slice(0, desired).map((f, i) => {
      const mapped = { ...f, id: `FL-${String(i + 1).padStart(3, '0')}`, name: `Forklift ${i + 1}` };
      // If forklift is at a wall edge (within 2 units of warehouse boundary), reposition it
      const halfWh = 100; // WAREHOUSE_SIZE / 2
      if (Math.abs(mapped.x || 0) > halfWh - 3 || Math.abs(mapped.y || 0) > halfWh - 3) {
        const dp = defaultPositions[i % defaultPositions.length];
        mapped.x = dp.x;
        mapped.y = dp.y;
      }
      return mapped;
    });
    while (base.length < desired) {
      const idx = base.length + 1;
      // Use default positions that are clearly visible on the warehouse floor
      const dp = defaultPositions[(idx - 1) % defaultPositions.length];
      let x = dp.x;
      let y = dp.y;
      // Add slight offset for forklifts beyond the default positions array to avoid overlap
      if (idx > defaultPositions.length) {
        x += (idx - defaultPositions.length) * 8;
        y += (idx - defaultPositions.length) * 5;
      }
      base.push({
        id: `FL-${String(idx).padStart(3, '0')}`,
        name: `Forklift ${idx}`,
        x,
        y,
        z: 0,
        status: 'idle',
        batteryLevel: 85 + Math.floor(Math.random() * 15),
        currentTask: null,
        path: null,
        targetBin: null,
        speed: 2,
        maxSpeed: 5
      });
    }
    warehouseData.forklifts = base;
    // Ensure timers are non-enumerable
    warehouseData.forklifts.forEach(f => ensureNonEnumerableTimerProperty(f));
    // Persist to file
    const dataDir = path.dirname(dataPath);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(dataPath, JSON.stringify(warehouseData, null, 2));
    lastDataWriteTs = Date.now();
    // Emit updates
    io.emit('state', { bins: warehouseData.bins, forklifts: warehouseData.forklifts });
    io.emit('dataReload', warehouseData);
    logEvent('generate', `Normalized forklifts to ${desired}`, { forklifts: warehouseData.forklifts.length });
    return { ok: true, forklifts: warehouseData.forklifts.length };
  } catch (e) {
    logEvent('error', 'normalizeForkliftsToCount failed', { error: String(e) });
    return { ok: false, error: 'Failed to normalize forklifts' };
  }
}

// Generate warehouse layout (defaults: 5 aisles x 5 positions/side = 50 bins)
function generateWarehouseLayout(opts = {}) {
  const {
    aisleCount = 5,
    positionsPerSide = 5, // bins per side per aisle
    aisleWidth = 15,
    binSpacing = 6,
    aisleDepth = 8,
    forkliftCount = 5,
    allowedAll = true,
    levels = 1, // stacked levels (vertical)
    levelHeight = 3.5, // vertical spacing between levels
    occupancyRate = 0.3
  } = opts;
  const bins = [];
  const forklifts = [];
  // Total bins = aisleCount * positionsPerSide * 2
  const binsPerAisle = positionsPerSide;
  let binId = 1;
  for (let aisle = 1; aisle <= aisleCount; aisle++) {
    const aisleX = (aisle - 1) * aisleWidth;
    for (let position = 0; position < binsPerAisle; position++) {
      const binZ = (position - binsPerAisle/2) * binSpacing;
      for (let level = 0; level < levels; level++) {
        const zOffset = level * levelHeight;
        // Left side
        bins.push({
          id: `BIN-${String(binId).padStart(3, '0')}`,
          x: aisleX - aisleDepth,
          y: binZ,
          z: zOffset,
          aisle: `A${aisle}`,
          position: position + 1,
          side: 'L',
          level: level + 1,
          status: Math.random() < occupancyRate ? 'occupied' : 'empty',
          length: 2,
          width: 2,
          height: 3,
          capacity: 100,
          currentLoad: Math.random() > 0.7 ? Math.floor(Math.random() * 100) : 0
        });
        binId++;
        // Right side
        bins.push({
          id: `BIN-${String(binId).padStart(3, '0')}`,
          x: aisleX + aisleDepth,
          y: binZ,
          z: zOffset,
          aisle: `A${aisle}`,
          position: position + 1,
          side: 'R',
          level: level + 1,
          status: Math.random() < occupancyRate ? 'occupied' : 'empty',
          length: 2,
          width: 2,
          height: 3,
          capacity: 100,
          currentLoad: Math.random() > 0.7 ? Math.floor(Math.random() * 100) : 0
        });
        binId++;
      }
    }
  }
  // Forklifts: default to forkliftCount (access to all aisles by default)
  for (let i = 1; i <= forkliftCount; i++) {
    const id = `FL-${String(i).padStart(3, '0')}`;
    // Stagger starting positions across first and last aisle
    const startAisleIndex = i === 1 ? 1 : aisleCount; // 1-based
    const x = (startAisleIndex - 1) * aisleWidth;
    const forklift = {
      id,
      name: `Forklift ${i}`,
      x,
      y: 0,
      z: 0,
      status: 'idle',
      batteryLevel: 85 + Math.floor(Math.random() * 15),
      currentTask: null,
      path: null,
      targetBin: null,
      speed: 2,
      maxSpeed: 5
    };
    if (!allowedAll) {
      // If not allowedAll, give full aisle list explicitly
      forklift.allowedAisles = Array.from({ length: aisleCount }, (_, idx) => `A${idx + 1}`);
    } // else omit allowedAisles so forklift can access any aisle
    forklifts.push(forklift);
    ensureNonEnumerableTimerProperty(forklift);
  }
  return { bins, forklifts };
}

// Generate bins based on a target total count with non-uniform stacking per slot
function generateWarehouseByTotalBins(totalBins, opts = {}) {
  const {
    positionsPerSide = 5,
    aisleWidth = 15,
    binSpacing = 6,
    aisleDepth = 8,
    forkliftCount = 5,
    allowedAll = true,
    minLevels = 1,
    maxLevels = 3,
    levelHeight = 3.5,
    occupancyRate = 0.3,
    aisleCount: providedAisleCount
  } = opts;

  const bins = [];
  const forklifts = [];
  const avgLevels = Math.max(1, (Number(minLevels) + Number(maxLevels)) / 2);
  const capacityPerAisle = positionsPerSide * 2 * avgLevels;
  const aisleCount = providedAisleCount && providedAisleCount > 0
    ? providedAisleCount
    : Math.max(1, Math.ceil(totalBins / capacityPerAisle));

  let binId = 1;
  let created = 0;
  for (let aisle = 1; aisle <= aisleCount && created < totalBins; aisle++) {
    const aisleX = (aisle - 1) * aisleWidth;
    for (let position = 0; position < positionsPerSide && created < totalBins; position++) {
      const binZ = (position - positionsPerSide / 2) * binSpacing;
      for (const side of ['L', 'R']) {
        if (created >= totalBins) break;
        // choose a non-uniform level count for this (aisle, position, side)
        const lvlMax = Math.max(minLevels, maxLevels);
        const lvlMin = Math.min(minLevels, maxLevels);
        const lvlCount = Math.floor(lvlMin + Math.random() * (lvlMax - lvlMin + 1));
        const levelsForThis = Math.max(1, Math.min(lvlCount, totalBins - created));
        for (let level = 0; level < levelsForThis; level++) {
          const zOffset = level * levelHeight;
          bins.push({
            id: `BIN-${String(binId).padStart(3, '0')}`,
            x: side === 'L' ? aisleX - aisleDepth : aisleX + aisleDepth,
            y: binZ,
            z: zOffset,
            aisle: `A${aisle}`,
            position: position + 1,
            side,
            level: level + 1,
            status: Math.random() < occupancyRate ? 'occupied' : 'empty',
            length: 2,
            width: 2,
            height: 3,
            capacity: 100,
            currentLoad: Math.random() > 0.7 ? Math.floor(Math.random() * 100) : 0
          });
          binId++;
          created++;
          if (created >= totalBins) break;
        }
      }
    }
  }

  // Forklifts: default to forkliftCount (access to all aisles by default)
  for (let i = 1; i <= forkliftCount; i++) {
    const id = `FL-${String(i).padStart(3, '0')}`;
    const startAisleIndex = i === 1 ? 1 : Math.min(aisleCount, Math.max(1, aisleCount));
    const x = (startAisleIndex - 1) * aisleWidth;
    const forklift = {
      id,
      name: `Forklift ${i}`,
      x,
      y: 0,
      z: 0,
      status: 'idle',
      batteryLevel: 85 + Math.floor(Math.random() * 15),
      currentTask: null,
      path: null,
      targetBin: null,
      speed: 2,
      maxSpeed: 5
    };
    if (!allowedAll) {
      forklift.allowedAisles = Array.from({ length: aisleCount }, (_, idx) => `A${idx + 1}`);
    }
    forklifts.push(forklift);
    ensureNonEnumerableTimerProperty(forklift);
  }
  return { bins, forklifts };
}

// Load warehouse data
function loadWarehouseData() {
  try {
    // Ensure existing timers are stopped before swap
    clearMovementTimers();
    if (fs.existsSync(dataPath)) {
      const rawData = fs.readFileSync(dataPath, 'utf8');
      warehouseData = JSON.parse(rawData);
      // Sanitize to floor-only: drop mezzanine bins/fields and persist if changed
      sanitizeFloorOnly(warehouseData);
    // Inject zones (outbound doors, receiving doors, production) and persist if new bins were added
    const beforeBins = Array.isArray(warehouseData.bins) ? warehouseData.bins.length : 0;
    ensureZones(warehouseData);
    const afterBins = Array.isArray(warehouseData.bins) ? warehouseData.bins.length : 0;
    if (afterBins > beforeBins) {
          try {
            fs.writeFileSync(dataPath, JSON.stringify(warehouseData, null, 2));
            lastDataWriteTs = Date.now();
            logEvent('data', 'Persisted zone bins after ensureZones', { before: beforeBins, after: afterBins, added: afterBins - beforeBins });
          } catch (e) {
            console.warn('Failed to persist zone additions', e);
          }
        }
      console.log(`Loaded warehouse data: ${warehouseData.bins?.length || 0} bins, ${warehouseData.forklifts?.length || 0} forklifts`);
      logEvent('data', 'Loaded warehouse data from file', { bins: warehouseData.bins?.length || 0, forklifts: warehouseData.forklifts?.length || 0 });
      // Reset any stale movement state from previous session
      if (Array.isArray(warehouseData.forklifts)) {
        warehouseData.forklifts.forEach(f => {
          ensureNonEnumerableTimerProperty(f);
          if (f.status === 'moving' || f.path) {
            logEvent('data', 'Clearing stale movement state on startup', { id: f.id, hadPath: !!f.path, status: f.status });
            f.status = 'idle';
            f.path = null;
            f.currentStepIndex = 0;
            f.atTarget = false;
          }
        });
      }
    } else {
      console.log('No warehouse data file found, generating new layout (50 bins default)');
  warehouseData = generateWarehouseLayout();
  ensureZones(warehouseData);
      const dataDir = path.dirname(dataPath);
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      fs.writeFileSync(dataPath, JSON.stringify(warehouseData, null, 2));
      console.log(`Generated warehouse data: ${warehouseData.bins?.length || 0} bins, ${warehouseData.forklifts?.length || 0} forklifts`);
      logEvent('data', 'Generated default warehouse data', { bins: warehouseData.bins?.length || 0, forklifts: warehouseData.forklifts?.length || 0 });
    }
  } catch (error) {
    console.error('Error loading warehouse data:', error);
    warehouseData = generateWarehouseLayout();
    logEvent('error', 'Error loading data, generated new', { error: String(error) });
  }
}

// Remove all mezzanine-related artifacts from the in-memory data and persist if changed
function sanitizeFloorOnly(data) {
  try {
    if (!data || typeof data !== 'object') return;
    let changed = false;
    // Filter bins to remove mezzanine ones (by area or id prefix)
    if (Array.isArray(data.bins)) {
      const before = data.bins.length;
      data.bins = data.bins.filter(b => !(b && (b.area === 'MEZZ' || (typeof b.id === 'string' && b.id.startsWith('MEZZ-')))));
      if (data.bins.length !== before) {
        changed = true;
        logEvent('data', 'Removed mezzanine bins', { before, after: data.bins.length, removed: before - data.bins.length });
      }
    }
    // Clean areas list to exclude MEZZ
    if (Array.isArray(data.areas)) {
      const beforeAreas = data.areas.slice();
      data.areas = data.areas.filter(a => a !== 'MEZZ');
      if (beforeAreas.length !== data.areas.length) {
        changed = true;
        logEvent('data', 'Updated areas to floor-only', { before: beforeAreas, after: data.areas });
      }
      if (data.areas.length === 0) {
        data.areas = ['GROUND'];
        changed = true;
      }
    }
    // Remove chute/bufferZones as they belong to mezzanine flow
    if (Array.isArray(data.chutes) && data.chutes.length) {
      data.chutes = [];
      changed = true;
      logEvent('data', 'Cleared chutes for floor-only mode');
    }
    if (Array.isArray(data.bufferZones) && data.bufferZones.length) {
      data.bufferZones = [];
      changed = true;
      logEvent('data', 'Cleared bufferZones for floor-only mode');
    }
    // Persist back to file if modified
    if (changed) {
      try {
        fs.writeFileSync(dataPath, JSON.stringify(data, null, 2));
        lastDataWriteTs = Date.now();
      } catch (e) {
        console.warn('sanitizeFloorOnly: failed to persist cleaned data', e);
      }
    }
  } catch (e) {
    console.warn('sanitizeFloorOnly failed', e);
  }
}

// Watch for changes in warehouse data
chokidar.watch(dataPath).on('change', () => {
  const now = Date.now();
  if (now - lastDataWriteTs < 800) {
    // Ignore watcher events caused by our own recent writes
    logEvent('data', 'File change ignored (self-write guard)');
    return;
  }
  if (fileReloadTimer) clearTimeout(fileReloadTimer);
  fileReloadTimer = setTimeout(() => {
    console.log('Warehouse data changed, reloading...');
    loadWarehouseData();
    io.emit('dataReload', warehouseData);
    logEvent('data', 'Data file changed and reloaded', { bins: warehouseData.bins?.length || 0, forklifts: warehouseData.forklifts?.length || 0 });
  }, 300);
});

// API Routes
app.get('/api/ping', (req, res) => {
  res.json({ pong: true, now: new Date().toISOString() });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    pid: process.pid,
    port: PORT,
    uptimeSeconds: Math.round(process.uptime()),
    bins: warehouseData.bins?.length || 0,
    forklifts: warehouseData.forklifts?.length || 0
  });
});

// UI settings: get + update
app.get('/api/ui/settings', (req, res) => {
  res.json({ ...uiSettings, ts: Date.now() });
});
app.post('/api/ui/settings', (req, res) => {
  try {
    const body = req.body || {};
    let changed = false;
    if (typeof body.followSelected === 'boolean' && body.followSelected !== uiSettings.followSelected) {
      uiSettings.followSelected = body.followSelected; changed = true;
    }
    if (typeof body.showConveyors === 'boolean' && body.showConveyors !== uiSettings.showConveyors) {
      uiSettings.showConveyors = body.showConveyors; changed = true;
    }
    if (changed) {
      io.emit('uiSettings', { ...uiSettings, ts: Date.now() });
      logEvent('ui', 'Updated uiSettings', { ...uiSettings });
    }
    res.json({ ok: true, ...uiSettings });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Failed to update settings' });
  }
});

// UI selection: get + update
app.get('/api/ui/selection', (req, res) => {
  try {
    res.json({ ...uiSelection, ts: Date.now() });
  } catch (e) {
    res.status(500).json({ error: 'Failed to get selection' });
  }
});
app.post('/api/ui/selection', (req, res) => {
  try {
    const body = req.body || {};
    let changed = false;
    // Light validation: only accept ids that exist (if provided)
    const ids = {
      forklift: String(body.selectedForkliftId || ''),
      source: String(body.selectedSourceBinId || ''),
      dest: String(body.selectedDestBinId || '')
    };
    if (ids.forklift) {
      const exists = (warehouseData.forklifts || []).some(f => f.id === ids.forklift);
      if (exists && uiSelection.selectedForkliftId !== ids.forklift) { uiSelection.selectedForkliftId = ids.forklift; changed = true; }
    }
    if (ids.source) {
      const exists = (warehouseData.bins || []).some(b => b.id === ids.source);
      if (exists && uiSelection.selectedSourceBinId !== ids.source) { uiSelection.selectedSourceBinId = ids.source; changed = true; }
    }
    if (ids.dest) {
      const exists = (warehouseData.bins || []).some(b => b.id === ids.dest);
      if (exists && uiSelection.selectedDestBinId !== ids.dest) { uiSelection.selectedDestBinId = ids.dest; changed = true; }
    }
    if (changed) {
      io.emit('uiSelection', { ...uiSelection, ts: Date.now() });
      logEvent('ui', 'Updated uiSelection', { ...uiSelection });
    }
    res.json({ ok: true, ...uiSelection });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Failed to update selection' });
  }
});

app.get('/api/bins', (req, res) => {
  // Guarantee door bins exist before responding
  ensureZones(warehouseData);
  res.json(warehouseData.bins || []);
});

app.get('/api/forklifts', (req, res) => {
  res.json(warehouseData.forklifts || []);
});

app.get('/api/warehouse', (req, res) => {
  res.json(warehouseData);
});

// Conveyor: geometry/config (read-only)
app.get('/api/conveyors', (req, res) => {
  try {
    if (!conveyorModel || !Array.isArray(conveyorModel.nodes)) loadConveyorModel();
    res.json({
      configPath: conveyorConfigPath,
      nodes: conveyorModel.nodes || [],
      segments: conveyorModel.segments || [],
      lanes: conveyorModel.lanes || [],
      diverters: conveyorModel.diverters || []
    });
  } catch (e) {
    res.status(500).json({ error: 'conveyors failed' });
  }
});

// Conveyor: reload from disk
app.post('/api/conveyors/reload', (req, res) => {
  try {
    loadConveyorModel();
    res.json({ status: 'reloaded', nodes: conveyorModel.nodes?.length || 0, segments: conveyorModel.segments?.length || 0 });
  } catch (e) {
    res.status(500).json({ error: 'reload failed' });
  }
});

// Conveyor: state & metrics (stubs)
app.get('/api/conveyors/state', (req, res) => {
  res.json({ zones: [], items: [], alarms: [] });
});
app.get('/api/conveyors/metrics', (req, res) => {
  res.json({ throughputPerHour: 0, laneUtilization: [], jams: 0, ts: Date.now() });
});

app.post('/api/reload', (req, res) => {
  loadWarehouseData();
  res.json({ status: 'reloaded', data: warehouseData });
});

// Normalize forklifts to a count (default 5) and broadcast
app.post('/api/normalizeForklifts', (req, res) => {
  try {
    const body = req.body || {};
    const count = Number(body.count ?? req.query?.count ?? 5);
    const result = normalizeForkliftsToCount(Number.isFinite(count) ? count : 5);
    if (!result.ok) return res.status(500).json({ status: 'failed', error: result.error });
    res.json({ status: 'success', forklifts: result.forklifts });
  } catch (e) {
    res.status(500).json({ status: 'failed', error: 'normalize failed' });
  }
});

// Generate a fresh layout (defaults to 50 bins) and persist to file
app.post('/api/generate', (req, res) => {
  try {
    const { aisleCount = 5, positionsPerSide = 5, forkliftCount = 5, allowedAll = true, levels = 1, levelHeight = 3.5, totalBins = null, minLevels = 1, maxLevels = 3, occupancyRate = 0.3 } = req.body || {};
    // Stop any ongoing movements before replacing data
    clearMovementTimers();
    if (Number.isFinite(totalBins) && totalBins > 0) {
      warehouseData = generateWarehouseByTotalBins(Number(totalBins), { positionsPerSide, forkliftCount, allowedAll, minLevels, maxLevels, levelHeight, aisleCount, occupancyRate });
    } else {
      warehouseData = generateWarehouseLayout({ aisleCount, positionsPerSide, forkliftCount, allowedAll, levels, levelHeight, occupancyRate });
    }
  // Always add / refresh zones after generation
  ensureZones(warehouseData);
    const dataDir = path.dirname(dataPath);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(dataPath, JSON.stringify(warehouseData, null, 2));
    lastDataWriteTs = Date.now();
    // Emit both state and dataReload to cover all clients
    io.emit('state', { bins: warehouseData.bins, forklifts: warehouseData.forklifts });
    io.emit('dataReload', warehouseData);
    logEvent('generate', 'Generated new layout', { mode: totalBins ? 'totalBins' : 'grid', totalBins, aisleCount, positionsPerSide, forkliftCount, allowedAll, levels, levelHeight, minLevels, maxLevels, occupancyRate, bins: warehouseData.bins.length, forklifts: warehouseData.forklifts.length });
    res.json({ status: 'generated', mode: totalBins ? 'totalBins' : 'grid', totalBins, aisles: aisleCount, positionsPerSide, forkliftCount, allowedAll, levels, levelHeight, minLevels, maxLevels, occupancyRate, bins: warehouseData.bins.length, forklifts: warehouseData.forklifts.length });
  } catch (e) {
    console.error('Generate error:', e);
    logEvent('error', 'Generate layout failed', { error: String(e) });
    res.status(500).json({ error: 'Failed to generate layout' });
  }
});

// Zones summary
app.get('/api/zones', (req, res) => {
  try {
    ensureZones(warehouseData);
    const bins = warehouseData.bins || [];
    const outboundDoors = bins.filter(b => b.status === 'door');
    const receivingDoors = bins.filter(b => b.status === 'receiving');
    const production = bins.filter(b => b.status === 'production'); // area only
    const productionBins = bins.filter(b => b.status === 'prod-bin');
    const stagingBins = bins.filter(b => b.status === 'staging');
    const rackBins = bins.filter(b => /^RACK\d+$/i.test(String(b.aisle||'')));
    // rack extents for labeling (min/max per rack aisle)
    const rackExtents = {};
    rackBins.forEach(b => {
      const aisle = String(b.aisle||'');
      if (!rackExtents[aisle]) rackExtents[aisle] = { minX: b.x, maxX: b.x, minY: b.y, maxY: b.y, count: 0 };
      const ex = rackExtents[aisle];
      ex.minX = Math.min(ex.minX, b.x); ex.maxX = Math.max(ex.maxX, b.x);
      ex.minY = Math.min(ex.minY, b.y); ex.maxY = Math.max(ex.maxY, b.y);
      ex.count++;
    });
    // staging extents per staging aisle (e.g., STG-RECV-1)
    const stagingExtents = {};
    stagingBins.forEach(b => {
      const aisle = String(b.aisle||'');
      if (!stagingExtents[aisle]) stagingExtents[aisle] = { minX: b.x, maxX: b.x, minY: b.y, maxY: b.y, count: 0 };
      const ex = stagingExtents[aisle];
      ex.minX = Math.min(ex.minX, b.x); ex.maxX = Math.max(ex.maxX, b.x);
      ex.minY = Math.min(ex.minY, b.y); ex.maxY = Math.max(ex.maxY, b.y);
      ex.count++;
    });
    // Hanel extents
    const hanelBins = bins.filter(b => b.aisle === 'HANEL');
    const hanelExtents = {};
    if (hanelBins.length) {
      hanelExtents.HANEL = {
        minX: Math.min(...hanelBins.map(b => b.x)),
        maxX: Math.max(...hanelBins.map(b => b.x)),
        minY: Math.min(...hanelBins.map(b => b.y)),
        maxY: Math.max(...hanelBins.map(b => b.y)),
        levels: HANEL_LEVELS,
        binsPerLevel: HANEL_BINS_PER_LEVEL,
        count: hanelBins.length
      };
    }
    res.json({ outboundDoors, receivingDoors, production, productionBins: productionBins.length, stagingBins: stagingBins.length, racks: rackBins.length, rackExtents, stagingExtents, hanelExtents, hanelBins: hanelBins.length });
  } catch (e) {
    res.status(500).json({ error: 'zones failed' });
  }
});

// Flow: Receiving door -> Bin
app.post('/api/flow/receiveToBin', (req, res) => {
  try {
    const { forkliftId, receivingId, recvId, destBinId } = req.body || {};
    const rxId = receivingId || recvId; // allow either name
    if (!forkliftId || !rxId || !destBinId) return res.status(400).json({ error: 'forkliftId, receivingId, destBinId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const recv = warehouseData.bins?.find(b => b.id === rxId && b.status === 'receiving');
    const dest = warehouseData.bins?.find(b => b.id === destBinId);
    if (!forklift || !recv || !dest) return res.status(400).json({ error: 'Invalid forklift, receiving door, or destination bin' });
    // Validate access to destination aisle if restricted (ignore non-aisle zones)
    if (Array.isArray(forklift.allowedAisles) && forklift.allowedAisles.length > 0) {
      const blocked = [dest].filter(b => !['door', 'receiving', 'production'].includes(b.status) && !forklift.allowedAisles.includes(b.aisle));
      if (blocked.length) return res.status(400).json({ error: `Forklift cannot access aisle ${blocked.map(b=>b.aisle).join(', ')}` });
    }
    const fullPath = buildTripPath(forklift.x, forklift.y, recv.x, recv.y, dest.x, dest.y);
    forklift.targetBin = destBinId;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, receivingId: rxId, destBinId, steps: fullPath.length, mode: 'receiveToBin' });
    logEvent('flow', 'receiveToBin', { forkliftId, rxId, destBinId, steps: fullPath.length, toRecv: toRecv.length, toDest: toDest.length });
    return res.json({ status: 'success', forkliftId, receivingId: rxId, destBinId, steps: fullPath.length });
  } catch (e) {
    console.error('receiveToBin error:', e);
    logEvent('error', 'receiveToBin failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Flow: Receiving door -> Outbound door (e.g., recv-1 -> door-2)
app.post('/api/flow/receiveToOutbound', (req, res) => {
  try {
    const { forkliftId, receivingId, recvId, doorId } = req.body || {};
    const rxId = receivingId || recvId;
    if (!forkliftId || !rxId || !doorId) return res.status(400).json({ error: 'forkliftId, receivingId, doorId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const recv = warehouseData.bins?.find(b => b.id === rxId && b.status === 'receiving');
    const door = warehouseData.bins?.find(b => b.id === doorId && b.status === 'door');
    if (!forklift || !recv || !door) return res.status(400).json({ error: 'Invalid forklift, receiving door, or outbound door' });
    const fullPath = buildTripPath(forklift.x, forklift.y, recv.x, recv.y, door.x, door.y);
    forklift.targetBin = door.id;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, receivingId: rxId, doorId, steps: fullPath.length, mode: 'receiveToOutbound' });
    logEvent('flow', 'receiveToOutbound', { forkliftId, receivingId: rxId, doorId, steps: fullPath.length, toRecv: toRecv.length, toDoor: toDoor.length });
    return res.json({ status: 'success', forkliftId, receivingId: rxId, doorId, steps: fullPath.length });
  } catch (e) {
    console.error('receiveToOutbound error:', e);
    logEvent('error', 'receiveToOutbound failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Alias: Receiving door -> Storage (same as receiveToBin)
app.post('/api/flow/receiveToStorage', (req, res) => {
  try {
    // Delegate to receiveToBin handler by reusing logic
    const { forkliftId, receivingId, recvId, destBinId } = req.body || {};
    if (!forkliftId || !(receivingId || recvId) || !destBinId) return res.status(400).json({ error: 'forkliftId, receivingId, destBinId required' });
    // Manually call internal logic similar to receiveToBin to avoid double JSON parsing
    ensureZones(warehouseData);
    const rxId = receivingId || recvId;
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const recv = warehouseData.bins?.find(b => b.id === rxId && b.status === 'receiving');
    const dest = warehouseData.bins?.find(b => b.id === destBinId);
    if (!forklift || !recv || !dest) return res.status(400).json({ error: 'Invalid forklift, receiving door, or destination bin' });
    if (Array.isArray(forklift.allowedAisles) && forklift.allowedAisles.length > 0) {
      const blocked = [dest].filter(b => !['door', 'receiving', 'production'].includes(b.status) && !forklift.allowedAisles.includes(b.aisle));
      if (blocked.length) return res.status(400).json({ error: `Forklift cannot access aisle ${blocked.map(b=>b.aisle).join(', ')}` });
    }
    const fullPath = buildTripPath(forklift.x, forklift.y, recv.x, recv.y, dest.x, dest.y);
    forklift.targetBin = destBinId;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, receivingId: rxId, destBinId, steps: fullPath.length, mode: 'receiveToStorage' });
    logEvent('flow', 'receiveToStorage', { forkliftId, receivingId: rxId, destBinId, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, receivingId: rxId, destBinId, steps: fullPath.length });
  } catch (e) {
    console.error('receiveToStorage error:', e);
    logEvent('error', 'receiveToStorage failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Flow: Bin -> Production area (default production-1)
app.post('/api/flow/binToProduction', (req, res) => {
  try {
    const { forkliftId, sourceBinId, destProductionId } = req.body || {};
    if (!forkliftId || !sourceBinId) return res.status(400).json({ error: 'forkliftId, sourceBinId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const source = warehouseData.bins?.find(b => b.id === sourceBinId);
    const production = warehouseData.bins?.find(b => b.id === (destProductionId || 'production-1') && b.status === 'production');
    if (!forklift || !source || !production) return res.status(400).json({ error: 'Invalid forklift, source bin, or production area' });
    if (Array.isArray(forklift.allowedAisles) && forklift.allowedAisles.length > 0) {
      const blocked = [source].filter(b => !['door', 'receiving', 'production'].includes(b.status) && !forklift.allowedAisles.includes(b.aisle));
      if (blocked.length) return res.status(400).json({ error: `Forklift cannot access aisle ${blocked.map(b=>b.aisle).join(', ')}` });
    }
    const fullPath = buildTripPath(forklift.x, forklift.y, source.x, source.y, production.x, production.y);
    forklift.targetBin = production.id;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, sourceBinId, destProductionId: production.id, steps: fullPath.length, mode: 'binToProduction' });
    logEvent('flow', 'binToProduction', { forkliftId, sourceBinId, destProductionId: production.id, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, sourceBinId, destProductionId: production.id, steps: fullPath.length });
  } catch (e) {
    console.error('binToProduction error:', e);
    logEvent('error', 'binToProduction failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Flow: Bin -> Outbound door
app.post('/api/flow/binToOutbound', (req, res) => {
  try {
    const { forkliftId, sourceBinId, doorId } = req.body || {};
    if (!forkliftId || !sourceBinId || !doorId) return res.status(400).json({ error: 'forkliftId, sourceBinId, doorId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const source = warehouseData.bins?.find(b => b.id === sourceBinId);
    const door = warehouseData.bins?.find(b => b.id === doorId && b.status === 'door');
    if (!forklift || !source || !door) return res.status(400).json({ error: 'Invalid forklift, source bin, or door' });
    if (Array.isArray(forklift.allowedAisles) && forklift.allowedAisles.length > 0) {
      const blocked = [source].filter(b => !['door', 'receiving', 'production'].includes(b.status) && !forklift.allowedAisles.includes(b.aisle));
      if (blocked.length) return res.status(400).json({ error: `Forklift cannot access aisle ${blocked.map(b=>b.aisle).join(', ')}` });
    }
    const fullPath = buildTripPath(forklift.x, forklift.y, source.x, source.y, door.x, door.y);
    forklift.targetBin = door.id;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, sourceBinId, doorId, steps: fullPath.length, mode: 'binToOutbound' });
    logEvent('flow', 'binToOutbound', { forkliftId, sourceBinId, doorId, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, sourceBinId, doorId, steps: fullPath.length });
  } catch (e) {
    console.error('binToOutbound error:', e);
    logEvent('error', 'binToOutbound failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Flow: Door -> Door (works for outbound<->outbound or receiving<->outbound, etc.)
app.post('/api/flow/doorToDoor', (req, res) => {
  try {
    const { forkliftId, fromDoorId, toDoorId } = req.body || {};
    if (!forkliftId || !fromDoorId || !toDoorId) return res.status(400).json({ error: 'forkliftId, fromDoorId, toDoorId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const from = warehouseData.bins?.find(b => b.id === fromDoorId && (b.status === 'door' || b.status === 'receiving'));
    const to = warehouseData.bins?.find(b => b.id === toDoorId && (b.status === 'door' || b.status === 'receiving'));
    if (!forklift || !from || !to) return res.status(400).json({ error: 'Invalid forklift or door ids' });
    const fullPath = buildTripPath(forklift.x, forklift.y, from.x, from.y, to.x, to.y);
    forklift.targetBin = to.id;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, fromDoorId, toDoorId, steps: fullPath.length, mode: 'doorToDoor' });
    logEvent('flow', 'doorToDoor', { forkliftId, fromDoorId, toDoorId, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, fromDoorId, toDoorId, steps: fullPath.length });
  } catch (e) {
    console.error('doorToDoor error:', e);
    logEvent('error', 'doorToDoor failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// REST: assign a single target task (fallback when sockets not available)
app.post('/api/assignTask', (req, res) => {
  try {
    const { forkliftId, targetBinId } = req.body || {};
    if (!forkliftId || !targetBinId) return res.status(400).json({ error: 'forkliftId and targetBinId required' });
    logEvent('task', 'Assign single task', { forkliftId, targetBinId });
    const ok = moveForkliftToBin(forkliftId, targetBinId);
    if (!ok) return res.status(400).json({ status: 'failed' });
    return res.json({ status: 'success', forkliftId, targetBinId });
  } catch (e) {
    console.error('assignTask error:', e);
    logEvent('error', 'assignTask failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// REST: assign a full trip from source to destination
app.post('/api/assignTrip', (req, res) => {
  try {
    const { forkliftId, sourceBinId, destBinId } = req.body || {};
    if (!forkliftId || !sourceBinId || !destBinId) return res.status(400).json({ error: 'forkliftId, sourceBinId, destBinId required' });
    // Ensure door bins exist before lookup (guards against race after generation)
    ensureDoorBins(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const source = warehouseData.bins?.find(b => b.id === sourceBinId);
    const dest = warehouseData.bins?.find(b => b.id === destBinId);
    if (!forklift || !source || !dest) return res.status(400).json({ error: 'Invalid forklift or bin(s)' });
    if (Array.isArray(forklift.allowedAisles) && forklift.allowedAisles.length > 0) {
      const ZONE_STATUSES = ['door','receiving','production','prod-bin','staging','hanel'];
      const blocked = [source, dest].filter(b => !ZONE_STATUSES.includes(b.status) && !forklift.allowedAisles.includes(b.aisle));
      if (blocked.length) {
        return res.status(400).json({ error: `Forklift cannot access one of the aisles: ${blocked.map(b=>b.aisle).join(', ')}` });
      }
    }
  const fullPath = buildTripPath(forklift.x, forklift.y, source.x, source.y, dest.x, dest.y);
    forklift.targetBin = destBinId;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, sourceBinId, destBinId, steps: fullPath.length, mode: 'assignTrip' });
  logEvent('trip', 'Assigned trip', { forkliftId, sourceBinId, destBinId, steps: fullPath.length, source:{x:source.x,y:source.y}, dest:{x:dest.x,y:dest.y} });
    return res.json({ status: 'success', forkliftId, sourceBinId, destBinId, steps: fullPath.length });
  } catch (e) {
    console.error('assignTrip error:', e);
    logEvent('error', 'assignTrip failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// REST: cancel a trip/movement for a forklift
app.post('/api/cancelTrip', (req, res) => {
  try {
    const { forkliftId } = req.body || {};
    if (!forkliftId) return res.status(400).json({ error: 'forkliftId required' });
    const result = cancelForkliftTrip(forkliftId);
    if (!result.ok) return res.status(400).json({ status: 'failed', error: result.error || 'Cancel failed' });
    return res.json({ status: 'success', forkliftId });
  } catch (e) {
    console.error('cancelTrip error:', e);
    logEvent('error', 'cancelTrip failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// REST: cancel all trips
app.post('/api/cancelAllTrips', (req, res) => {
  try {
    const result = cancelAllTrips();
    return res.json({ status: 'success', affected: result.affected });
  } catch (e) {
    console.error('cancelAllTrips error:', e);
    logEvent('error', 'cancelAllTrips failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// REST: pause a forklift trip
app.post('/api/pauseTrip', (req, res) => {
  try {
    const { forkliftId } = req.body || {};
    if (!forkliftId) return res.status(400).json({ error: 'forkliftId required' });
    const result = pauseForkliftTrip(forkliftId);
    if (!result.ok) return res.status(400).json({ status: 'failed', error: result.error });
    return res.json({ status: 'success', forkliftId });
  } catch (e) {
    console.error('pauseTrip error:', e);
    logEvent('error', 'pauseTrip failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// REST: resume a paused forklift trip
app.post('/api/resumeTrip', (req, res) => {
  try {
    const { forkliftId } = req.body || {};
    if (!forkliftId) return res.status(400).json({ error: 'forkliftId required' });
    const result = resumeForkliftTrip(forkliftId);
    if (!result.ok) return res.status(400).json({ status: 'failed', error: result.error });
    return res.json({ status: 'success', forkliftId });
  } catch (e) {
    console.error('resumeTrip error:', e);
    logEvent('error', 'resumeTrip failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// ── Busy Warehouse Simulation ──────────────────────────────────────────
// Continuously dispatches random trips to all forklifts over multiple waves.
let _busySimTimer = null;
let _busySimActive = false;

app.post('/api/simulate/busy', (req, res) => {
  try {
    const { waves = 5, delayMs = 4000 } = req.body || {};
    if (_busySimActive) return res.json({ status: 'already_running', message: 'Busy simulation is already active' });
    _busySimActive = true;
    const forklifts = warehouseData.forklifts || [];
    const bins = warehouseData.bins || [];
    if (forklifts.length === 0 || bins.length < 2) {
      _busySimActive = false;
      return res.status(400).json({ error: 'Need at least 1 forklift and 2 bins' });
    }
    ensureDoorBins(warehouseData);

    // Categorize bins for realistic routes
    const doors      = bins.filter(b => b.status === 'door');
    const receiving  = bins.filter(b => b.status === 'receiving');
    const production = bins.filter(b => b.status === 'production' || b.status === 'prod-bin');
    const staging    = bins.filter(b => b.status === 'staging');
    const storage    = bins.filter(b => !['door','receiving','production','prod-bin','staging','hanel'].includes(b.status));
    const allZones   = [doors, receiving, production, staging, storage].filter(z => z.length > 0);

    const pick = arr => arr[Math.floor(Math.random() * arr.length)];
    let waveNum = 0;
    let tripsAssigned = 0;

    function assignWave() {
      if (!_busySimActive || waveNum >= waves) {
        _busySimActive = false;
        _busySimTimer = null;
        logEvent('sim', 'Busy simulation finished', { totalWaves: waveNum, totalTrips: tripsAssigned });
        io.emit('busySimDone', { waves: waveNum, trips: tripsAssigned });
        return;
      }
      waveNum++;
      const idleForklifts = forklifts.filter(f => f.status !== 'moving');
      idleForklifts.forEach(fk => {
        try {
          // Pick random source and destination from different zones
          const srcZone = pick(allZones);
          let dstZone = pick(allZones);
          // Try to get a different zone for destination (more realistic movement)
          for (let attempt = 0; attempt < 4 && dstZone === srcZone && allZones.length > 1; attempt++) {
            dstZone = pick(allZones);
          }
          const src = pick(srcZone);
          const dst = pick(dstZone);
          if (!src || !dst || src.id === dst.id) return;
          const fullPath = buildTripPath(fk.x, fk.y, src.x, src.y, dst.x, dst.y);
          fk.targetBin = dst.id;
          simulateMovement(fk, fullPath);
          tripsAssigned++;
          logEvent('sim', 'Busy sim wave trip', { wave: waveNum, forkliftId: fk.id, src: src.id, dst: dst.id, steps: fullPath.length });
        } catch (e) {
          logEvent('error', 'Busy sim trip error', { forkliftId: fk.id, error: String(e) });
        }
      });
      logEvent('sim', 'Busy sim wave dispatched', { wave: waveNum, assigned: idleForklifts.length });
      _busySimTimer = setTimeout(assignWave, delayMs);
    }

    // Start first wave immediately
    assignWave();
    return res.json({ status: 'success', message: `Busy simulation started: ${waves} waves, ${delayMs}ms interval`, forklifts: forklifts.length });
  } catch (e) {
    _busySimActive = false;
    console.error('simulate/busy error:', e);
    logEvent('error', 'simulate/busy failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

app.post('/api/simulate/stop', (req, res) => {
  try {
    if (_busySimTimer) { clearTimeout(_busySimTimer); _busySimTimer = null; }
    const wasActive = _busySimActive;
    _busySimActive = false;
    // Also cancel all active trips
    cancelAllTrips();
    logEvent('sim', 'Busy simulation stopped', { wasActive });
    return res.json({ status: 'success', wasStopped: wasActive });
  } catch (e) {
    console.error('simulate/stop error:', e);
    res.status(500).json({ error: 'Internal error' });
  }
});

app.get('/api/simulate/status', (req, res) => {
  res.json({ active: _busySimActive });
});

// Debug: summary and logs
app.get('/api/debug/summary', (req, res) => {
  const mem = process.memoryUsage();
  const dataFileExists = fs.existsSync(dataPath);
  const distExists = fs.existsSync(frontendDistPath);
  const indexExists = distExists && fs.existsSync(path.join(frontendDistPath, 'index.html'));
  const sockets = io.sockets.sockets.size;
  res.json({
    status: 'OK',
    now: new Date().toISOString(),
    port: PORT,
    pid: process.pid,
    cwd: process.cwd(),
    node: process.version,
    env: { NODE_ENV: process.env.NODE_ENV || null },
    uptimeSeconds: Math.round(process.uptime()),
    memory: { rss: mem.rss, heapTotal: mem.heapTotal, heapUsed: mem.heapUsed },
    data: { bins: warehouseData.bins?.length || 0, forklifts: warehouseData.forklifts?.length || 0, dataPath, dataFileExists },
    frontend: { distExists, indexExists, distPath: frontendDistPath },
    sockets
  });
});

// Socket diagnostics endpoint
app.get('/api/debug/socket', (req, res) => {
  try {
    const sockets = Array.from(io.sockets.sockets.keys());
    res.json({ count: sockets.length, sockets });
  } catch (e) {
    res.status(500).json({ error: 'socket debug failed' });
  }
});

app.get('/api/debug/logs', (req, res) => {
  const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 100));
  const start = Math.max(0, debugEvents.length - limit);
  res.json(debugEvents.slice(start));
});

// Debug: list key available routes (static list for quick reference)
app.get('/api/debug/routes', (req, res) => {
  try {
    res.json({
      get: [
        '/api/ping',
        '/api/health',
        '/api/bins',
        '/api/forklifts',
        '/api/warehouse',
        '/api/conveyors',
        '/api/conveyors/state',
        '/api/conveyors/metrics',
        '/api/zones',
        '/api/debug/summary',
        '/api/debug/logs',
        '/api/debug/forklifts',
        '/api/debug/forklift/:id',
        '/api/debug/productionBinsCheck'
      ],
      post: [
        '/api/reload',
        '/api/conveyors/reload',
        '/api/conveyors/insert',
        '/api/staging/sendToConveyor',
        '/api/normalizeForklifts',
        '/api/generate',
        '/api/assignTask',
        '/api/assignTrip',
        '/api/cancelTrip',
        '/api/cancelAllTrips',
        '/api/pauseTrip',
        '/api/resumeTrip',
        '/api/flow/receiveToStaging',
        '/api/flow/receiveToBin',
        '/api/flow/receiveToOutbound',
        '/api/flow/receiveToStorage',
        '/api/flow/binToProduction',
        '/api/flow/binToOutbound',
        '/api/flow/doorToDoor',
        '/api/flow/sourceToDoor',
        '/api/flow/receiveToRack',
        '/api/flow/rackToOutbound',
        '/api/flow/receiveToProduction',
        '/api/flow/productionToOutbound',
        '/api/flow/sourceToProduction',
        '/api/flow/productionToBin',
        '/api/debug/clientError'
      ]
    });
  } catch (e) {
    res.status(500).json({ error: 'routes failed' });
  }
});

// Debug: verify production bins are outside the production area bounds
app.get('/api/debug/productionBinsCheck', (req, res) => {
  try {
    ensureZones(warehouseData);
    const bins = warehouseData.bins || [];
    const prodArea = bins.find(b => b.id === 'production-1' && b.status === 'production');
    if (!prodArea) return res.json({ productionArea: null, prodCount: 0, insideCount: 0, samples: [] });
    const minX = prodArea.x - (Number(prodArea.length) || 0) / 2;
    const maxX = prodArea.x + (Number(prodArea.length) || 0) / 2;
    const minY = prodArea.y - (Number(prodArea.width) || 0) / 2;
    const maxY = prodArea.y + (Number(prodArea.width) || 0) / 2;
    const prodBins = bins.filter(b => b.status === 'prod-bin');
    const inside = prodBins.filter(b => b.x >= minX && b.x <= maxX && b.y >= minY && b.y <= maxY);
    res.json({
      productionArea: { id: prodArea.id, x: prodArea.x, y: prodArea.y, length: prodArea.length, width: prodArea.width },
      prodCount: prodBins.length,
      insideCount: inside.length,
      insideIds: inside.slice(0, 10).map(b => b.id),
      sampleProdIds: prodBins.slice(0, 10).map(b => b.id)
    });
  } catch (e) {
    res.status(500).json({ error: 'productionBinsCheck failed' });
  }
});

// Intake client-side errors/unhandled rejections from the browser
// Capture client-side errors/unhandled rejections from the browser (single endpoint)
app.post('/api/debug/clientError', (req, res) => {
  try {
    const { type, message, filename, lineno, colno, stack } = req.body || {};
    logEvent('client', 'Client error', { type, message, filename, lineno, colno, stack: stack ? String(stack).slice(0, 2000) : null });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ ok: false });
  }
});

// Lightweight forklift debug snapshot
app.get('/api/debug/forklifts', (req, res) => {
  try {
    const list = (warehouseData.forklifts || []).map(f => ({
      id: f.id,
      x: f.x,
      y: f.y,
      status: f.status,
      targetBin: f.targetBin || null,
      atTarget: !!f.atTarget,
      currentStepIndex: f.currentStepIndex || 0,
      pathLength: Array.isArray(f.path) ? f.path.length : 0
    }));
    res.json({ forklifts: list, ts: Date.now() });
  } catch (e) {
    res.status(500).json({ error: 'debug forklift snapshot failed' });
  }
});

// Detailed forklift path inspection
app.get('/api/debug/forklift/:id', (req, res) => {
  try {
    const id = req.params.id;
    const f = (warehouseData.forklifts || []).find(x => x.id === id);
    if (!f) return res.status(404).json({ error: 'not found' });
    res.json({
      id: f.id,
      status: f.status,
      x: f.x,
      y: f.y,
      targetBin: f.targetBin || null,
      atTarget: !!f.atTarget,
      currentStepIndex: f.currentStepIndex || 0,
      path: Array.isArray(f.path) ? f.path.slice(0, 500) : null
    });
  } catch (e) {
    res.status(500).json({ error: 'debug forklift detail failed' });
  }
});

// Forklift movement logic with aisle constraints
// Build a Manhattan path that respects the constraint of going via corridor (y=0) and aisles
function buildAxisPath(x1, y1, x2, y2, step = PATH_STEP) {
  const points = [];
  let cx = x1;
  let cy = y1;
  const dx = Math.sign(x2 - x1) * step;
  const dy = Math.sign(y2 - y1) * step;
  // Move along Y
  while (cy !== y2) {
    const next = cy + dy;
    if ((dy > 0 && next > y2) || (dy < 0 && next < y2)) {
      cy = y2;
    } else {
      cy = next;
    }
    points.push({ x: cx, y: cy });
  }
  // Move along X
  while (cx !== x2) {
    const next = cx + dx;
    if ((dx > 0 && next > x2) || (dx < 0 && next < x2)) {
      cx = x2;
    } else {
      cx = next;
    }
    points.push({ x: cx, y: cy });
  }
  return points;
}

// Clear pathway X coordinates — centers of gaps between floor-aisle pairs (bins-free corridors)
// FA1(-82..-78)  FA2(-68..-64)  FA3(-54..-50)  FA4(-40..-36)  FA5(-26..-22)
// FA6(-12..-8)   FA7(2..6)      FA8(16..20)    FA9(30..34)    FA10(44..48)
// PROD(50..70)   RACK1(72.8..77.2)  RACK2(82.8..87.2)  RACK3(92.8..97.2)
const PATHWAY_X = [
  -98,  // left wall (Hanel access)
  -91,  // left of FA1
  -73,  // between FA1 & FA2
  -59,  // between FA2 & FA3
  -45,  // between FA3 & FA4
  -31,  // between FA4 & FA5
  -17,  // between FA5 & FA6
  -3,   // between FA6 & FA7
  11,   // between FA7 & FA8
  25,   // between FA8 & FA9
  39,   // between FA9 & FA10
  55,   // right of FA10, left of production
  70,   // between production & RACK1
  80,   // between RACK1 & RACK2
  90,   // between RACK2 & RACK3
];

function findNearestPathway(x) {
  let best = PATHWAY_X[0];
  let bestDist = Math.abs(x - best);
  for (let i = 1; i < PATHWAY_X.length; i++) {
    const d = Math.abs(x - PATHWAY_X[i]);
    if (d < bestDist) { bestDist = d; best = PATHWAY_X[i]; }
  }
  return best;
}

// 5-leg path through clear pathways & central corridor:
//  1) short horizontal from start to nearest pathway X
//  2) vertical along pathway to corridor (y=0)
//  3) horizontal along corridor to target pathway X
//  4) vertical along pathway to target Y
//  5) short horizontal from pathway to exact target X
function computeCorridorPath(startX, startY, targetX, targetY) {
  const path = [];
  const srcPW = findNearestPathway(startX);
  const dstPW = findNearestPathway(targetX);

  // 1) horizontal: start X → nearest pathway X (at start Y)
  if (startX !== srcPW) {
    path.push(...buildAxisPath(startX, startY, srcPW, startY));
  }
  // 2) vertical: start Y → corridor (y=0) along source pathway
  if (startY !== 0) {
    path.push(...buildAxisPath(srcPW, startY, srcPW, 0));
  }
  // 3) horizontal: along corridor from source pathway to dest pathway
  if (srcPW !== dstPW) {
    path.push(...buildAxisPath(srcPW, 0, dstPW, 0));
  }
  // 4) vertical: corridor → target Y along dest pathway
  if (targetY !== 0) {
    path.push(...buildAxisPath(dstPW, 0, dstPW, targetY));
  }
  // 5) horizontal: dest pathway → exact target X (at target Y)
  if (dstPW !== targetX) {
    path.push(...buildAxisPath(dstPW, targetY, targetX, targetY));
  }
  return path;
}

// Build optimised compound trip path: forklift → source → dest
// Avoids double-traversing corridor segments by computing a single
// 8-leg route:  fk→fkPW,  fkPW↓corridor,  corridor→srcPW,  srcPW↑source,
//               (pause at source),
//               source↓srcPW,  srcPW↓corridor, corridor→dstPW,  dstPW↑dest
// then removes any corridor overlap.
function buildTripPath(fkX, fkY, srcX, srcY, destX, destY) {
  const fkPW   = findNearestPathway(fkX);
  const srcPW  = findNearestPathway(srcX);
  const dstPW  = findNearestPathway(destX);

  const path = [];

  // ── Leg A: forklift → source (5-leg corridor path) ──
  // A1) forklift X → forklift pathway
  if (fkX !== fkPW)   path.push(...buildAxisPath(fkX, fkY, fkPW, fkY));
  // A2) forklift pathway: forklift Y → corridor (y=0)
  if (fkY !== 0)       path.push(...buildAxisPath(fkPW, fkY, fkPW, 0));
  // A3) corridor: forklift pathway → source pathway
  if (fkPW !== srcPW)  path.push(...buildAxisPath(fkPW, 0, srcPW, 0));
  // A4) source pathway: corridor → source Y
  if (srcY !== 0)      path.push(...buildAxisPath(srcPW, 0, srcPW, srcY));
  // A5) approach: source pathway → exact source X
  if (srcPW !== srcX)  path.push(...buildAxisPath(srcPW, srcY, srcX, srcY));

  // ── Pause at source (pick-up dwell) ──
  path.push({ x: srcX, y: srcY }, { x: srcX, y: srcY });

  // ── Leg B: source → dest ──
  // B1) depart: source X → source pathway (reverse of A5)
  if (srcX !== srcPW)  path.push(...buildAxisPath(srcX, srcY, srcPW, srcY));
  // B2) source pathway: source Y → corridor (reverse of A4)
  if (srcY !== 0)      path.push(...buildAxisPath(srcPW, srcY, srcPW, 0));
  // B3) corridor: source pathway → dest pathway
  if (srcPW !== dstPW) path.push(...buildAxisPath(srcPW, 0, dstPW, 0));
  // B4) dest pathway: corridor → dest Y
  if (destY !== 0)     path.push(...buildAxisPath(dstPW, 0, dstPW, destY));
  // B5) approach: dest pathway → exact dest X
  if (dstPW !== destX) path.push(...buildAxisPath(dstPW, destY, destX, destY));

  // ── Remove corridor overlap (the core optimisation) ──
  // The overlap occurs when Leg-A corridor (A2+A3) and Leg-B corridor (B2+B3)
  // share sub-segments.  We detect consecutive-point revisits and skip them.
  return deduplicatePath(path);
}

// Remove redundant backtracking from a path.  Any time the forklift revisits
// a coordinate it has already passed through (within 0.5 tolerance), skip from
// the first visit directly to where it proceeds after the revisit — unless the
// revisit is the intentional pause at source (consecutive duplicates are kept).
function deduplicatePath(path) {
  if (!Array.isArray(path) || path.length < 6) return path;
  const snap = p => `${Math.round(p.x)},${Math.round(p.y)}`;

  // Build map: key → list of indices
  const indices = new Map();
  for (let i = 0; i < path.length; i++) {
    const k = snap(path[i]);
    if (!indices.has(k)) indices.set(k, []);
    indices.get(k).push(i);
  }

  // Walk forward.  When we see a point whose LAST occurrence is later, jump to
  // that later occurrence (skipping all redundant in-between travel).
  // Preserve consecutive duplicates (pause points) by only jumping when the gap > 2.
  const result = [];
  let i = 0;
  while (i < path.length) {
    const k = snap(path[i]);
    const occurrences = indices.get(k);
    const last = occurrences[occurrences.length - 1];
    if (last > i + 2) {
      // Jump: keep current point, skip to the last occurrence + 1
      result.push(path[i]);
      i = last; // next iteration adds path[last]
    } else {
      result.push(path[i]);
      i++;
    }
  }
  return result;
}

function ensureMinimumVisiblePath(path) {
  try {
    if (!Array.isArray(path)) return path;
    if (path.length >= MIN_VISIBLE_STEPS) return path;
    if (path.length === 0) return path;
    // Interpolate additional points between existing path points to reach minimum
    const extended = [];
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      extended.push(a);
      const needed = Math.max(0, Math.ceil((MIN_VISIBLE_STEPS - path.length) / (path.length - 1)));
      for (let k = 1; k <= needed; k++) {
        const t = k / (needed + 1);
        extended.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    extended.push(path[path.length - 1]);
    return extended;
  } catch {
    return path;
  }
}

function simulateMovement(forklift, path, tickMs = 120) {
  try {
    // Cancel ongoing movement if exists
    ensureNonEnumerableTimerProperty(forklift);
    if (forklift._movementTimer) {
      clearInterval(forklift._movementTimer);
      try { Object.defineProperty(forklift, '_movementTimer', { value: null, writable: true, configurable: true, enumerable: false }); } catch { forklift._movementTimer = null }
    }
    forklift.atTarget = false;
    let adjPath = Array.isArray(path) ? [...path] : [];
    if (adjPath.length === 0) {
      logEvent('move', 'simulateMovement received empty path', { forkliftId: forklift.id });
      return;
    }
    if (adjPath.length === 1) {
      // duplicate point with slight offset so interpolation has distance
      const p = adjPath[0];
      adjPath.push({ x: p.x + 0.01, y: p.y + 0.01 });
      logEvent('move', 'Single-point path adjusted', { forkliftId: forklift.id });
    }
    const allSame = adjPath.every(pt => pt.x === adjPath[0].x && pt.y === adjPath[0].y);
    if (allSame) {
      const p = adjPath[adjPath.length - 1];
      adjPath[adjPath.length - 1] = { x: p.x + 0.02, y: p.y + 0.02 };
      logEvent('move', 'All points identical; last adjusted', { forkliftId: forklift.id, steps: adjPath.length });
    }
    // Timestamped steps for client-side interpolation
    const baseTs = Date.now();
    forklift.path = adjPath.map((p, i) => ({ ...p, timestamp: baseTs + i * tickMs }));
    forklift.currentStepIndex = 0;
    forklift.status = 'moving';
    logEvent('move', 'Movement started', { forkliftId: forklift.id, steps: forklift.path.length, tickMs });
    // Immediate full emit so frontend receives complete path for client-driven interpolation
    io.emit('state', { bins: warehouseData.bins, forklifts: warehouseData.forklifts });

    const timer = setInterval(() => {
      try {
        if (forklift.currentStepIndex < forklift.path.length) {
          const step = forklift.path[forklift.currentStepIndex];
          forklift.x = step.x;
          forklift.y = step.y;
          forklift.currentStepIndex++;
          if (forklift.currentStepIndex % 10 === 0 || forklift.currentStepIndex === forklift.path.length) {
            logEvent('move', 'Step progress', { forkliftId: forklift.id, step: forklift.currentStepIndex, total: forklift.path.length, x: forklift.x, y: forklift.y });
          }
        } else {
          forklift.status = 'idle';
          forklift.path = null;
          forklift.currentStepIndex = 0;
          clearInterval(timer);
          forklift._movementTimer = null;
            if (forklift.targetBin) forklift.atTarget = true; else forklift.atTarget = false;
          logEvent('move', 'Movement complete', { forkliftId: forklift.id, targetBin: forklift.targetBin });
          // Full state on completion so bins/status sync
          io.emit('state', { bins: warehouseData.bins, forklifts: warehouseData.forklifts });
          return;
        }
        // Lightweight emit: only forklifts during movement (avoids sending 900+ bins every tick)
        io.emit('forklifts', warehouseData.forklifts);
      } catch (e) {
        console.error('Movement simulation error:', e);
        clearInterval(timer);
        forklift.status = 'idle';
        forklift._movementTimer = null;
        logEvent('error', 'Movement simulation error', { error: String(e) });
      }
    }, tickMs);
    try { Object.defineProperty(forklift, '_movementTimer', { value: timer, writable: true, configurable: true, enumerable: false }); } catch { forklift._movementTimer = timer }
  } catch (e) {
    logEvent('error', 'simulateMovement outer error', { error: String(e), forkliftId: forklift?.id });
  }
}

// Compute a direct Manhattan path (no forced corridor): move along Y, then along X
function computeShortestPath(startX, startY, targetX, targetY, step = PATH_STEP) {
  try {
    const leg1 = buildAxisPath(startX, startY, startX, targetY, step);
    const leg2 = buildAxisPath(startX, targetY, targetX, targetY, step);
    return [...leg1, ...leg2];
  } catch {
    return buildAxisPath(startX, startY, targetX, targetY, step);
  }
}

function moveForkliftToBin(forkliftId, binId) {
  const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
  const bin = warehouseData.bins?.find(b => b.id === binId);
  if (!forklift || !bin) {
    console.log('Forklift or bin not found:', { forkliftId, binId });
    return false;
  }
  forklift.atTarget = false;
  if (Array.isArray(forklift.allowedAisles) && forklift.allowedAisles.length > 0 && !forklift.allowedAisles.includes(bin.aisle)) {
    console.log(`Forklift ${forkliftId} cannot access aisle ${bin.aisle}. Allowed aisles: ${forklift.allowedAisles}`);
    return false;
  }
  const path = computeCorridorPath(forklift.x, forklift.y, bin.x, bin.y);
  forklift.targetBin = binId;
  simulateMovement(forklift, path);
  console.log(`Moving forklift ${forkliftId} → ${binId} via corridor path (${path.length} steps)`);
  return true;
}

// Cancel an active trip/movement for a forklift
function cancelForkliftTrip(forkliftId) {
  try {
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    if (!forklift) return { ok: false, error: 'Forklift not found' };
    ensureNonEnumerableTimerProperty(forklift);
    if (forklift._movementTimer) {
      clearInterval(forklift._movementTimer);
      try { Object.defineProperty(forklift, '_movementTimer', { value: null, writable: true, configurable: true, enumerable: false }); } catch { forklift._movementTimer = null }
    }
    forklift.status = 'idle';
    forklift.path = null;
    forklift.currentStepIndex = 0;
    forklift.targetBin = null;
    forklift.atTarget = false;
    logEvent('trip', 'Trip canceled', { forkliftId });
    io.emit('state', { bins: warehouseData.bins, forklifts: warehouseData.forklifts });
    return { ok: true };
  } catch (e) {
    logEvent('error', 'Cancel trip failed', { error: String(e), forkliftId });
    return { ok: false, error: 'Internal error' };
  }
}

// Cancel all active trips/movements
function cancelAllTrips() {
  let affected = 0;
  try {
    if (warehouseData && Array.isArray(warehouseData.forklifts)) {
      warehouseData.forklifts.forEach(f => {
        ensureNonEnumerableTimerProperty(f);
        if (f && f._movementTimer) {
          clearInterval(f._movementTimer);
          try { Object.defineProperty(f, '_movementTimer', { value: null, writable: true, configurable: true, enumerable: false }); } catch { f._movementTimer = null }
        }
        if (f && (f.status === 'moving' || f.status === 'paused')) affected++;
        if (f) {
          f.status = 'idle';
          f.path = null;
          f.currentStepIndex = 0;
          f.targetBin = null;
          f.atTarget = false;
        }
      });
      io.emit('state', { bins: warehouseData.bins, forklifts: warehouseData.forklifts });
      logEvent('trip', 'All trips canceled', { affected });
    }
  } catch (e) {
    logEvent('error', 'cancelAllTrips error', { error: String(e) });
  }
  return { ok: true, affected };
}

// Pause a forklift movement
function pauseForkliftTrip(forkliftId) {
  const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
  if (!forklift) return { ok: false, error: 'Forklift not found' };
  if (!forklift.path || forklift.status !== 'moving') {
    return { ok: false, error: 'No active trip to pause' };
  }
  ensureNonEnumerableTimerProperty(forklift);
  if (forklift._movementTimer) {
    clearInterval(forklift._movementTimer);
    try { Object.defineProperty(forklift, '_movementTimer', { value: null, writable: true, configurable: true, enumerable: false }); } catch { forklift._movementTimer = null }
  }
  forklift.status = 'paused';
  forklift.atTarget = false;
  logEvent('trip', 'Trip paused', { forkliftId, step: forklift.currentStepIndex });
  io.emit('state', { bins: warehouseData.bins, forklifts: warehouseData.forklifts });
  return { ok: true };
}

// Resume a paused forklift movement
function resumeForkliftTrip(forkliftId) {
  const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
  if (!forklift) return { ok: false, error: 'Forklift not found' };
  if (forklift.status !== 'paused' || !forklift.path) {
    return { ok: false, error: 'No paused trip to resume' };
  }
  ensureNonEnumerableTimerProperty(forklift);
  const idx = Math.max(0, Number(forklift.currentStepIndex) || 0);
  const remaining = forklift.path.slice(idx).map(p => ({ x: p.x, y: p.y }));
  if (!remaining.length) {
    forklift.status = 'idle';
    forklift.path = null;
    forklift.currentStepIndex = 0;
    forklift.atTarget = false;
    io.emit('state', { bins: warehouseData.bins, forklifts: warehouseData.forklifts });
    return { ok: false, error: 'No remaining steps' };
  }
  forklift.atTarget = false;
  simulateMovement(forklift, remaining);
  logEvent('trip', 'Trip resumed', { forkliftId, remaining: remaining.length });
  return { ok: true };
}

// Socket.IO connection handling (enhanced diagnostics)
io.on('connection', (socket) => {
  const clientInfo = {
    id: socket.id,
    ip: socket.handshake.address,
    userAgent: socket.handshake.headers['user-agent']
  };
  console.log('[SOCKET] Connected:', clientInfo.id, 'from', clientInfo.ip, 'total:', io.sockets.sockets.size);
  logEvent('socket', 'Client connected', { ...clientInfo, total: io.sockets.sockets.size });

  // Send initial state and context to the connecting client
  try { socket.emit('serverInfo', { pid: process.pid, port: PORT, ts: Date.now(), node: process.version }); } catch {}
  try {
    socket.emit('state', {
      bins: warehouseData.bins || [],
      forklifts: warehouseData.forklifts || [],
      server: { pid: process.pid, port: PORT, ts: Date.now() }
    });
  } catch {}
  try { socket.emit('uiSettings', { ...uiSettings, ts: Date.now() }); } catch {}
  try { socket.emit('uiSelection', { ...uiSelection, ts: Date.now() }); } catch {}

  // Heartbeat monitoring
  socket.on('ping', () => {
    socket.emit('pong', { ts: Date.now(), serverPid: process.pid });
  });
  
  socket.on('assignTask', (data) => {
    const { forkliftId, targetBinId } = data;
    console.log('Received task assignment:', { forkliftId, targetBinId });
    
    if (moveForkliftToBin(forkliftId, targetBinId)) {
      socket.emit('taskAssigned', { forkliftId, targetBinId, status: 'success' });
    } else {
      socket.emit('taskAssigned', { forkliftId, targetBinId, status: 'failed', error: 'Invalid assignment' });
    }
  });

  // New: Assign a trip from source bin to destination bin
  socket.on('assignTrip', (data) => {
    const { forkliftId, sourceBinId, destBinId } = data || {};
    console.log('Received trip assignment:', { forkliftId, sourceBinId, destBinId });
    ensureDoorBins(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const source = warehouseData.bins?.find(b => b.id === sourceBinId);
    const dest = warehouseData.bins?.find(b => b.id === destBinId);
    if (!forklift || !source || !dest) {
      socket.emit('tripAssigned', { status: 'failed', error: 'Invalid forklift or bin(s)' });
      return;
    }
    // Validate access to both aisles (ignore door bins)
    if (Array.isArray(forklift.allowedAisles) && forklift.allowedAisles.length > 0) {
      const blocked = [source, dest].filter(b => b.status !== 'door' && !forklift.allowedAisles.includes(b.aisle));
      if (blocked.length) {
        socket.emit('tripAssigned', { status: 'failed', error: `Forklift cannot access one of the aisles: ${blocked.map(b=>b.aisle).join(', ')}` });
        return;
      }
    }
    // Build optimised trip path: forklift → source → dest (no corridor overlap)
  const fullPath = buildTripPath(forklift.x, forklift.y, source.x, source.y, dest.x, dest.y);
    forklift.targetBin = destBinId;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, sourceBinId, destBinId, steps: fullPath.length, mode: 'assignTrip' });
  logEvent('trip', 'Assigned trip (socket)', { forkliftId, sourceBinId, destBinId, steps: fullPath.length, source:{x:source.x,y:source.y}, dest:{x:dest.x,y:dest.y} });
    socket.emit('tripAssigned', { status: 'success', forkliftId, sourceBinId, destBinId });
  });

  // Cancel a trip/movement for a specific forklift
  socket.on('cancelTrip', (data) => {
    const { forkliftId } = data || {};
    if (!forkliftId) {
      socket.emit('tripCanceled', { status: 'failed', error: 'forkliftId required' });
      return;
    }
    const result = cancelForkliftTrip(forkliftId);
    if (result.ok) {
      socket.emit('tripCanceled', { status: 'success', forkliftId });
    } else {
      socket.emit('tripCanceled', { status: 'failed', error: result.error || 'Cancel failed' });
    }
  });
  
  socket.on('disconnect', (reason) => {
    console.log('[SOCKET] disconnected', socket.id, 'reason:', reason, 'remaining:', io.sockets.sockets.size);
    logEvent('socket', 'Client disconnected', { socketId: socket.id, reason, remaining: io.sockets.sockets.size });
  });
  socket.on('error', (err) => {
    console.warn('[SOCKET] client error', socket.id, err?.message || err);
    logEvent('socket', 'Client error', { socketId: socket.id, error: String(err?.message || err) });
  });
  if (socket.conn && socket.conn.on) {
    socket.conn.on('error', (err) => {
      console.warn('[SOCKET] transport error', socket.id, err?.message || err);
      logEvent('socket', 'Transport error', { socketId: socket.id, error: String(err?.message || err) });
    });
  }
});

// Serve frontend for any non-API routes (avoid intercepting /api, /socket.io, /ui5, /ui5app, /resources)
app.get(/^(?!\/api|\/socket\.io|\/ui5|\/resources).*/, (req, res) => {
  const idx = path.join(frontendDistPath, 'index.html');
  if (fs.existsSync(idx)) {
    try { res.setHeader('Cache-Control', 'no-store'); } catch {}
    res.sendFile(idx);
  } else {
    res.status(404).json({ error: 'Frontend not built. Run npm run build in frontend directory.' });
  }
});

// Initialize data and start server
loadWarehouseData();
loadConveyorModel();

server.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT} (pid=${process.pid})`);
  logEvent('server', 'Server started', { port: PORT, pid: process.pid });
});

// Periodic heartbeat: emit serverInfo so clients remain warm and can show live PID/uptime
const _heartbeatMs = 15000;
let _hbTimer = setInterval(() => {
  try {
    io.emit('serverInfo', { pid: process.pid, port: PORT, ts: Date.now(), uptimeSeconds: Math.round(process.uptime()), node: process.version });
  } catch {}
}, _heartbeatMs);
try {
  const cleanup = () => { try { clearInterval(_hbTimer); } catch {} };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
} catch {}

// Flow: Source Bin -> Outbound Door (convenience wrapper by IDs)
app.post('/api/flow/sourceToDoor', (req, res) => {
  try {
    const { forkliftId, sourceBinId, doorId } = req.body || {};
    if (!forkliftId || !sourceBinId || !doorId) return res.status(400).json({ error: 'forkliftId, sourceBinId, doorId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const source = warehouseData.bins?.find(b => b.id === sourceBinId);
    const door = warehouseData.bins?.find(b => b.id === doorId && b.status === 'door');
    if (!forklift || !source || !door) return res.status(400).json({ error: 'Invalid forklift, source, or door' });
    if (Array.isArray(forklift.allowedAisles) && forklift.allowedAisles.length > 0) {
      const blocked = [source].filter(b => !['door', 'receiving', 'production'].includes(b.status) && !forklift.allowedAisles.includes(b.aisle));
      if (blocked.length) return res.status(400).json({ error: `Forklift cannot access aisle ${blocked.map(b=>b.aisle).join(', ')}` });
    }
    const fullPath = buildTripPath(forklift.x, forklift.y, source.x, source.y, door.x, door.y);
    forklift.targetBin = door.id;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, sourceBinId, doorId, steps: fullPath.length, mode: 'sourceToDoor' });
    logEvent('flow', 'sourceToDoor', { forkliftId, sourceBinId, doorId, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, sourceBinId, doorId, steps: fullPath.length });
  } catch (e) {
    console.error('sourceToDoor error:', e);
    logEvent('error', 'sourceToDoor failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Alias: Receiving door -> Rack bin (maps to receiveToBin)
app.post('/api/flow/receiveToRack', (req, res) => {
  try {
    const { forkliftId, receivingId, recvId, destRackBinId, destBinId } = req.body || {};
    const targetId = destRackBinId || destBinId;
    if (!forkliftId || !(receivingId || recvId) || !targetId) return res.status(400).json({ error: 'forkliftId, receivingId, destRackBinId required' });
    // Reuse same logic as receiveToStorage
    ensureZones(warehouseData);
    const rxId = receivingId || recvId;
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const recv = warehouseData.bins?.find(b => b.id === rxId && b.status === 'receiving');
    const dest = warehouseData.bins?.find(b => b.id === targetId);
    if (!forklift || !recv || !dest) return res.status(400).json({ error: 'Invalid forklift, receiving door, or destination bin' });
    const fullPath = buildTripPath(forklift.x, forklift.y, recv.x, recv.y, dest.x, dest.y);
    forklift.targetBin = targetId;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, receivingId: rxId, destRackBinId: targetId, steps: fullPath.length, mode: 'receiveToRack' });
    logEvent('flow', 'receiveToRack', { forkliftId, receivingId: rxId, destRackBinId: targetId, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, receivingId: rxId, destRackBinId: targetId, steps: fullPath.length });
  } catch (e) {
    console.error('receiveToRack error:', e);
    logEvent('error', 'receiveToRack failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Alias: Rack bin -> Outbound door (maps to binToOutbound)
app.post('/api/flow/rackToOutbound', (req, res) => {
  try {
    const { forkliftId, sourceRackBinId, doorId, sourceBinId } = req.body || {};
    const srcId = sourceRackBinId || sourceBinId;
    if (!forkliftId || !srcId || !doorId) return res.status(400).json({ error: 'forkliftId, sourceRackBinId, doorId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const source = warehouseData.bins?.find(b => b.id === srcId);
    const door = warehouseData.bins?.find(b => b.id === doorId && b.status === 'door');
    if (!forklift || !source || !door) return res.status(400).json({ error: 'Invalid forklift, source bin, or door' });
    const fullPath = buildTripPath(forklift.x, forklift.y, source.x, source.y, door.x, door.y);
    forklift.targetBin = door.id;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, sourceRackBinId: srcId, doorId, steps: fullPath.length, mode: 'rackToOutbound' });
    logEvent('flow', 'rackToOutbound', { forkliftId, sourceRackBinId: srcId, doorId, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, sourceRackBinId: srcId, doorId, steps: fullPath.length });
  } catch (e) {
    console.error('rackToOutbound error:', e);
    logEvent('error', 'rackToOutbound failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Flow: Receiving -> Production
app.post('/api/flow/receiveToProduction', (req, res) => {
  try {
    const { forkliftId, receivingId, recvId, destProductionId } = req.body || {};
    const rxId = receivingId || recvId;
    const prodId = destProductionId || 'production-1';
    if (!forkliftId || !rxId) return res.status(400).json({ error: 'forkliftId, receivingId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const recv = warehouseData.bins?.find(b => b.id === rxId && b.status === 'receiving');
    const prod = warehouseData.bins?.find(b => b.id === prodId && b.status === 'production');
    if (!forklift || !recv || !prod) return res.status(400).json({ error: 'Invalid forklift, receiving door, or production area' });
    const fullPath = buildTripPath(forklift.x, forklift.y, recv.x, recv.y, prod.x, prod.y);
    forklift.targetBin = prod.id;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, receivingId: rxId, destProductionId: prod.id, steps: fullPath.length, mode: 'receiveToProduction' });
    logEvent('flow', 'receiveToProduction', { forkliftId, receivingId: rxId, destProductionId: prod.id, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, receivingId: rxId, destProductionId: prod.id, steps: fullPath.length });
  } catch (e) {
    console.error('receiveToProduction error:', e);
    logEvent('error', 'receiveToProduction failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Flow: Production -> Outbound Door
app.post('/api/flow/productionToOutbound', (req, res) => {
  try {
    const { forkliftId, productionId, doorId } = req.body || {};
    const prodId = productionId || 'production-1';
    if (!forkliftId || !doorId) return res.status(400).json({ error: 'forkliftId, doorId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const prod = warehouseData.bins?.find(b => b.id === prodId && b.status === 'production');
    const door = warehouseData.bins?.find(b => b.id === doorId && b.status === 'door');
    if (!forklift || !prod || !door) return res.status(400).json({ error: 'Invalid forklift, production, or door' });
    const fullPath = buildTripPath(forklift.x, forklift.y, prod.x, prod.y, door.x, door.y);
    forklift.targetBin = door.id;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, productionId: prod.id, doorId, steps: fullPath.length, mode: 'productionToOutbound' });
    logEvent('flow', 'productionToOutbound', { forkliftId, productionId: prod.id, doorId, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, productionId: prod.id, doorId, steps: fullPath.length });
  } catch (e) {
    console.error('productionToOutbound error:', e);
    logEvent('error', 'productionToOutbound failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Flow: Bin/Rack -> Production
app.post('/api/flow/sourceToProduction', (req, res) => {
  try {
    const { forkliftId, sourceBinId, productionId } = req.body || {};
    const prodId = productionId || 'production-1';
    if (!forkliftId || !sourceBinId) return res.status(400).json({ error: 'forkliftId, sourceBinId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const source = warehouseData.bins?.find(b => b.id === sourceBinId);
    const prod = warehouseData.bins?.find(b => b.id === prodId && b.status === 'production');
    if (!forklift || !source || !prod) return res.status(400).json({ error: 'Invalid forklift, source bin, or production area' });
    const fullPath = buildTripPath(forklift.x, forklift.y, source.x, source.y, prod.x, prod.y);
    forklift.targetBin = prod.id;
  simulateMovement(forklift, fullPath);
  emitTripAssigned({ forkliftId, sourceBinId, productionId: prod.id, steps: fullPath.length, mode: 'sourceToProduction' });
    logEvent('flow', 'sourceToProduction', { forkliftId, sourceBinId, productionId: prod.id, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, sourceBinId, productionId: prod.id, steps: fullPath.length });
  } catch (e) {
    console.error('sourceToProduction error:', e);
    logEvent('error', 'sourceToProduction failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Flow: Production -> Storage/Rack (generic)
app.post('/api/flow/productionToBin', (req, res) => {
  try {
    const { forkliftId, productionId, destBinId } = req.body || {};
    const prodId = productionId || 'production-1';
    if (!forkliftId || !destBinId) return res.status(400).json({ error: 'forkliftId, destBinId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const prod = warehouseData.bins?.find(b => b.id === prodId && b.status === 'production');
    const dest = warehouseData.bins?.find(b => b.id === destBinId);
    if (!forklift || !prod || !dest) return res.status(400).json({ error: 'Invalid forklift, production, or destination' });
    const fullPath = buildTripPath(forklift.x, forklift.y, prod.x, prod.y, dest.x, dest.y);
    forklift.targetBin = dest.id;
    simulateMovement(forklift, fullPath);
    logEvent('flow', 'productionToBin', { forkliftId, productionId: prod.id, destBinId: dest.id, steps: fullPath.length });
    return res.json({ status: 'success', forkliftId, productionId: prod.id, destBinId: dest.id, steps: fullPath.length });
  } catch (e) {
    console.error('productionToBin error:', e);
    logEvent('error', 'productionToBin failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Flow: Receiving -> Staging (choose a staging bin)
app.post('/api/flow/receiveToStaging', (req, res) => {
  try {
    const { forkliftId, receivingId, recvId, destStagingBinId } = req.body || {};
    const rxId = receivingId || recvId;
    if (!forkliftId || !rxId || !destStagingBinId) return res.status(400).json({ error: 'forkliftId, receivingId, destStagingBinId required' });
    ensureZones(warehouseData);
    const forklift = warehouseData.forklifts?.find(f => f.id === forkliftId);
    const recv = warehouseData.bins?.find(b => b.id === rxId && b.status === 'receiving');
    const dest = warehouseData.bins?.find(b => b.id === destStagingBinId && b.status === 'staging');
    if (!forklift || !recv || !dest) return res.status(400).json({ error: 'Invalid forklift, receiving door, or staging bin' });
    const fullPath = buildTripPath(forklift.x, forklift.y, recv.x, recv.y, dest.x, dest.y);
    forklift.targetBin = dest.id;
    simulateMovement(forklift, fullPath);
    logEvent('flow', 'receiveToStaging', { forkliftId, receivingId: rxId, destStagingBinId, steps: fullPath.length });
    res.json({ status: 'success', forkliftId, receivingId: rxId, destStagingBinId, steps: fullPath.length });
  } catch (e) {
    console.error('receiveToStaging error:', e);
    logEvent('error', 'receiveToStaging failed', { error: String(e) });
    res.status(500).json({ error: 'Internal error' });
  }
});

// Minimal conveyor item queue for inserts
let conveyorItems = [];
app.post('/api/conveyors/insert', (req, res) => {
  try {
    const { itemId, nodeId, lengthMm = 600, metadata = {} } = req.body || {};
    if (!itemId || !nodeId) return res.status(400).json({ error: 'itemId and nodeId required' });
    if (!conveyorModel || !Array.isArray(conveyorModel.nodes)) loadConveyorModel();
    const node = (conveyorModel.nodes || []).find(n => n.id === nodeId);
    if (!node) return res.status(400).json({ error: `nodeId ${nodeId} not found` });
    const rec = { itemId, nodeId, lengthMm, metadata, ts: Date.now() };
    conveyorItems.push(rec);
    if (conveyorItems.length > 2000) conveyorItems.splice(0, conveyorItems.length - 2000);
    logEvent('conveyor', 'insert', rec);
    res.json({ status: 'success', queued: 1, at: rec.ts });
  } catch (e) {
    res.status(500).json({ error: 'insert failed' });
  }
});

// Convenience: send staging bin content to nearest conveyor infeed
app.post('/api/staging/sendToConveyor', (req, res) => {
  try {
    const { stagingBinId, itemId } = req.body || {};
    if (!stagingBinId) return res.status(400).json({ error: 'stagingBinId required' });
    ensureZones(warehouseData);
    const stg = warehouseData.bins?.find(b => b.id === stagingBinId && b.status === 'staging');
    if (!stg) return res.status(400).json({ error: 'staging bin not found' });
    if (!conveyorModel || !Array.isArray(conveyorModel.nodes)) loadConveyorModel();
    const infeeds = (conveyorModel.nodes || []).filter(n => String(n.type||'').toLowerCase() === 'infeed');
    if (!infeeds.length) return res.status(400).json({ error: 'no infeed nodes available' });
    // Choose nearest by X distance (same Y-ish near back wall)
    const nearest = infeeds.reduce((best, n) => {
      const dx = Math.abs((Number(n.x)||0) - (Number(stg.x)||0));
      if (!best || dx < best.dx) return { n, dx };
      return best;
    }, null)?.n;
    const chosen = nearest?.id || infeeds[0].id;
    const iid = itemId || `STG-${stagingBinId}-${Date.now()}`;
    const rec = { itemId: iid, nodeId: chosen, fromStaging: stagingBinId };
    conveyorItems.push({ ...rec, ts: Date.now() });
    if (conveyorItems.length > 2000) conveyorItems.splice(0, conveyorItems.length - 2000);
    logEvent('conveyor', 'stagingToConveyor', rec);
    res.json({ status: 'success', nodeId: chosen, itemId: iid });
  } catch (e) {
    res.status(500).json({ error: 'staging send failed' });
  }
});

// Minimal process info for quick frontend checks
app.get('/api/debug/pid', (req, res) => {
  try {
    res.json({ pid: process.pid, port: PORT, uptimeSeconds: Math.round(process.uptime()), node: process.version });
  } catch (e) {
    res.status(500).json({ error: 'pid endpoint failed' });
  }
});