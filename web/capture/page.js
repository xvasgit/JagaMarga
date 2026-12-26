// Entry script for "/capture/" — Photo Mode, Record Trip, & Try with a Sample.

import { currentTrip } from "../api.js";
import { initCapture } from "../capture.js";
import { mountShell } from "../components/shell.js";
import { setScopeChip } from "../lib/dom.js";

const shell = mountShell("capture");
const scopeEl = document.getElementById("capture-trip-scope");
const saved = currentTrip();
if (saved?.trip_id) {
  setScopeChip(scopeEl, `Active device trip #${saved.trip_id.slice(0, 8)}`);
}

const captureController = initCapture({
  onTripAnalyzed: async () => {
    shell.startRouteLoading();
    window.location.href = "/reports/?tab=review";
  },
});

window.addEventListener("beforeunload", (event) => {
  if (captureController.isRecording()) {
    event.preventDefault();
    event.returnValue = "";
  }
});

window.addEventListener("pagehide", () => {
  captureController.destroy();
});
