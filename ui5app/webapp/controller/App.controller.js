sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageToast"
], function(Controller, JSONModel, MessageToast) {
  "use strict";

  function fetchJSON(url, options) {
    return fetch(url, options).then(function(res){
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    });
  }

  /* ---- Zone filter functions (mirrors React ZONE_FILTERS) ---- */
  var ZONE_FILTERS = {
    door:       function(b){ return b.status === 'door'; },
    receiving:  function(b){ return b.status === 'receiving'; },
    staging:    function(b){ return b.status === 'staging'; },
    production: function(b){ return b.status === 'production' || b.status === 'prod-bin'; },
    hanel:      function(b){ return b.status === 'hanel'; },
    rack:       function(b){ return /^RACK\d+$/i.test(String(b.aisle || '')); },
    floor:      function(b){ return /^(FA\d+|A\d+)$/i.test(String(b.aisle || '')) && ['door','receiving','production','prod-bin','staging','hanel'].indexOf(b.status) === -1; },
    storage:    function(b){ return ['door','receiving','production','prod-bin','staging','hanel'].indexOf(b.status) === -1; },
    all:        function(){ return true; }
  };

  /* ---- Flow definitions (mirrors React FLOW_GROUPS) ---- */
  var FLOWS = [
    { id:'recvToStorage',    src:'receiving', dst:'storage' },
    { id:'recvToRack',       src:'receiving', dst:'rack' },
    { id:'recvToFloor',      src:'receiving', dst:'floor' },
    { id:'recvToHanel',      src:'receiving', dst:'hanel' },
    { id:'recvToStaging',    src:'receiving', dst:'staging' },
    { id:'recvToProduction', src:'receiving', dst:'production' },
    { id:'recvToDoor',       src:'receiving', dst:'door' },
    { id:'doorToStorage',    src:'door', dst:'storage' },
    { id:'doorToRack',       src:'door', dst:'rack' },
    { id:'doorToFloor',      src:'door', dst:'floor' },
    { id:'doorToHanel',      src:'door', dst:'hanel' },
    { id:'doorToProduction', src:'door', dst:'production' },
    { id:'doorToStaging',    src:'door', dst:'staging' },
    { id:'doorToRecv',       src:'door', dst:'receiving' },
    { id:'storageToDoor',    src:'storage', dst:'door' },
    { id:'storageToHanel',   src:'storage', dst:'hanel' },
    { id:'storageToProd',    src:'storage', dst:'production' },
    { id:'storageToStaging', src:'storage', dst:'staging' },
    { id:'storageToRecv',    src:'storage', dst:'receiving' },
    { id:'hanelToDoor',      src:'hanel', dst:'door' },
    { id:'hanelToStorage',   src:'hanel', dst:'storage' },
    { id:'hanelToProd',      src:'hanel', dst:'production' },
    { id:'hanelToStaging',   src:'hanel', dst:'staging' },
    { id:'hanelToRecv',      src:'hanel', dst:'receiving' },
    { id:'prodToDoor',       src:'production', dst:'door' },
    { id:'prodToStorage',    src:'production', dst:'storage' },
    { id:'prodToHanel',      src:'production', dst:'hanel' },
    { id:'prodToStaging',    src:'production', dst:'staging' },
    { id:'prodToRecv',       src:'production', dst:'receiving' },
    { id:'stagingToDoor',    src:'staging', dst:'door' },
    { id:'stagingToStorage', src:'staging', dst:'storage' },
    { id:'stagingToHanel',   src:'staging', dst:'hanel' },
    { id:'stagingToProd',    src:'staging', dst:'production' },
    { id:'stagingToRecv',    src:'staging', dst:'receiving' },
    { id:'binToBin',         src:'all', dst:'all' }
  ];

  function findFlow(id) {
    for (var i = 0; i < FLOWS.length; i++) { if (FLOWS[i].id === id) return FLOWS[i]; }
    return FLOWS[0];
  }

  return Controller.extend("ui5.warehouse.controller.App", {
    onInit: function() {
      var that = this;

      // ── Socket.io ────────────────────────────────────────────
      this._io = window.io ? window.io({ path: "/socket.io" }) : null;
      if (this._io) {
        this._io.on("connect", function(){
          var m = that.getView().getModel();
          m.setProperty("/socketConnected", true);
          m.setProperty("/status", "Connected (" + (that._io.io.engine.transport.name || "?") + ")");
          m.setProperty("/statusMessage", "Connected to server");
          m.setProperty("/statusType", "Success");
        });
        this._io.on("disconnect", function(){
          var m = that.getView().getModel();
          m.setProperty("/socketConnected", false);
          m.setProperty("/status", "Disconnected");
          m.setProperty("/statusMessage", "Disconnected — attempting reconnection...");
          m.setProperty("/statusType", "Warning");
        });
        this._io.on("state", function(data){
          that._mergeState(data);
        });
        this._io.on("forklifts", function(forkliftsData){
          if (Array.isArray(forkliftsData)) {
            var m = that.getView().getModel();
            m.setProperty("/forklifts", forkliftsData);
            m.setProperty("/forkliftCount", forkliftsData.length);
            that._updateSelectedForkliftInfo();
          }
        });
        this._io.on("serverInfo", function(info){
          var m = that.getView().getModel();
          m.setProperty("/server", { pid: info.pid, port: info.port });
        });
        this._io.on("uiSelection", function(sel){
          try {
            var m = that.getView().getModel();
            if (sel.selectedForkliftId) m.setProperty("/selectedForkliftId", sel.selectedForkliftId);
            if (sel.selectedSourceBinId) m.setProperty("/selectedSourceBinId", sel.selectedSourceBinId);
            if (sel.selectedDestBinId) m.setProperty("/selectedDestBinId", sel.selectedDestBinId);
            that._updateSelectedForkliftInfo();
          } catch(e){}
        });
        this._io.on("uiSettings", function(s){
          var m = that.getView().getModel();
          if (typeof s.followSelected === 'boolean') m.setProperty("/followSelected", s.followSelected);
          if (typeof s.showConveyors === 'boolean') m.setProperty("/showConveyors", s.showConveyors);
        });
        this._io.on("tripAssigned", function(result){
          if (result.status === 'success') {
            MessageToast.show("Trip assigned: " + result.forkliftId);
          } else {
            MessageToast.show("Trip failed: " + result.error);
          }
        });
        this._io.on("tripCanceled", function(result){
          if (result.status === 'success') {
            MessageToast.show("Trip canceled: " + result.forkliftId);
          }
        });
        this._io.on("busySimDone", function(data){
          var m = that.getView().getModel();
          m.setProperty("/busySimActive", false);
          m.setProperty("/statusMessage", "Simulation done: " + data.waves + " waves, " + data.trips + " trips");
          m.setProperty("/statusType", "Success");
          MessageToast.show("Busy simulation completed");
        });
      }

      // Initialize extra model properties
      var m = this.getView().getModel();
      m.setProperty("/flowType", "recvToStorage");
      m.setProperty("/socketConnected", false);
      m.setProperty("/statusMessage", "Connecting...");
      m.setProperty("/statusType", "Information");
      m.setProperty("/busySimActive", false);
      m.setProperty("/binCount", 0);
      m.setProperty("/forkliftCount", 0);
      m.setProperty("/sourceCount", 0);
      m.setProperty("/destCount", 0);
      m.setProperty("/sending", false);
      m.setProperty("/sourceBins", []);
      m.setProperty("/destBins", []);
      m.setProperty("/debugOutput", "");
      m.setProperty("/conveyorOutput", "");

      this.onRefresh();

      // Load UI settings + selection
      fetchJSON("/api/ui/settings").then(function(s){
        var m = that.getView().getModel();
        if (typeof s.followSelected === 'boolean') m.setProperty("/followSelected", s.followSelected);
      }).catch(function(){});
      fetchJSON("/api/ui/selection").then(function(sel){
        var m = that.getView().getModel();
        if (sel.selectedForkliftId) m.setProperty("/selectedForkliftId", sel.selectedForkliftId);
        if (sel.selectedSourceBinId) m.setProperty("/selectedSourceBinId", sel.selectedSourceBinId);
        if (sel.selectedDestBinId) m.setProperty("/selectedDestBinId", sel.selectedDestBinId);
      }).catch(function(){});
    },

    // ── Data helpers ───────────────────────────────────────────
    _mergeState: function(data) {
      try {
        var m = this.getView().getModel();
        if (Array.isArray(data.bins)) {
          m.setProperty("/bins", data.bins);
          m.setProperty("/binCount", data.bins.length);
          this._refreshSourceDest();
        }
        if (Array.isArray(data.forklifts)) {
          m.setProperty("/forklifts", data.forklifts);
          m.setProperty("/forkliftCount", data.forklifts.length);
          var sel = m.getProperty("/selectedForkliftId");
          if (!sel && data.forklifts.length) {
            m.setProperty("/selectedForkliftId", data.forklifts[0].id);
          }
          this._updateSelectedForkliftInfo();
        }
        if (data.server) {
          m.setProperty("/server", { pid: data.server.pid, port: data.server.port });
        }
        m.setProperty("/status", "Ready");
        m.setProperty("/statusMessage", "Data received — " + (data.bins||[]).length + " bins, " + (data.forklifts||[]).length + " forklifts");
        m.setProperty("/statusType", "Success");
      } catch(e) {}
    },

    _updateSelectedForkliftInfo: function() {
      var m = this.getView().getModel();
      var id = m.getProperty("/selectedForkliftId");
      var forklifts = m.getProperty("/forklifts") || [];
      var fk = null;
      for (var i = 0; i < forklifts.length; i++) {
        if (forklifts[i].id === id) { fk = forklifts[i]; break; }
      }
      m.setProperty("/selectedForkliftStatus", fk ? fk.status : "—");
      m.setProperty("/selectedForkliftTarget", fk && fk.targetBin ? fk.targetBin : "");
    },

    _refreshSourceDest: function() {
      var m = this.getView().getModel();
      var bins = m.getProperty("/bins") || [];
      var flowId = m.getProperty("/flowType") || "recvToStorage";
      var flow = findFlow(flowId);
      var srcFilter = ZONE_FILTERS[flow.src] || ZONE_FILTERS.all;
      var dstFilter = ZONE_FILTERS[flow.dst] || ZONE_FILTERS.all;
      var srcBins = bins.filter(srcFilter);
      var dstBins = bins.filter(dstFilter);
      m.setProperty("/sourceBins", srcBins);
      m.setProperty("/destBins", dstBins);
      m.setProperty("/sourceCount", srcBins.length);
      m.setProperty("/destCount", dstBins.length);
    },

    _updateSelectedBin: function(bin) {
      var m = this.getView().getModel();
      if (bin) {
        m.setProperty("/selectedBinId", bin.id);
        m.setProperty("/selectedBinStatus", bin.status);
        m.setProperty("/selectedBinAisle", bin.aisle);
        m.setProperty("/selectedBinPosition", bin.position);
        m.setProperty("/selectedBinX", bin.x);
        m.setProperty("/selectedBinY", bin.y);
        m.setProperty("/selectedBinZ", bin.z);
      } else {
        m.setProperty("/selectedBinId", "");
      }
    },

    // ── Event handlers ─────────────────────────────────────────
    onRefresh: function() {
      var m = this.getView().getModel();
      m.setProperty("/status", "Refreshing...");
      m.setProperty("/statusMessage", "Refreshing data...");
      m.setProperty("/statusType", "Information");
      var that = this;
      Promise.all([
        fetchJSON("/api/warehouse"),
        fetchJSON("/api/health")
      ]).then(function(results){
        var data = results[0];
        var health = results[1];
        m.setProperty("/bins", Array.isArray(data.bins) ? data.bins : []);
        m.setProperty("/forklifts", Array.isArray(data.forklifts) ? data.forklifts : []);
        m.setProperty("/binCount", (data.bins||[]).length);
        m.setProperty("/forkliftCount", (data.forklifts||[]).length);
        if (!m.getProperty("/selectedForkliftId") && (data.forklifts||[]).length) {
          m.setProperty("/selectedForkliftId", data.forklifts[0].id);
        }
        m.setProperty("/server", { pid: health.pid, port: health.port });
        m.setProperty("/status", "Ready");
        m.setProperty("/statusMessage", "Ready — " + (data.bins||[]).length + " bins, " + (data.forklifts||[]).length + " forklifts");
        m.setProperty("/statusType", "Success");
        that._updateSelectedForkliftInfo();
        that._refreshSourceDest();
      }).catch(function(err){
        m.setProperty("/status", "Error: " + err.message);
        m.setProperty("/statusMessage", "Refresh failed: " + err.message);
        m.setProperty("/statusType", "Error");
        MessageToast.show("Refresh failed: " + err.message);
      });
    },

    onResync: function() {
      this.onRefresh();
      MessageToast.show("Re-syncing...");
    },

    onReconnect: function() {
      if (this._io) {
        try { this._io.close(); } catch(e){}
        this._io.connect();
        MessageToast.show("Reconnecting socket...");
      }
    },

    onForkliftChange: function(oEvent) {
      var key = oEvent.getSource().getSelectedKey();
      var m = this.getView().getModel();
      m.setProperty("/selectedForkliftId", key);
      this._updateSelectedForkliftInfo();
      fetchJSON("/api/ui/selection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selectedForkliftId: key })
      }).catch(function(){});
    },

    onForkliftListPress: function(oEvent) {
      var ctx = oEvent.getSource().getBindingContext();
      var forkliftId = ctx.getProperty("id");
      var m = this.getView().getModel();
      m.setProperty("/selectedForkliftId", forkliftId);
      this._updateSelectedForkliftInfo();
      fetchJSON("/api/ui/selection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selectedForkliftId: forkliftId })
      }).catch(function(){});
    },

    onFlowTypeChange: function(oEvent) {
      var key = oEvent.getSource().getSelectedKey();
      var m = this.getView().getModel();
      m.setProperty("/flowType", key);
      m.setProperty("/selectedSourceBinId", "");
      m.setProperty("/selectedDestBinId", "");
      this._refreshSourceDest();
    },

    onSourceChange: function(oEvent) {
      var key = oEvent.getSource().getSelectedKey();
      var m = this.getView().getModel();
      m.setProperty("/selectedSourceBinId", key);
      // Update selected bin details
      var bins = m.getProperty("/bins") || [];
      var bin = null;
      for (var i = 0; i < bins.length; i++) { if (bins[i].id === key) { bin = bins[i]; break; } }
      this._updateSelectedBin(bin);
      fetchJSON("/api/ui/selection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selectedSourceBinId: key })
      }).catch(function(){});
    },

    onDestChange: function(oEvent) {
      var key = oEvent.getSource().getSelectedKey();
      var m = this.getView().getModel();
      m.setProperty("/selectedDestBinId", key);
      fetchJSON("/api/ui/selection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selectedDestBinId: key })
      }).catch(function(){});
    },

    onExecuteFlow: function() {
      var m = this.getView().getModel();
      var forkliftId = m.getProperty("/selectedForkliftId");
      var sourceBinId = m.getProperty("/selectedSourceBinId");
      var destBinId = m.getProperty("/selectedDestBinId");

      // Auto-select idle forklift if none
      if (!forkliftId) {
        var forklifts = m.getProperty("/forklifts") || [];
        var idle = null;
        for (var i = 0; i < forklifts.length; i++) {
          if (forklifts[i].status !== 'moving') { idle = forklifts[i]; break; }
        }
        if (!idle && forklifts.length) idle = forklifts[0];
        if (!idle) { MessageToast.show("No forklifts available"); return; }
        forkliftId = idle.id;
        m.setProperty("/selectedForkliftId", forkliftId);
      }
      if (!sourceBinId || !destBinId) {
        MessageToast.show("Select source and destination bin.");
        return;
      }
      m.setProperty("/sending", true);
      m.setProperty("/statusMessage", "Sending flow...");
      m.setProperty("/statusType", "Information");
      var that = this;
      fetchJSON("/api/assignTrip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forkliftId: forkliftId, sourceBinId: sourceBinId, destBinId: destBinId })
      }).then(function(json){
        m.setProperty("/sending", false);
        if (json.status === 'success') {
          m.setProperty("/statusMessage", "✓ Flow started (" + (json.steps||'?') + " steps)");
          m.setProperty("/statusType", "Success");
          MessageToast.show("Trip assigned");
        } else {
          throw new Error(json.error || "Unknown error");
        }
      }).catch(function(err){
        m.setProperty("/sending", false);
        m.setProperty("/statusMessage", "✗ " + err.message);
        m.setProperty("/statusType", "Error");
        MessageToast.show("Flow failed: " + err.message);
      });
    },

    onCancelTrip: function() {
      var m = this.getView().getModel();
      var forkliftId = m.getProperty("/selectedForkliftId");
      if (!forkliftId) { MessageToast.show("Select a forklift."); return; }
      fetchJSON("/api/cancelTrip", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ forkliftId: forkliftId })
      }).then(function(){
        MessageToast.show("Trip canceled.");
      }).catch(function(err){
        MessageToast.show("Cancel failed: " + err.message);
      });
    },

    onDemoTrip: function() {
      var m = this.getView().getModel();
      var that = this;
      m.setProperty("/statusMessage", "Starting demo trip...");
      m.setProperty("/statusType", "Information");
      Promise.all([fetchJSON("/api/bins"), fetchJSON("/api/forklifts")]).then(function(results){
        var binsData = results[0];
        var flData = results[1];
        var fk = null, src = null, door = null;
        for (var i = 0; i < flData.length; i++) { if (flData[i].status !== 'moving') { fk = flData[i]; break; } }
        if (!fk && flData.length) fk = flData[0];
        for (var j = 0; j < binsData.length; j++) {
          var b = binsData[j];
          if (!src && ['door','receiving','production'].indexOf(b.status) === -1) src = b;
          if (!door && b.status === 'door') door = b;
        }
        if (!fk || !src || !door) { MessageToast.show("Demo failed: missing data"); return; }
        m.setProperty("/selectedForkliftId", fk.id);
        m.setProperty("/selectedSourceBinId", src.id);
        m.setProperty("/selectedDestBinId", door.id);
        that._updateSelectedForkliftInfo();
        return fetchJSON("/api/flow/sourceToDoor", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ forkliftId: fk.id, sourceBinId: src.id, doorId: door.id })
        });
      }).then(function(json){
        if (json && json.status === 'success') {
          m.setProperty("/statusMessage", "Demo trip assigned");
          m.setProperty("/statusType", "Success");
          MessageToast.show("Demo trip started");
        }
      }).catch(function(err){
        m.setProperty("/statusMessage", "Demo failed: " + err.message);
        m.setProperty("/statusType", "Error");
        MessageToast.show("Demo failed: " + err.message);
      });
    },

    onToggleBusySim: function() {
      var m = this.getView().getModel();
      var active = m.getProperty("/busySimActive");
      if (active) {
        // Stop simulation
        m.setProperty("/statusMessage", "Stopping simulation...");
        fetchJSON("/api/simulate/stop", { method: "POST" }).then(function() {
          m.setProperty("/busySimActive", false);
          m.setProperty("/statusMessage", "Simulation stopped");
          m.setProperty("/statusType", "Success");
          MessageToast.show("Simulation stopped");
        }).catch(function(err) {
          m.setProperty("/statusMessage", "Stop failed: " + err.message);
          m.setProperty("/statusType", "Error");
        });
      } else {
        // Start simulation
        m.setProperty("/statusMessage", "Starting busy simulation...");
        m.setProperty("/statusType", "Information");
        fetchJSON("/api/simulate/busy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ waves: 8, delayMs: 5000 })
        }).then(function(json) {
          if (json.status === 'already_running') {
            m.setProperty("/busySimActive", true);
            MessageToast.show("Simulation already running");
          } else {
            m.setProperty("/busySimActive", true);
            m.setProperty("/statusMessage", "Busy sim: " + json.message);
            m.setProperty("/statusType", "Success");
            MessageToast.show("Busy simulation started");
          }
        }).catch(function(err) {
          m.setProperty("/statusMessage", "Sim failed: " + err.message);
          m.setProperty("/statusType", "Error");
        });
      }
    },

    onNormalize: function() {
      var m = this.getView().getModel();
      m.setProperty("/statusMessage", "Normalizing forklifts...");
      m.setProperty("/statusType", "Information");
      fetchJSON("/api/normalizeForklifts", { method: "POST" })
        .then(function(){ MessageToast.show("Normalized to 2 forklifts"); })
        .catch(function(err){ MessageToast.show("Normalize failed: " + err.message); })
        .finally(function(){
          m.setProperty("/statusMessage", "Ready");
          m.setProperty("/statusType", "Success");
        });
    },

    onFollowToggle: function(oEvent) {
      var selected = !!oEvent.getParameter("state");
      var m = this.getView().getModel();
      m.setProperty("/followSelected", selected);
      fetchJSON("/api/ui/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ followSelected: selected })
      }).catch(function(){});
    },

    onZoomTo: function(oEvent) {
      // The area is stored in custom data.  For standard buttons we read data-area from the DOM.
      var btn = oEvent.getSource();
      var area = "";
      try {
        // Try customData aggregation first
        var cd = btn.getCustomData();
        if (cd && cd.length) {
          for (var i = 0; i < cd.length; i++) {
            if (cd[i].getKey() === "area") { area = cd[i].getValue(); break; }
          }
        }
      } catch(e){}
      // Fallback: parse from button text
      if (!area) {
        var txt = btn.getText().toLowerCase();
        var map = { overview:'overview', production:'production', assembly:'assembly', racks:'racks', hanel:'hanel', receiving:'receiving', outbound:'outbound', storage:'storage', carts:'pushcarts', golf:'golfcarts' };
        for (var k in map) { if (txt.indexOf(k) >= 0) { area = map[k]; break; } }
      }
      if (area) {
        // POST to server so 3D can pick it up (or use socket)
        fetchJSON("/api/ui/settings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ zoomTo: area })
        }).catch(function(){});
        MessageToast.show("Zoom to: " + area);
      }
    },

    // ── Conveyor controls ──────────────────────────────────────
    onConveyorReload: function() {
      fetchJSON("/api/conveyors/reload", { method: "POST" })
        .then(function(){ MessageToast.show("Conveyor config reloaded"); })
        .catch(function(err){ MessageToast.show("Reload failed: " + err.message); });
    },
    onConveyorState: function() {
      var m = this.getView().getModel();
      fetchJSON("/api/conveyors/state")
        .then(function(data){ m.setProperty("/conveyorOutput", JSON.stringify(data, null, 2)); })
        .catch(function(err){ m.setProperty("/conveyorOutput", "Error: " + err.message); });
    },
    onConveyorMetrics: function() {
      var m = this.getView().getModel();
      fetchJSON("/api/conveyors/metrics")
        .then(function(data){ m.setProperty("/conveyorOutput", JSON.stringify(data, null, 2)); })
        .catch(function(err){ m.setProperty("/conveyorOutput", "Error: " + err.message); });
    },

    // ── Debug handlers ─────────────────────────────────────────
    onDebugSummary: function() {
      var m = this.getView().getModel();
      fetchJSON("/api/debug/summary")
        .then(function(data){ m.setProperty("/debugOutput", JSON.stringify(data, null, 2)); })
        .catch(function(err){ m.setProperty("/debugOutput", "Error: " + err.message); });
    },
    onDebugRoutes: function() {
      var m = this.getView().getModel();
      fetchJSON("/api/debug/routes")
        .then(function(data){ m.setProperty("/debugOutput", JSON.stringify(data, null, 2)); })
        .catch(function(err){ m.setProperty("/debugOutput", "Error: " + err.message); });
    },
    onDebugLogs: function() {
      var m = this.getView().getModel();
      fetchJSON("/api/debug/logs")
        .then(function(data){ m.setProperty("/debugOutput", JSON.stringify(data, null, 2)); })
        .catch(function(err){ m.setProperty("/debugOutput", "Error: " + err.message); });
    },
    onDebugSocket: function() {
      var m = this.getView().getModel();
      fetchJSON("/api/debug/socket")
        .then(function(data){ m.setProperty("/debugOutput", JSON.stringify(data, null, 2)); })
        .catch(function(err){ m.setProperty("/debugOutput", "Error: " + err.message); });
    },
    onDebugProdBins: function() {
      var m = this.getView().getModel();
      fetchJSON("/api/debug/productionBinsCheck")
        .then(function(data){ m.setProperty("/debugOutput", JSON.stringify(data, null, 2)); })
        .catch(function(err){ m.setProperty("/debugOutput", "Error: " + err.message); });
    },
    onDebugForklifts: function() {
      var m = this.getView().getModel();
      fetchJSON("/api/debug/forklifts")
        .then(function(data){ m.setProperty("/debugOutput", JSON.stringify(data, null, 2)); })
        .catch(function(err){ m.setProperty("/debugOutput", "Error: " + err.message); });
    },
    onLoadZones: function() {
      var m = this.getView().getModel();
      fetchJSON("/api/zones").then(function(zones){
        m.setProperty("/zones", zones);
        m.setProperty("/debugOutput", JSON.stringify(zones, null, 2));
        MessageToast.show("Zones loaded");
      }).catch(function(err){
        MessageToast.show("Failed: " + err.message);
      });
    },

    onGenerate: function() {
      var m = this.getView().getModel();
      m.setProperty("/statusMessage", "Generating warehouse layout...");
      m.setProperty("/statusType", "Information");
      fetchJSON("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aisleCount: 3, positionsPerSide: 10, forkliftCount: 2, occupancyRate: 0.3 })
      }).then(function(result){
        MessageToast.show("Generated " + result.bins + " bins in " + result.aisles + " aisles.");
        m.setProperty("/statusMessage", "Ready");
        m.setProperty("/statusType", "Success");
      }).catch(function(err){
        MessageToast.show("Generate failed: " + err.message);
        m.setProperty("/statusMessage", "Error");
        m.setProperty("/statusType", "Error");
      });
    },

    onOpen3DScene: function() {
      window.open("http://localhost:3001/", "_blank");
    }
  });
});
