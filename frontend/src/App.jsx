import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import WarehouseScene from './components/WarehouseScene.jsx';

/* ---- Collapsible Section Component ---- */
function Section({ title, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="panel-section">
      <button
        type="button"
        className="section-toggle"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        {title}
        <span className="chevron">▼</span>
      </button>
      <div className={`section-content${open ? ' open' : ''}`}>{children}</div>
    </div>
  );
}

/* ---- Toggle Switch ---- */
function Toggle({ label, checked, onChange }) {
  return (
    <div className="toggle-row">
      <span>{label}</span>
      <label className="toggle">
        <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
        <span className="slider" />
      </label>
    </div>
  );
}

export default function App() {
  const socketRef = useRef(null);
  const [socketVersion, setSocketVersion] = useState(0); // bump to re-init socket
  const [bins, setBins] = useState([]);
  const [forklifts, setForklifts] = useState([]);
  const [serverInfo, setServerInfo] = useState(null); // { pid, port, uptimeSeconds, ts }
  // Removed mezzanine/chute UI: keep only bins and forklifts
  // Keep last non-empty data to avoid scene unmount flicker
  const lastGoodRef = useRef({ bins: [], forklifts: [] });
  const [selectedBin, setSelectedBin] = useState(null);
  const [selectedBinId, setSelectedBinId] = useState("");
  const [sourceBinId, setSourceBinId] = useState("");
  const [destBinId, setDestBinId] = useState("");
  const [selectedForklift, setSelectedForklift] = useState(null);
  const [selectedForkliftId, setSelectedForkliftId] = useState("");
  const [status, setStatus] = useState('Loading...');
  const [error, setError] = useState(null);
  const [followSelected, setFollowSelected] = useState(true);
  const [flowType, setFlowType] = useState('pickToDoor');
  const [sending, setSending] = useState(false);
  const [touring, setTouring] = useState(false);
  const [busySim, setBusySim] = useState(false);
  const [daylight, setDaylight] = useState(false);

  /* ---- Zone filters (used to populate source/dest dropdowns per flow) ---- */
  const ZONE_FILTERS = useMemo(() => ({
    door:       b => b.status === 'door',
    receiving:  b => b.status === 'receiving',
    staging:    b => b.status === 'staging',
    production: b => b.status === 'production' || b.status === 'prod-bin',
    hanel:      b => b.status === 'hanel',
    rack:       b => /^RACK\d+$/i.test(String(b.aisle || '')),
    floor:      b => /^(FA\d+|A\d+)$/i.test(String(b.aisle || '')) && !['door','receiving','production','prod-bin','staging','hanel'].includes(b.status),
    storage:    b => !['door','receiving','production','prod-bin','staging','hanel'].includes(b.status),
    all:        () => true,
  }), []);

  /* ---- Comprehensive flow definitions (grouped by source zone) ---- */
  const FLOW_GROUPS = useMemo(() => [
    { group: 'Receiving', flows: [
      { id: 'recvToStorage',    label: 'Receiving \u2192 Storage',    src: 'receiving', dst: 'storage' },
      { id: 'recvToRack',       label: 'Receiving \u2192 Rack',       src: 'receiving', dst: 'rack' },
      { id: 'recvToFloor',      label: 'Receiving \u2192 Floor',      src: 'receiving', dst: 'floor' },
      { id: 'recvToHanel',      label: 'Receiving \u2192 Hanel',      src: 'receiving', dst: 'hanel' },
      { id: 'recvToStaging',    label: 'Receiving \u2192 Staging',    src: 'receiving', dst: 'staging' },
      { id: 'recvToProduction', label: 'Receiving \u2192 Production', src: 'receiving', dst: 'production' },
      { id: 'recvToDoor',       label: 'Receiving \u2192 Door',       src: 'receiving', dst: 'door' },
    ]},
    { group: 'Door', flows: [
      { id: 'doorToStorage',    label: 'Door \u2192 Storage',    src: 'door', dst: 'storage' },
      { id: 'doorToRack',       label: 'Door \u2192 Rack',       src: 'door', dst: 'rack' },
      { id: 'doorToFloor',      label: 'Door \u2192 Floor',      src: 'door', dst: 'floor' },
      { id: 'doorToHanel',      label: 'Door \u2192 Hanel',      src: 'door', dst: 'hanel' },
      { id: 'doorToProduction', label: 'Door \u2192 Production', src: 'door', dst: 'production' },
      { id: 'doorToStaging',    label: 'Door \u2192 Staging',    src: 'door', dst: 'staging' },
      { id: 'doorToRecv',       label: 'Door \u2192 Receiving',  src: 'door', dst: 'receiving' },
    ]},
    { group: 'Storage', flows: [
      { id: 'storageToDoor',    label: 'Storage \u2192 Door',       src: 'storage', dst: 'door' },
      { id: 'storageToHanel',   label: 'Storage \u2192 Hanel',      src: 'storage', dst: 'hanel' },
      { id: 'storageToProd',    label: 'Storage \u2192 Production', src: 'storage', dst: 'production' },
      { id: 'storageToStaging', label: 'Storage \u2192 Staging',    src: 'storage', dst: 'staging' },
      { id: 'storageToRecv',    label: 'Storage \u2192 Receiving',  src: 'storage', dst: 'receiving' },
    ]},
    { group: 'Hanel', flows: [
      { id: 'hanelToDoor',      label: 'Hanel \u2192 Door',       src: 'hanel', dst: 'door' },
      { id: 'hanelToStorage',   label: 'Hanel \u2192 Storage',    src: 'hanel', dst: 'storage' },
      { id: 'hanelToProd',      label: 'Hanel \u2192 Production', src: 'hanel', dst: 'production' },
      { id: 'hanelToStaging',   label: 'Hanel \u2192 Staging',    src: 'hanel', dst: 'staging' },
      { id: 'hanelToRecv',      label: 'Hanel \u2192 Receiving',  src: 'hanel', dst: 'receiving' },
    ]},
    { group: 'Production', flows: [
      { id: 'prodToDoor',       label: 'Production \u2192 Door',       src: 'production', dst: 'door' },
      { id: 'prodToStorage',    label: 'Production \u2192 Storage',    src: 'production', dst: 'storage' },
      { id: 'prodToHanel',      label: 'Production \u2192 Hanel',      src: 'production', dst: 'hanel' },
      { id: 'prodToStaging',    label: 'Production \u2192 Staging',    src: 'production', dst: 'staging' },
      { id: 'prodToRecv',       label: 'Production \u2192 Receiving',  src: 'production', dst: 'receiving' },
    ]},
    { group: 'Staging', flows: [
      { id: 'stagingToDoor',    label: 'Staging \u2192 Door',       src: 'staging', dst: 'door' },
      { id: 'stagingToStorage', label: 'Staging \u2192 Storage',    src: 'staging', dst: 'storage' },
      { id: 'stagingToHanel',   label: 'Staging \u2192 Hanel',      src: 'staging', dst: 'hanel' },
      { id: 'stagingToProd',    label: 'Staging \u2192 Production', src: 'staging', dst: 'production' },
      { id: 'stagingToRecv',    label: 'Staging \u2192 Receiving',  src: 'staging', dst: 'receiving' },
    ]},
    { group: 'Custom', flows: [
      { id: 'binToBin', label: 'Bin \u2192 Bin (any)', src: 'all', dst: 'all' },
    ]},
  ], []);

  const FLOWS = useMemo(() => FLOW_GROUPS.flatMap(g => g.flows), [FLOW_GROUPS]);
  const currentFlow = FLOWS.find(f => f.id === flowType) || FLOWS[0];

  const sourceOptions = useMemo(() => {
    const filter = ZONE_FILTERS[currentFlow.src];
    return filter ? bins.filter(filter) : [];
  }, [currentFlow.src, bins, ZONE_FILTERS]);

  const destOptions = useMemo(() => {
    const filter = ZONE_FILTERS[currentFlow.dst];
    return filter ? bins.filter(filter) : [];
  }, [currentFlow.dst, bins, ZONE_FILTERS]);

  useEffect(() => {
    console.log('App component mounted');
    
    // REST API fetch initial data
    (async () => {
      try {
        console.log('Fetching initial warehouse...');
        const res = await fetch('/api/warehouse');
        if (!res.ok) throw new Error(`API error: warehouse ${res.status}`);
        const data = await res.json();
        setBins(Array.isArray(data.bins) ? data.bins : []);
        setForklifts(Array.isArray(data.forklifts) ? data.forklifts : []);
  // Ignore chutes/bufferZones for reverted floor-only view
        if (data.bins?.length) lastGoodRef.current.bins = data.bins;
        if (data.forklifts?.length) lastGoodRef.current.forklifts = data.forklifts;
        
        // Try to glean PID/port from headers first
        const pidHeader = res.headers?.get?.('X-Server-PID');
        const portHeader = res.headers?.get?.('X-Server-Port');
        if (pidHeader || portHeader) {
          setServerInfo({ pid: pidHeader ? Number(pidHeader) : undefined, port: portHeader ? Number(portHeader) : undefined, ts: Date.now(), source: 'headers-warehouse' });
        }

        console.log('Warehouse loaded:', { bins: data.bins?.length||0, forklifts: data.forklifts?.length||0, chutes: data.chutes?.length||0 });
        // Also fetch health to learn server pid/port
        try {
          const h = await fetch('/api/health');
          if (h.ok) {
            const hj = await h.json();
            // Prefer explicit JSON pid/port, but also read headers as fallback
            const pidH = h.headers?.get?.('X-Server-PID');
            const portH = h.headers?.get?.('X-Server-Port');
            setServerInfo({ pid: hj.pid ?? (pidH ? Number(pidH) : undefined), port: hj.port ?? (portH ? Number(portH) : undefined), uptimeSeconds: hj.uptimeSeconds, ts: Date.now(), source: hj.pid || hj.port ? 'health' : 'headers-health' });
          }
        } catch {}
        setStatus('Ready');
      } catch (error) {
        console.error('Failed to fetch initial data:', error);
        setError(error.message);
        setStatus('Failed to load data');
      }
    })();

    // Fetch shared UI settings so React and UI5 stay in sync
    (async () => {
      try {
        const r = await fetch('/api/ui/settings');
        if (r.ok) {
          const s = await r.json();
          if (typeof s.followSelected === 'boolean') setFollowSelected(s.followSelected);
        }
      } catch {}
    })();
    // Fetch shared UI selection so React and UI5 stay in sync
    (async () => {
      try {
        const r = await fetch('/api/ui/selection');
        if (r.ok) {
          const s = await r.json();
          if (typeof s.selectedForkliftId === 'string') setSelectedForkliftId(s.selectedForkliftId);
          if (typeof s.selectedSourceBinId === 'string') setSourceBinId(s.selectedSourceBinId);
          if (typeof s.selectedDestBinId === 'string') setDestBinId(s.selectedDestBinId);
        }
      } catch {}
    })();

    // Socket.io real-time updates
    // Add explicit transports and strong reconnect diagnostics for visibility when Socket: false
    const socket = io({
      path: '/socket.io',
      // Force polling first, then allow websocket upgrade for better reliability
      transports: ['polling', 'websocket'],
      upgrade: true,
      rememberUpgrade: true,
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: Infinity, // Always try to reconnect
      reconnectionDelay: 1000,
      reconnectionDelayMax: 8000,
      timeout: 60000,
      autoConnect: true,
      forceNew: false,
      // Enhanced connection settings
      randomizationFactor: 0.5,
      maxReconnectionAttempts: Infinity,
      pingTimeout: 120000,
      pingInterval: 25000
    });
    socketRef.current = socket;
    
    socket.on('connect', () => {
      const transport = socket.io.engine?.transport?.name;
      console.log('Connected to server via', transport, 'with ID:', socket.id);
      setStatus(`Connected (${transport||'unknown'})`);
      setError(null); // Clear any previous errors on successful connection
    });
    
    socket.on('state', (data) => {
      if (Array.isArray(data.bins)) {
        setBins(data.bins);
        if (data.bins.length) lastGoodRef.current.bins = data.bins;
      }
      if (Array.isArray(data.forklifts)) {
        setForklifts(data.forklifts);
        if (data.forklifts.length) lastGoodRef.current.forklifts = data.forklifts;
      }
      if (data.server && (data.server.pid || data.server.port)) {
        setServerInfo({ pid: data.server.pid, port: data.server.port, ts: data.server.ts || Date.now(), source: 'socket-state' });
      }
    });

    // Lightweight forklift-only updates during movement (no bins payload)
    socket.on('forklifts', (forkliftsData) => {
      if (Array.isArray(forkliftsData)) {
        setForklifts(forkliftsData);
        if (forkliftsData.length) lastGoodRef.current.forklifts = forkliftsData;
      }
    });

    socket.on('serverInfo', (info) => {
      if (info && (info.pid || info.port)) {
        setServerInfo({ pid: info.pid, port: info.port, ts: info.ts || Date.now(), source: 'socket-info' });
      }
    });
    // Listen for UI settings broadcasts from server (emitted on connect and on changes)
    socket.on('uiSettings', (s) => {
      try {
        if (s && typeof s.followSelected === 'boolean') setFollowSelected(s.followSelected);
      } catch {}
    });
    
    socket.on('dataReload', (data) => {
      console.log('Data reloaded:', data);
      if (Array.isArray(data.bins)) {
        setBins(data.bins);
        if (data.bins.length) lastGoodRef.current.bins = data.bins;
      }
      if (Array.isArray(data.forklifts)) {
        setForklifts(data.forklifts);
        if (data.forklifts.length) lastGoodRef.current.forklifts = data.forklifts;
      }
      // Ignore chutes/bufferZones in floor-only mode
      setStatus('Data reloaded');
    });
    // Listen for selection sync from server
    socket.on('uiSelection', (sel) => {
      try {
        if (sel && typeof sel.selectedForkliftId === 'string') setSelectedForkliftId(sel.selectedForkliftId);
        if (sel && typeof sel.selectedSourceBinId === 'string') setSourceBinId(sel.selectedSourceBinId);
        if (sel && typeof sel.selectedDestBinId === 'string') setDestBinId(sel.selectedDestBinId);
      } catch {}
    });

    // Removed toteSpawned UI updates
    
    socket.on('tripAssigned', (result) => {
      console.log('Trip assignment result:', result);
      if (result.status === 'success') {
        setStatus(`Trip assigned: ${result.forkliftId} → ${result.destBinId}`);
      } else {
        setStatus(`Trip failed: ${result.error}`);
      }
    });
    
    socket.on('tripCanceled', (result) => {
      console.log('Trip cancel result:', result);
      if (result.status === 'success') {
        setStatus(`Trip canceled: ${result.forkliftId}`);
      } else {
        setStatus(`Cancel failed: ${result.error}`);
      }
    });
    
    socket.on('disconnect', (reason) => {
      console.log('Disconnected from server:', reason);
      setStatus('Disconnected - attempting reconnection...');
      // Don't block UI; keep it functional during outages
    });
    
    socket.io.on('reconnect_attempt', (attemptNumber) => {
      console.log('Reconnection attempt #', attemptNumber);
      setStatus(`Reconnecting... (attempt ${attemptNumber})`);
    });
    
    socket.io.on('reconnect', (attemptNumber) => {
      console.log('Reconnected after', attemptNumber, 'attempts');
      setStatus('Reconnected successfully');
      setError(null);
    });
    
    socket.io.on('reconnect_failed', () => {
      console.warn('All reconnection attempts failed');
      setStatus('Connection failed - using REST fallback');
    });
    
    socket.on('connect_error', (err) => {
      console.warn('Socket connect_error:', err?.message);
      setStatus('Connection error - retrying...');
      // Ensure polling transport is available as fallback
      try { 
        if (socket.io && socket.io.opts && !socket.io.opts.transports.includes('polling')) {
          socket.io.opts.transports = ['polling', 'websocket']; 
        }
        // If upgrade got stuck, drop and retry with polling to avoid UI-induced timeouts
        if (socket.connected === false && socket.io?.engine?.transport?.name === 'websocket') {
          try { socket.io.opts.upgrade = true; } catch {}
        }
      } catch {}
    });

    return () => {
      try { socket.close(); } catch {}
    };
  }, [socketVersion]);

  // Manual reconnect helper
  const reconnectSocket = () => {
    try { socketRef.current?.close(); } catch {}
    setStatus('Reconnecting socket...');
    setSocketVersion(v => v + 1);
  };

  /* ---- Unified flow execution (all flows use /api/assignTrip) ---- */
  const executeFlow = async () => {
    if (sending) return; // prevent double-click
    let fkId = selectedForkliftId;
    if (!fkId || !forklifts.some(f => f.id === fkId)) {
      const idle = forklifts.find(f => f.status !== 'moving') || forklifts[0];
      if (!idle) { setStatus('No forklifts available'); return; }
      setSelectedForklift(idle); setSelectedForkliftId(idle.id); fkId = idle.id;
    }
    if (!sourceBinId || !destBinId) { setStatus('Select source and destination'); return; }
    setSending(true);
    setStatus(`${currentFlow.label} ...`);
    try {
      const res = await fetch('/api/assignTrip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forkliftId: fkId, sourceBinId, destBinId }),
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') throw new Error(json.error || `HTTP ${res.status}`);
      setStatus(`\u2713 ${currentFlow.label} started (${json.steps} steps)`);
    } catch (e) {
      setStatus(`\u2717 ${e.message}`);
    } finally {
      setSending(false);
    }
  };

  // Clear source/dest when flow type changes to avoid stale selections
  useEffect(() => { setSourceBinId(''); setDestBinId(''); }, [flowType]);

  const cancelTrip = async () => {
    if (!selectedForkliftId) {
      setStatus('Select a forklift to cancel trip');
      return;
    }
    setStatus(`Canceling trip for ${selectedForkliftId}...`);
    try {
      const res = await fetch('/api/cancelTrip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ forkliftId: selectedForkliftId })
      });
      const data = await res.json();
      if (!res.ok || data.status !== 'success') throw new Error(data.error || `HTTP ${res.status}`);
      setStatus(`Trip canceled: ${selectedForkliftId}`);
    } catch (e) {
      setStatus(`Cancel failed: ${e.message}`);
    }
  };

  // Poll /api/warehouse when socket disconnected to also retrieve path & currentStepIndex
  useEffect(() => {
    const id = setInterval(async () => {
      if (socketRef.current?.connected) return;
      try {
        const res = await fetch('/api/warehouse');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.bins)) {
            setBins(data.bins);
            if (data.bins.length) lastGoodRef.current.bins = data.bins;
          }
          if (Array.isArray(data?.forklifts)) {
            setForklifts(data.forklifts);
            if (data.forklifts.length) lastGoodRef.current.forklifts = data.forklifts;
          }
          // Ignore mezzanine meta in polling fallback
        }
      } catch {}
    }, 450);
    return () => clearInterval(id);
  }, []);

  // Removed non-functional regenerate bins behavior

  // When local toggles change, POST to server to persist and broadcast to other UIs (UI5)
  useEffect(() => {
    // Debounce rapid flips a bit
    const id = setTimeout(() => {
      try {
        fetch('/api/ui/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ followSelected })
        }).catch(()=>{});
      } catch {}
    }, 50);
    return () => clearTimeout(id);
  }, [followSelected]);

  const onSelectBin = (bin) => {
    setSelectedBin(bin);
    setSelectedBinId(bin?.id || "");
    if (bin) {
      // Smart auto-assign: fill source first, then dest
      if (currentFlow.src && !sourceBinId) {
        setSourceBinId(bin.id);
      } else if (currentFlow.dst && !destBinId) {
        setDestBinId(bin.id);
      } else if (currentFlow.src) {
        setSourceBinId(bin.id);
      }
    }
  };

  // Removed: Send to Chute behavior

  const onSelectForklift = (forklift) => {
    setSelectedForklift(forklift);
    setSelectedForkliftId(forklift?.id || "");
  };

  // POST selection changes to server so UI5 is kept in sync (debounced)
  useEffect(() => {
    const t = setTimeout(() => {
      if (!selectedForkliftId) return;
      fetch('/api/ui/selection', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ selectedForkliftId }) }).catch(()=>{});
    }, 80);
    return () => clearTimeout(t);
  }, [selectedForkliftId]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!sourceBinId) return;
      fetch('/api/ui/selection', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ selectedSourceBinId: sourceBinId }) }).catch(()=>{});
    }, 80);
    return () => clearTimeout(t);
  }, [sourceBinId]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!destBinId) return;
      fetch('/api/ui/selection', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ selectedDestBinId: destBinId }) }).catch(()=>{});
    }, 80);
    return () => clearTimeout(t);
  }, [destBinId]);

  // Re-sync data from server (useful after restarts)
  const resync = async () => {
    try {
      setStatus('Re-syncing data...');
      const res = await fetch('/api/warehouse');
      const data = await res.json();
      if (Array.isArray(data?.bins)) setBins(data.bins);
      if (Array.isArray(data?.forklifts)) setForklifts(data.forklifts);
      // Refresh PID as well
      try {
        // Headers from warehouse call
        const pidHeader = res.headers?.get?.('X-Server-PID');
        const portHeader = res.headers?.get?.('X-Server-Port');
        if (pidHeader || portHeader) {
          setServerInfo({ pid: pidHeader ? Number(pidHeader) : undefined, port: portHeader ? Number(portHeader) : undefined, ts: Date.now(), source: 'headers-warehouse' });
        }
        const h = await fetch('/api/health');
        if (h.ok) {
          const hj = await h.json();
          const pidH = h.headers?.get?.('X-Server-PID');
          const portH = h.headers?.get?.('X-Server-Port');
          setServerInfo({ pid: hj.pid ?? (pidH ? Number(pidH) : undefined), port: hj.port ?? (portH ? Number(portH) : undefined), uptimeSeconds: hj.uptimeSeconds, ts: Date.now(), source: hj.pid || hj.port ? 'health' : 'headers-health' });
        }
      } catch {}
      const validFork = data.forklifts?.find(f => f.id === selectedForkliftId) || data.forklifts?.[0];
      if (!validFork) {
        setSelectedForklift(null);
        setSelectedForkliftId("");
      } else if (validFork.id !== selectedForkliftId) {
        setSelectedForklift(validFork);
        setSelectedForkliftId(validFork.id);
      }
      setStatus('Re-synced');
    } catch (e) {
      setStatus(`Re-sync failed: ${e.message}`);
    }
  };

  // Demo trip: auto-pick an idle forklift, a storage bin, and a door, then start to door
  const demoTrip = async () => {
    try {
      setStatus('Starting demo trip...');
      // Refresh data to be safe
      const [binsRes, flRes] = await Promise.all([ fetch('/api/bins'), fetch('/api/forklifts') ]);
      const binsData = await binsRes.json();
      const flData = await flRes.json();
      const fk = flData.find(f => f.status !== 'moving') || flData[0];
      const src = binsData.find(b => !['door','receiving','production'].includes(b.status));
      const door = binsData.find(b => b.status === 'door');
      if (!fk || !src || !door) { setStatus('Demo failed: missing forklift or bins'); return; }
      setSelectedForklift(fk); setSelectedForkliftId(fk.id);
      setSourceBinId(src.id); setDestBinId(door.id);
      const payload = { forkliftId: fk.id, sourceBinId: src.id, doorId: door.id };
      const res = await fetch('/api/flow/sourceToDoor', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok || json.status !== 'success') throw new Error(json.error || `HTTP ${res.status}`);
      setStatus(`Demo trip assigned: ${fk.id} → ${door.id}`);
    } catch (e) {
      setStatus(`Demo failed: ${e.message}`);
    }
  };

  // ── Busy warehouse simulation ──────────────────────────────
  const startBusySim = async () => {
    try {
      setBusySim(true);
      setStatus('Starting busy simulation...');
      const res = await fetch('/api/simulate/busy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waves: 8, delayMs: 5000 })
      });
      const json = await res.json();
      if (json.status === 'already_running') {
        setStatus('Busy simulation already running');
      } else if (json.status === 'success') {
        setStatus(`Busy sim: ${json.message}`);
      } else {
        throw new Error(json.error || 'Unknown error');
      }
    } catch (e) {
      setStatus(`Busy sim failed: ${e.message}`);
      setBusySim(false);
    }
  };

  const stopBusySim = async () => {
    try {
      setStatus('Stopping simulation...');
      await fetch('/api/simulate/stop', { method: 'POST' });
      setBusySim(false);
      setStatus('Simulation stopped');
    } catch (e) {
      setStatus(`Stop failed: ${e.message}`);
    }
  };

  // Listen for busySimDone from socket
  useEffect(() => {
    const s = socketRef.current;
    if (!s) return;
    const handler = (data) => {
      setBusySim(false);
      setStatus(`Simulation done: ${data.waves} waves, ${data.trips} trips`);
    };
    s.on('busySimDone', handler);
    return () => { s.off('busySimDone', handler); };
  }, [socketVersion]);

  // Check busy sim status on mount
  useEffect(() => {
    fetch('/api/simulate/status').then(r => r.json()).then(j => { if (j.active) setBusySim(true); }).catch(()=>{});
  }, []);

  const resetViewKey = useMemo(() => Date.now(), [bins.length]);

  // Error boundary
  if (error) {
    return (
      <div style={{ padding: '20px', textAlign: 'center', color: 'red' }}>
        <h2>Application Error</h2>
        <p>{error}</p>
        <button onClick={() => window.location.reload()}>Reload Page</button>
      </div>
    );
  }

  // Loading state
  if (status === 'Loading...' && bins.length === 0) {
    return (
      <div style={{ padding: '20px', textAlign: 'center' }}>
        <h2>Loading Digital Twin Warehouse...</h2>
        <p>Status: {status}</p>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="sidebar">
        {/* ---- Header ---- */}
        <div className="sidebar-header">
          <div className="logo-icon">DT</div>
          <h1>Digital Twin Warehouse</h1>
        </div>

        <div className="sidebar-body">
          {/* ---- Forklift ---- */}
          <Section title="&#x1F69C; Forklift" defaultOpen={true}>
            <select
              value={selectedForkliftId}
              onChange={e => {
                const forklift = forklifts.find(f => f.id === e.target.value);
                onSelectForklift(forklift);
              }}
            >
              <option value="">— auto-select idle —</option>
              {forklifts.map(f => (
                <option key={f.id} value={f.id}>
                  {f.id} — {f.status}
                </option>
              ))}
            </select>
            {selectedForklift && (
              <div className="info" style={{ marginTop: 8, padding: '8px 10px' }}>
                <div><b>{selectedForklift.id}</b> <span className={`badge ${selectedForklift.status || 'idle'}`}>{selectedForklift.status || 'idle'}</span></div>
                {selectedForklift.targetBin && <div style={{ fontSize: 11, marginTop: 2 }}>Target: {selectedForklift.targetBin}</div>}
              </div>
            )}
          </Section>

          {/* ---- Flow Action ---- */}
          <Section title="&#9654; Action" defaultOpen={true}>
            <div style={{ marginBottom: 10 }}>
              <span className="field-label">Flow</span>
              <select value={flowType} onChange={e => setFlowType(e.target.value)}>
                {FLOW_GROUPS.map(g => (
                  <optgroup key={g.group} label={g.group}>
                    {g.flows.map(f => (
                      <option key={f.id} value={f.id}>{f.label}</option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: 10 }}>
              <span className="field-label">Source ({sourceOptions.length})</span>
              <select value={sourceBinId} onChange={e => setSourceBinId(e.target.value)}>
                <option value="">— select —</option>
                {sourceOptions.map(b => (
                  <option key={b.id} value={b.id}>{b.id}</option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: 10 }}>
              <span className="field-label">Destination ({destOptions.length})</span>
              <select value={destBinId} onChange={e => setDestBinId(e.target.value)}>
                <option value="">— select —</option>
                {destOptions.map(b => (
                  <option key={b.id} value={b.id}>{b.id}</option>
                ))}
              </select>
            </div>

            <div className="btn-group">
              <button className="btn-primary" style={{ flex: 1 }} onClick={executeFlow} disabled={sending}>
                {sending ? 'Sending...' : 'Go'}
              </button>
              <button className="btn-danger" onClick={cancelTrip} disabled={!selectedForkliftId}>
                Stop
              </button>
            </div>
          </Section>

          {/* ---- Status & Options ---- */}
          <Section title="&#x1F4CA; Status" defaultOpen={true}>
            <div className="status-card">
              <div className="status-row">
                <div className={`status-dot ${socketRef.current?.connected ? 'connected' : 'disconnected'}`} />
                <b>{status}</b>
              </div>
              <div className="status-row">
                <span>Bins: <b>{bins.length}</b></span>
                <span style={{ margin: '0 4px', opacity: 0.3 }}>|</span>
                <span>Forklifts: <b>{forklifts.length}</b></span>
              </div>
            </div>
            <div style={{ marginTop: 8 }}>
              <Toggle label="Follow forklift" checked={followSelected} onChange={setFollowSelected} />
              <Toggle label={daylight ? '☀️ Daylight mode' : '🌙 Night mode'} checked={daylight} onChange={setDaylight} />
            </div>
            <div className="btn-group" style={{ marginTop: 8 }}>
              <button onClick={() => window.dispatchEvent(new CustomEvent('reset-view', { detail: resetViewKey }))}>Reset View</button>
              <button onClick={demoTrip}>Demo</button>
              <button onClick={resync}>Re-sync</button>
              <button onClick={reconnectSocket}>Reconnect</button>
              <button
                disabled={touring}
                style={{ background: touring ? '#555' : '#c62828', color: '#fff', fontWeight: 'bold' }}
                onClick={() => {
                  setTouring(true);
                  const done = () => { setTouring(false); window.removeEventListener('video-tour-done', done); };
                  window.addEventListener('video-tour-done', done);
                  window.dispatchEvent(new Event('start-video-tour'));
                }}
              >{touring ? '⏺ Recording...' : '🎥 Record Tour'}</button>
              <button
                className={`btn ${busySim ? 'btn-danger' : 'btn-secondary'}`}
                onClick={busySim ? stopBusySim : startBusySim}
                disabled={sending}
              >{busySim ? '⏹ Stop Sim' : '🏭 Simulate Busy'}</button>
            </div>
            <div style={{ marginTop: 10 }}>
              <label style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 4, display: 'block' }}>Zoom To Area</label>
              <div className="btn-group" style={{ flexWrap: 'wrap' }}>
                {[
                  { id: 'overview',    label: '\uD83C\uDFE0 Overview' },
                  { id: 'production',  label: '\u2699\uFE0F Production' },
                  { id: 'assembly',    label: '\uD83E\uDD16 Assembly' },
                  { id: 'racks',       label: '\uD83D\uDCE6 Racks' },
                  { id: 'hanel',       label: '\uD83C\uDFED Hanel' },
                  { id: 'receiving',   label: '\uD83D\uDEEC Receiving' },
                  { id: 'outbound',    label: '\uD83D\uDEEB Outbound' },
                  { id: 'storage',     label: '\uD83D\uDDC4\uFE0F Storage' },
                  { id: 'pushcarts',   label: '\uD83D\uDED2 Carts' },
                  { id: 'golfcarts',   label: '\uD83D\uDE97 Golf Carts' },
                ].map(z => (
                  <button key={z.id} style={{ fontSize: 11, padding: '4px 8px' }}
                    onClick={() => window.dispatchEvent(new CustomEvent('zoom-to-area', { detail: z.id }))}>{z.label}</button>
                ))}
              </div>
            </div>
          </Section>

          {/* ---- Bin Details ---- */}
          <Section title="&#x1F4E6; Bin Details" defaultOpen={false}>
            {selectedBin ? (
              <div className="info">
                <div><b>ID:</b> {selectedBin.id} <span className={`badge ${selectedBin.status || 'empty'}`}>{selectedBin.status || 'empty'}</span></div>
                <div><b>Aisle:</b> {selectedBin.aisle} &nbsp; <b>Pos:</b> {selectedBin.position} &nbsp; <b>Side:</b> {selectedBin.side}</div>
                <div><b>Coords:</b> ({selectedBin.x}, {selectedBin.y}, {selectedBin.z})</div>
              </div>
            ) : (
              <div className="info"><span className="empty-hint">Click a bin in the 3D scene</span></div>
            )}
          </Section>
        </div>
      </div>

      <div className="canvas-wrap">
        <ErrorBoundary fallback={({ error, onRetry, onReload }) => (
          <div style={{ padding: 20 }}>
            <h3>3D scene failed to load</h3>
            <div style={{ fontSize: 13, opacity: 0.8, margin: '6px 0 10px' }}>{String(error)}</div>
            <div className="btn-group">
              <button onClick={onRetry}>Try Again</button>
              <button onClick={onReload}>Reload Page</button>
            </div>
          </div>
        )}>
          <WarehouseScene
            key={daylight ? 'day' : 'night'}
            bins={bins}
            forklifts={forklifts}
            onSelectBin={onSelectBin}
            onSelectForklift={onSelectForklift}
            selectedBinId={selectedBinId}
            selectedForkliftId={selectedForkliftId}
            sourceBinId={sourceBinId}
            destBinId={destBinId}
            followSelected={followSelected}
            socket={socketRef.current}
            daylight={daylight}
          />
        </ErrorBoundary>
      </div>
    </div>
  );
}