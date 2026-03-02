# DTWIN Project

This project provides local integration with NVIDIA Isaac Sim (Omniverse) for warehouse digital twin simulation and control.

## Contents

- docs/: notes, setup guides, links
- scripts/: PowerShell utilities to check GPU, fetch/install Isaac Sim, and launch it
- src/: placeholder for your control and integration code (Python, ROS2, etc.)
- config/: environment configuration and paths

## Quick start (Windows)

1) Check your GPU/driver
- Requires an NVIDIA RTX GPU and recent driver
- Run the check script:

```powershell
./scripts/check-gpu.ps1
```

2) Install NVIDIA Omniverse + Isaac Sim
- Install Omniverse Launcher, then install Isaac Sim from the "Exchange" tab
- Use our helper script to open the official download page:

```powershell
./scripts/install-isaacsim.ps1
```

3) Launch Isaac Sim
- After installing, launch with:

```powershell
./scripts/launch-isaacsim.ps1
```

4) Next steps
- Add your controllers/integration in `src/`
- Optionally enable ROS/ROS2 bridge in Isaac Sim
- Connect to external services via REST/WebSocket as needed

## Notes
- Isaac Sim installs under `%LOCALAPPDATA%\ov\pkg\isaac_sim-*` by default on Windows.
- These scripts do not modify system settings; they help you find and launch Isaac Sim locally.
