# Digital Twin Warehouse

A full-stack React + Three.js digital twin warehouse visualization with real-time forklift tracking and bin management.

## Features

- **3D Warehouse Visualization**: Interactive Three.js scene with bins, forklifts, golf carts, robotic arms, storage frames, push carts, Hanel tower, and full warehouse infrastructure
- **Real-time Updates**: Socket.io connection for live forklift movement and status updates
- **Bin Management**: Click to select bins, view detailed information, and track inventory
- **Forklift Control**: Assign tasks to forklifts with aisle-based movement constraints
- **Golf Carts**: Two animated golf carts patrol the central corridor with live status labels (Patrolling / Stopped); click a cart to fly the camera to it
- **Smooth Navigation**: OrbitControls with damping, zoom-to-cursor, and configurable pan/rotate/zoom speeds
- **Keyboard Navigation**: WASD / Arrow keys for smooth directional panning; Q / E for vertical movement
- **Video Tour Recording**: One-click "Record Tour" button flies the camera through 12 scene highlights and auto-downloads a `.webm` video
- **Camera Zoom Targets**: 10 preset zoom buttons to jump to specific warehouse areas (Racks, Outbound, Receiving, Production, etc.)
- **Post-Processing**: SMAA anti-aliasing, SSAO ambient occlusion, and Bloom glow
- **SAP UI5 Control Panel**: Full-featured UI5 app at `/ui5/` with forklift selection, flow assignment, conveyor controls, debug tools, and zoom-to-area — synced in real-time with the 3D scene via Socket.io
- **SAP-style Interface**: Professional warehouse management system interface
- **Hot-reload Data**: Mock data automatically reloads when `warehouse.json` is modified

## Tech Stack

### Backend
- **Node.js + Express**: RESTful API server
- **Socket.io**: Real-time bi-directional communication
- **Chokidar**: File system watching for hot-reload functionality

### Frontend
- **React**: Component-based UI framework
- **Three.js**: 3D graphics and scene rendering
- **Vite**: Fast development build tool
- **Socket.io-client**: Real-time client communication

### Data
- **JSON**: Mock warehouse data (bins, forklifts, layout)

## Project Structure

```
digital-twin-warehouse/
├── server/
│   ├── package.json          # Backend dependencies
│   └── index.js              # Express server with Socket.io
├── frontend/
│   ├── package.json          # Frontend dependencies
│   ├── vite.config.js        # Vite configuration
│   ├── index.html            # HTML template
│   └── src/
│       ├── main.jsx          # React entry point
│       ├── App.jsx           # Main application component
│       └── components/
│           └── WarehouseScene.jsx  # Three.js 3D scene component
├── ui5app/
│   ├── package.json          # UI5 app dependencies
│   └── webapp/
│       ├── manifest.json     # UI5 app manifest
│       ├── index.html        # Direct view entry point
│       ├── Component.js      # UI5 component
│       ├── controller/
│       │   └── App.controller.js  # Controller with all handlers
│       └── view/
│           └── App.view.xml  # XML view with full controls
├── data/
│   └── warehouse.json        # Mock warehouse data
└── README.md                 # This file
```

## Installation & Setup

### Prerequisites
- Node.js (v18+ recommended; v20 tested)
- One of: npm (default) or pnpm (optional, faster). To enable pnpm, install corepack and activate pnpm.

Optional: Dev Container (one-click setup in VS Code)

If using pnpm:
```powershell
corepack enable
corepack prepare pnpm@latest --activate
```

### 1. Install Dependencies

**Backend (npm):**
```powershell
cd server
npm install
```

**Frontend (npm):**
```powershell
cd frontend
npm install
```

Or with pnpm (monorepo install):
```powershell
# from repo root
pnpm install -r
```

### 2. Start the Application

**Option A: Development Mode (Recommended)**

Terminal 1 - Start Backend Server:
```powershell
cd server
npm start
```
Server runs on: http://localhost:3001

Terminal 2 - Start Frontend Dev Server:
```powershell
cd frontend
npm run dev
```
Frontend runs on: http://localhost:5173

**Option B: Production Mode**

Build frontend first:
```powershell
cd frontend
npm run build
```

Then start only the backend (serves built frontend):
```powershell
cd server
npm start
```
Full app runs on: http://localhost:3001
UI5 Control Panel: http://localhost:3001/ui5/

With pnpm equivalents:
```powershell
# Dev
pnpm --filter server start   # backend on 3001
pnpm --filter frontend dev   # frontend on 5173

# Build + serve
pnpm --filter frontend build
pnpm --filter server start
```

### 3. Start Warehouse Launcher (one-click)

For a streamlined startup, use the launcher from the repo root:

- `run-launcher.cmd` (Windows) — starts the native launcher EXE if present; otherwise uses PowerShell fallback
- `warehouse-launcher.ps1` — PowerShell fallback that:
  - Stops any previous processes
  - Starts the stack fast by default (skip frontend build/install, no browser popup)
  - Waits for backend health
  - Optionally normalizes forklifts to 2 or 5
  - Optionally opens the UI5 app and/or 3D scene in the browser

Defaults:
- Fast start: ON
- Open UI5: ON
- Open 3D Scene: OFF
- Normalize forklifts: OFF (you can pass 2 or 5)

Examples (PowerShell):

- Fast start, open UI5, normalize forklifts to 5:
  - `./warehouse-launcher.ps1 -Fast -OpenUI5 -NormalizeForklifts 5`

- Normal start (no fast flags), open both UIs, normalize to 2:
  - `./warehouse-launcher.ps1 -OpenUI5 -Open3D -NormalizeForklifts 2`

