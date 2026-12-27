// Route controller for "/capture/" — Field Capture Studio (Native Phone Camera + Record Trip).

import { currentTrip } from "../api.js";
import { initCapture } from "../capture.js";
import { setScopeChip } from "../lib/dom.js";
import { countActionNeeded, saveTripMeta } from "../lib/storage.js";

export function mount(shell) {
  const scopeEl = document.getElementById("capture-trip-scope");
  const saved = currentTrip();
  if (saved?.trip_id) {
    setScopeChip(scopeEl, `Active device trip #${saved.trip_id.slice(0, 8)}`);
  }

  const captureController = initCapture({
    onTripAnalyzed: async (trip) => {
      if (trip?.id) {
        saveTripMeta(trip);
        setScopeChip(scopeEl, `Active device trip #${trip.id.slice(0, 8)}`);
      }
      shell.updateTripBadges(countActionNeeded(trip, []));
      shell.refreshApiHealth();
      shell.navigate("/reports/review/");
    },
  });

  return {
    canLeave: () => !captureController.isBusy(),
    destroy() {
      captureController.destroy();
    },
  };
}
