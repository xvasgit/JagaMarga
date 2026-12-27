// Route controller for "/" — Road Damage Map Dashboard.

import { initPublicMap } from "../map.js";

export function mount() {
  const kpiEls = {
    total: document.getElementById("kpi-total"),
    severe: document.getElementById("kpi-severe"),
    moderate: document.getElementById("kpi-moderate"),
    minor: document.getElementById("kpi-minor"),
  };

  for (const el of Object.values(kpiEls)) {
    if (el) el.innerHTML = '<span class="skeleton skeleton-kpi" aria-hidden="true"></span>';
  }

  const mapController = initPublicMap({
    onSpotsLoaded: (spots) => {
      if (kpiEls.total) kpiEls.total.textContent = String(spots.length);
      if (kpiEls.severe) {
        kpiEls.severe.textContent = String(spots.filter((s) => s.severity === "severe").length);
      }
      if (kpiEls.moderate) {
        kpiEls.moderate.textContent = String(spots.filter((s) => s.severity === "moderate").length);
      }
      if (kpiEls.minor) {
        kpiEls.minor.textContent = String(spots.filter((s) => s.severity === "minor").length);
      }
    },
  });

  mapController.load();

  return {
    destroy() {
      mapController.destroy?.();
    },
  };
}
