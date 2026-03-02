# Conveyor System Design: Receiving → Production

## Objectives
- Move product from Receiving doors/lanes to Production area reliably with minimal forklift touches.
- Target effective throughput: 300 totes/hour (expandable to 600 totes/hour with parallelization).
- Integrate with existing digital twin (REST-first, sockets for telemetry) for simulation/monitoring.

## Product & Handling Assumptions
- Load: plastic totes or cartons, 600 x 400 mm footprint, up to 25 kg.
- Bottom surface suitable for belt/roller conveyance; no excessive overhang.
- Orientation not critical; barcode/ID readable on sides.

## Layout Concept
- Two input merge lines at Receiving (R-M1, R-M2) feeding a main trunk running along corridor (y ≈ 0) toward Production.
- Divert to Production induction buffer (P-IB) with 4 lanes (accumulation) adjacent to production area’s left side.
- Optional recirculation loop to avoid blocking if Production buffer is full.

```
Back Wall (Receiving)                              Corridor (y≈0)                        Production

recv-1  recv-2  recv-3  recv-4
  |       |       |       |     --> R-M1 ----\
  |       |       |       |     --> R-M2 -----+---- Main Trunk -----> Diverter -----> P-IB[1..4]
                                              /                                      (adjacent to PROD)
 Optional: return spur for exceptions <-------
```

## Equipment Bill of Materials (BOM)
- Infeed belt conveyors at each receiving door (4x), L=3 m, W=600 mm, VFD.
- Zero-pressure accumulation (ZPA) roller conveyors for merge lines (2x), L=12 m each, 6 zones per line.
- Main trunk ZPA roller conveyor, L=40 m, 20 zones.
- High-speed 30° right-angle belt diverter (1x) at production drop.
- Production Induction Buffer (4 lanes), each ZPA 6 m, 3 zones; end stops with light stacks.
- Transfers (pop-up or skewed rollers) as needed for merges.
- Controls: PLC (CompactLogix/Siemens S7-1200), distributed I/O, safety relays, VFDs, photo-eyes.
- Safety: E-stops every 10 m, pull-cord along main trunk, guarding and interlocks.

## Controls & Logic
- Mode: Zero-pressure accumulation; slug release toward diverter based on downstream clear.
- Merge: Dynamic release with gap creation; upstream metering when main trunk near full.
- Diverter: Route to Production buffer lanes in round-robin; lane full → skip.
- Buffer Full: Stop at upstream ZPA zones and display “Production full” alarm; optionally recirculate.
- Faults: Jam detection via zone occupancy timer; automatic retry then stop and alarm.

## Throughput Sizing
- Tote length effective (with gaps): 700 mm; conveyor speed 36 m/min → 0.6 m/s.
- Max theoretical on single trunk: 0.6 / 0.7 ≈ 0.86 tote/s ≈ 310 totes/hr.
- With 2 merges and controlled gapping, effective ≈ 300 totes/hr.
- Expand to 600 totes/hr by paralleling a second main trunk or increasing speed with care.

## Interfaces to Digital Twin
- Static geometry in twin as polylines: nodes and segments with elevation 0.5 m above floor.
- REST endpoints to simulate insert (Receiving) and observe occupancy per zone.
- Socket telemetry for zone state changes and alarms.

## Maintenance & Safety
- Quarterly belt tracking and roller inspection.
- Spare parts kit: photo-eyes, VFD, diverter belts, rollers, PLC I/O cards.
- Lockout/tagout procedures at MCC; regular safety audits.

## Phasing
- Phase 1: Single trunk with 2 receiving merges (recv-1/2) to Production buffer (2 lanes).
- Phase 2: Add recv-3/4 merges and expand buffer to 4 lanes.
- Phase 3: Add recirculation loop for surge handling.

## Notes
- Geometry is aligned with warehouse coordinates (X across floor, Y corridor, Z vertical). Place P-IB on the left side of `production-1` to keep bins clear.
