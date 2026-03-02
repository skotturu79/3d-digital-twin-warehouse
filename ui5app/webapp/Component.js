sap.ui.define([
  "sap/ui/core/UIComponent",
  "sap/ui/model/json/JSONModel"
], function(UIComponent, JSONModel) {
  "use strict";
  return UIComponent.extend("ui5.warehouse.Component", {
    metadata: {
      manifest: "json"
    },
    init: function() {
      UIComponent.prototype.init.apply(this, arguments);
      var oModel = new JSONModel({
        status: "Loading...",
        server: { pid: null, port: null },
        bins: [],
        forklifts: [],
        selectedForkliftId: "",
        selectedSourceBinId: "",
        selectedDestBinId: "",
        doors: [],
        receiving: []
      });
      // Allow large collections (bins can be 500+)
      oModel.setSizeLimit(5000);
      this.setModel(oModel);
    }
  });
});