Note: `run-launcher.cmd` calls the PowerShell fallback automatically if the EXE is not present, with `-Fast -OpenUI5 -NormalizeForklifts 5`.

### Open in Dev Container (optional)

This repo includes a .devcontainer. In VS Code:
- Install “Dev Containers” extension
- Command Palette: “Dev Containers: Reopen in Container”
- The container enables pnpm and installs deps automatically

Forwarded ports: 3001 (backend), 5173 (vite)

## Usage

### Basic Operations

1. **View Warehouse**: Open the application to see the 3D warehouse with bins and forklifts
2. **Select Bins**: Use the dropdown or click bins in the 3D scene to view details
3. **Select Forklifts**: Use the dropdown or click forklifts to view status and capabilities
4. **Select Golf Carts**: Click a golf cart in the 3D scene to fly the camera to it
5. **Assign Tasks**: 
   - **Random Assignment**: Click "Assign Random Task" for automatic forklift-to-bin assignment
   - **Manual Assignment**: Select specific forklift and bin, then click "Assign Selected Task"
6. **Camera Controls**:
   - **Reset Camera View**: Return to default perspective
   - **Zoom Buttons**: 10 area-specific buttons (Racks, Outbound, Hanel Tower, Receiving, Production, Assembly, Storage, Push Carts, Forklifts, Golf Carts)
   - **Mouse**: Left-drag to orbit, right-drag to pan, scroll to zoom (zooms toward cursor)
   - **Keyboard**: W/S or Up/Down arrows to pan forward/back, A/D or Left/Right arrows to pan left/right, Q/E to move up/down
7. **Record Tour**: Click "Record Tour" to start an automated fly-through of all 12 highlights; a `.webm` video is auto-downloaded when complete

### Forklift Movement Rules

- **Aisle Constraints**: Forklifts can only access their assigned aisles
- **Path Planning**: Movement follows warehouse corridors (cannot cross aisles directly)
- **Real-time Updates**: Watch forklifts move in real-time through the 3D scene
- **Status Tracking**: Monitor forklift status (idle, moving, assigned)

### Data Management

- **Hot Reload**: Modify `data/warehouse.json` and changes appear automatically
- **Bin Status**: Track inventory with status indicators (empty, occupied, active)
- **Capacity Management**: View weight and volume limits for bins and forklifts

## API Endpoints

- `GET /api/health` - Server health and data summary
- `GET /api/bins` - All warehouse bins
- `GET /api/forklifts` - All forklifts
- `GET /api/warehouse` - Complete warehouse data
- `POST /api/reload` - Manually reload warehouse data

## Socket Events

### Client → Server
- `assignTask` - Assign forklift to target bin

### Server → Client
- `state` - Updated forklift positions and status
- `dataReload` - New warehouse data loaded
- `taskAssigned` - Task assignment confirmation/failure

## Development

### Adding New Bins
Edit `data/warehouse.json` and add bin objects with:
- `id`: Unique identifier (e.g., "A1-01-L1")
- `aisle`, `stack`, `level`: Logical warehouse location
- `x`, `y`, `z`: 3D coordinates
- `status`: "empty", "occupied", or "active"
- Dimensions and capacity information

### Adding New Forklifts
Add forklift objects with:
- `id`: Unique identifier
- `x`, `y`, `z`: Starting position
- `allowedAisles`: Array of accessible aisle names
- `maxCapacity`: Weight capacity in kg
- `status`: "idle", "moving", etc.

### Customizing the 3D Scene
Modify `frontend/src/components/WarehouseScene.jsx`:
- Adjust lighting and camera positions
- Change bin/forklift geometries and materials
- Add new 3D objects (conveyors, shelves, etc.)
- Edit `TOUR_STOPS` array to change the video tour camera positions
- Edit `ZOOM_TARGETS` to add or modify area zoom buttons
- Edit `GC_PATROLS` to change golf cart waypoint routes
- Tune `GC_PATROL_SPEED`, `GC_TURN_RATE`, `GC_PAUSE_TIME` for cart movement feel
- Adjust OrbitControls settings (dampingFactor, panSpeed, rotateSpeed, zoomSpeed)

### Backend Customization
Modify `server/index.js`:
- Add new API endpoints
- Implement advanced pathfinding algorithms
- Add database integration
- Enhance forklift movement logic

## Troubleshooting

### Common Issues

**Port Already in Use:**
```powershell
# Kill processes on port 3001
Get-NetTCPConnection -LocalPort 3001 | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

**Frontend Not Loading:**
- Ensure both servers are running
- Check browser console for errors
- Verify API endpoints respond: http://localhost:3001/api/health

**3D Scene Not Rendering:**
- Check browser WebGL support
- Verify Three.js is properly loaded
- Look for JavaScript errors in console

**Forklift Movement Issues:**
- Check aisle assignments in `warehouse.json`
- Verify forklift and bin exist
- Monitor server logs for movement validation errors

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| W / Arrow Up | Pan camera forward |
| S / Arrow Down | Pan camera backward |
| A / Arrow Left | Pan camera left |
| D / Arrow Right | Pan camera right |
| Q | Move camera up |
| E | Move camera down |
| Mouse scroll | Zoom in/out (toward cursor) |
| Left drag | Orbit around target |
| Right drag | Pan view |

## Performance Notes

- Scene optimized for ~20 bins and 5 forklifts
- For larger warehouses, consider:
  - Level-of-detail (LOD) rendering
  - Frustum culling
  - Instance rendering for repeated objects
  - Virtual scrolling for large datasets

## License

MIT License - Feel free to use and modify for your projects.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

---

**Happy Warehouse Management! 🏭🚛📦**