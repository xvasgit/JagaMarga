// Entry script for "/" — Road-Map Dashboard with KPI skeleton loading.

import { mountShell } from "./components/shell.js";
import { initPublicMap } from "./map.js";

const kpiEls = {
  total: document.getElementById("kpi-total"),
  severe: document.getElementById("kpi-severe"),
  moderate: document.getElementById("kpi-moderate"),
  minor: document.getElementById("kpi-minor"),
};

function showKpiSkeletons() {
  for (const el of Object.values(kpiEls)) {
    el.innerHTML = '<span class="skeleton skeleton-kpi" aria-hidden="true"></span>';
  }
}

mountShell("map");
showKpiSkeletons();

const mapController = initPublicMap({
  onSpotsLoaded: (spots) => {
    kpiEls.total.textContent = String(spots.length);
    kpiEls.severe.textContent = String(spots.filter((s) => s.severity === "severe").length);
    kpiEls.moderate.textContent = String(spots.filter((s) => s.severity === "moderate").length);
    kpiEls.minor.textContent = String(spots.filter((s) => s.severity === "minor").length);
  },
});

mapController.load();
