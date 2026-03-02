# Conveyor-Twin API (Proposed)

This API models a simple conveyor network for simulation and monitoring within the warehouse digital twin. It follows the REST-first pattern (commands over HTTP), with socket telemetry for state.

## Concepts
- Node: A point in space (x,y,z) where segments connect. May have type: infeed, diverter, buffer-entry, buffer-exit.
- Segment: Directed path from one node to another with properties (speed, zones, type: ZPA, belt, merge, diverter).
- Zone: A contiguous portion of a segment that can hold at most one tote/carton (zero-pressure accumulation).
- Lane: A named sequence of segments (e.g., P-IB-1) used as an accumulation buffer.
- Item: A tote/carton entity with id, length, and optional metadata (orderId, barcode).

## Geometry Model
- Coordinates align with twin floor plan (meters). z=0 on floor; conveyors at z≈0.5.

```json
{
  "nodes": [
    { "id": "R1-IN", "x": -40, "y": -20, "z": 0.5, "type": "infeed" },
    { "id": "R2-IN", "x": -20, "y": -20, "z": 0.5, "type": "infeed" },
    { "id": "MT-A",   "x": 0,   "y": 0,    "z": 0.5 },
    { "id": "DIV-1",  "x": 70,  "y": 0,    "z": 0.5, "type": "diverter" },
    { "id": "P-IB1",  "x": 78,  "y": 6,    "z": 0.5, "type": "buffer-entry" }
  ],
  "segments": [
    { "id": "S-R1-A", "from": "R1-IN", "to": "MT-A",  "type": "belt", "speed": 0.6, "zones": 3 },
    { "id": "S-R2-A", "from": "R2-IN", "to": "MT-A",  "type": "zpa",  "speed": 0.6, "zones": 6 },
    { "id": "S-MT-1", "from": "MT-A",  "to": "DIV-1", "type": "zpa",  "speed": 0.6, "zones": 20 },
    { "id": "S-P1-1", "from": "DIV-1", "to": "P-IB1", "type": "zpa",  "speed": 0.6, "zones": 3 }
  ],
  "lanes": [
    { "id": "P-IB-1", "segments": ["S-P1-1"], "capacityZones": 3 }
  ]
}
```

## REST Endpoints
- GET /api/conveyors
  - Returns current conveyor network geometry and lane definitions.
- POST /api/conveyors/reload
  - Reloads geometry from disk (e.g., conveyor-config.json). Returns summary.
- POST /api/conveyors/insert
  - Body: { itemId, nodeId, lengthMm?, metadata? }
  - Inserts a virtual item at an infeed node when the first downstream zone is clear.
- POST /api/conveyors/divert
  - Body: { diverterId, targetLaneId }
  - Sets diverter route (sticky) for subsequent items until changed. Skips if lane full.
- POST /api/conveyors/clearLane
  - Body: { laneId, count? }
  - Removes items from the end of a lane (e.g., handed over to Production). Default count=1.
- GET /api/conveyors/state
  - Returns zones with occupancy, item ids, and simple alarms per segment.
- GET /api/conveyors/metrics
  - Returns throughput counters (items/hr), jams, average dwell, lane utilizations.

## Socket Telemetry (events)
- conveyors/stateChanged: { zones: [...delta...] }
- conveyors/alarm: { segmentId, code, message, severity }
- conveyors/metrics: { timestamp, throughput, lanes: [...] }

## Alarms & Faults
- JAM_TIMEOUT: Zone occupied > N seconds.
- LANE_FULL: Attempted route to full lane.
- DIVERTER_FAULT: Diverter not in commanded position.

## Simulation Notes
- Timestep: 100ms (aligns with forklift simulation).
- Item movement is piecewise-constant speed per segment; handoff across zones when downstream is free.
- ZPA: One item per zone; release on downstream clear, otherwise hold.

## Integration Points
- Production pull: On clearLane, optionally POST /api/flow/productionToBin to request a forklift if buffers overflow.
- Receiving push: After scanning at Receiving, POST /api/conveyors/insert and set divert policy via /divert.

## Persistence
- Geometry stored at data/conveyor-config.json; auto-created from docs example if missing.

## Next Steps
- Approve geometry and API surface; then implement server routes and a simple top-down overlay in the frontend scene.
