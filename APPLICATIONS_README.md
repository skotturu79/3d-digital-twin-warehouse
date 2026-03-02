# Warehouse Digital Twin - Two Application Architecture

This warehouse visualization system now provides two distinct applications that serve different purposes:

## 🎮 3D Warehouse Scene (`http://localhost:3001/`)

**Purpose**: Immersive 3D visualization and real-time monitoring
- **Technology**: React + Three.js + WebGL
- **Features**:
  - Real-time 3D warehouse visualization
  - Forklift movement animations
  - Interactive 3D bin selection
  - Camera controls and navigation
  - Real-time socket.io updates
  - Visual status indicators

**Use Cases**:
- Monitoring warehouse operations
- Visual debugging of forklift paths
- Immersive warehouse training
- Presentation and demonstrations

## 🏢 UI5 Fiori Control Center (`http://localhost:3001/ui5app/`)

**Purpose**: Business process control and warehouse management
- **Technology**: SAP UI5 + Fiori Design Language
- **Features**:
  - Professional business application interface
  - Structured workflow operations
  - Multi-tab interface (Forklift Operations, Warehouse Flows, Settings)
  - Real-time forklift status cards
  - Predefined warehouse flow processes:
    - Receiving → Storage
    - Storage → Production
    - Storage → Outbound
    - Custom trip assignments
  - Synchronized settings with 3D scene
  - Business-ready statistics and controls

**Use Cases**:
- Warehouse operations management
- Business process execution
- Forklift fleet management
- Enterprise integration
- Touch-friendly tablet interfaces

## 🔄 Integration & Synchronization

Both applications share:
- **Real-time data synchronization** via WebSocket connections
- **Unified API backend** with the same warehouse data
- **Synchronized selections** (forklift, bins, doors)
- **Shared settings** (follow camera, show conveyors)
- **Common warehouse flows** and business logic

## 🚀 Quick Start

1. **Start the system**: Run `WarehouseLauncher.cmd` or `.\warehouse-launcher.ps1`
2. **3D Scene**: Opens automatically at `http://localhost:3001/`
3. **Fiori UI**: Opens automatically at `http://localhost:3001/ui5app/`

## 🎯 Workflow Examples

### Receiving to Storage Flow
1. **UI5 Fiori**: Select forklift, receiving door, and destination bin
2. **UI5 Fiori**: Click "Receiving → Storage"  
3. **3D Scene**: Watch forklift animate from current position → receiving door → storage bin

### Custom Operations
1. **UI5 Fiori**: Configure complex multi-step operations
2. **3D Scene**: Visual confirmation of all movements
3. **Both**: Real-time status updates and completion notifications

## 🔧 Technical Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Express.js Server (Port 3001)            │
├─────────────────────────────────────────────────────────────┤
│  Route: /           │  Route: /ui5app/        │ Route: /api/ │
│  Frontend (React)   │  UI5 Fiori App         │ REST API     │
│  3D Visualization   │  Business Controls     │ WebSocket    │
└─────────────────────────────────────────────────────────────┘
```

Both applications communicate with the same backend API and receive real-time updates, ensuring consistent data and synchronized user experiences across different interaction paradigms.