// Review view controller: orchestrates SpotCard list, ManualMarker studio,
// Retry Analysis (for failed trips), and readiness check before Report.

import { addSpot, analyze, patchSpot, photoUrl, waitForAnalysis } from "./api.js";
import { createManualMarker } from "./components/manual-marker.js";
import { createSpotCard, isUnconfirmedMark, UNCONFIRMED_MARK } from "./components/spot-card.js";
import { setStatusStrip } from "./lib/dom.js";

export function initReview({ onTripUpdated, onProceedToReport }) {
  const emptyEl = document.getElementById("review-empty");
  const contentEl = document.getElementById("review-content");
  const btnOpenManual = document.getElementById("btn-open-manual");
  const btnRetryAnalysis = document.getElementById("btn-retry-analysis");
  const btnRefresh = document.getElementById("btn-refresh-trip");
  const summaryEl = document.getElementById("trip-summary");
  const feedbackEl = document.getElementById("review-feedback");
  const spotsListEl = document.getElementById("spots-list");
  const readinessEl = document.getElementById("review-readiness-summary");
  const btnGoReport = document.getElementById("btn-go-report");

  let currentTrip = null;
  let objectUrls = [];
  let leafletMaps = [];

  const setFeedback = (msg, tone = "neutral") => setStatusStrip(feedbackEl, msg, tone);

  function cleanupRenderResources() {
    for (const map of leafletMaps) map.remove();
    leafletMaps = [];
    for (const url of objectUrls) URL.revokeObjectURL(url);
    objectUrls = [];
  }

  const manualMarker = createManualMarker({
    onSubmitSpot: async (spotPayload) => {
      if (!currentTrip) return;
      setFeedback("Checking the marked area with AI...");
      const created = await addSpot(currentTrip.id, spotPayload);
      currentTrip.spots.push(created);
      if (isUnconfirmedMark(created)) setFeedback(UNCONFIRMED_MARK, "warn");
      else setFeedback("Pothole spot added and confirmed.", "ok");
      await render(currentTrip);
      onTripUpdated(currentTrip, { invalidatedDrafts: true });
    },
    onError: (msg) => setFeedback(msg, "err"),
  });

  async function applySpotPatch(spot, changes, successMsg) {
    setFeedback("Saving changes...");
    try {
      const updated = await patchSpot(spot.id, changes);
      const idx = currentTrip.spots.findIndex((s) => s.id === spot.id);
      if (idx !== -1) currentTrip.spots[idx] = updated;
      setFeedback(successMsg, "ok");
      await render(currentTrip);
      onTripUpdated(currentTrip, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Update failed: ${error.message}`, "err");
    }
  }

  async function retryFailedAnalysis() {
    if (!currentTrip || currentTrip.status !== "failed") return;
    btnRetryAnalysis.disabled = true;
    setFeedback("Retrying automatic pothole detection...");
    try {
      await analyze(currentTrip.id, []);
      const refreshed = await waitForAnalysis(currentTrip.id, 1000);
      setFeedback(
        refreshed.status === "ready"
          ? `Retry complete: ${refreshed.spots.length} spot(s) detected.`
          : "Analysis failed again. You can still mark potholes manually.",
        refreshed.status === "ready" ? "ok" : "warn",
      );
      await render(refreshed);
      onTripUpdated(refreshed, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Retry failed: ${error.message}`, "err");
    } finally {
      btnRetryAnalysis.disabled = false;
    }
  }

  function updateReadiness(trip) {
    const confirmed = trip.spots.filter((s) => s.status === "confirmed");
    const blocking = confirmed.filter((s) => !(s.authority && s.authority.id));
    if (confirmed.length === 0) {
      readinessEl.textContent =
        "Confirm at least 1 spot (or mark a pothole manually) to generate reports.";
      btnGoReport.disabled = true;
    } else if (blocking.length > 0) {
      readinessEl.textContent = `${blocking.length} confirmed spot(s) still need a map pin or an answered road question.`;
      btnGoReport.disabled = true;
    } else {
      readinessEl.textContent = `Ready: ${confirmed.length} confirmed spot(s) with matched road authority.`;
      btnGoReport.disabled = false;
    }
  }

  async function render(trip) {
    cleanupRenderResources();
    currentTrip = trip;

    if (!trip) {
      emptyEl.hidden = false;
      contentEl.hidden = true;
      btnOpenManual.hidden = true;
      btnRetryAnalysis.hidden = true;
      btnRefresh.hidden = true;
      manualMarker.close();
      return;
    }

    emptyEl.hidden = true;
    contentEl.hidden = false;
    btnOpenManual.hidden = trip.photos.length === 0;
    btnRetryAnalysis.hidden = trip.status !== "failed";
    btnRefresh.hidden = false;

    summaryEl.replaceChildren();
    const statusPill = document.createElement("span");
    statusPill.className = `pill ${trip.status === "ready" ? "pill-ok" : "pill-warn"}`;
    statusPill.textContent = `Trip ${trip.status}`;

    const modePill = document.createElement("span");
    modePill.className = "pill pill-neutral";
    modePill.textContent = trip.mode === "video" ? "Record Trip" : "Photo Mode";

    const info = document.createElement("span");
    info.textContent = `${trip.photos.length} photo(s) • ${trip.spots.length} spot(s)`;
    summaryEl.append(statusPill, modePill, info);

    spotsListEl.replaceChildren();

    if (trip.spots.length === 0) {
      const emptyCard = document.createElement("div");
      emptyCard.className = "card empty-state";
      const heading = document.createElement("p");
      heading.className = "empty-title";
      heading.textContent =
        trip.status === "failed"
          ? "Automatic analysis failed"
          : "No potholes detected automatically";
      const desc = document.createElement("p");
      desc.className = "card-desc";
      desc.textContent =
        "Small or distant potholes can be missed by the model. Tap below to mark the pothole directly on your photo.";

      const btns = document.createElement("div");
      btns.className = "action-row";

      const markBtn = document.createElement("button");
      markBtn.type = "button";
      markBtn.className = "btn btn-accent";
      markBtn.textContent = "Mark Pothole Manually";
      markBtn.addEventListener("click", () => manualMarker.open(trip.photos));
      btns.appendChild(markBtn);

      if (trip.status === "failed") {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "btn btn-secondary";
        retryBtn.textContent = "Retry Analysis";
        retryBtn.addEventListener("click", retryFailedAnalysis);
        btns.appendChild(retryBtn);
      }

      emptyCard.append(heading, desc, btns);
      spotsListEl.appendChild(emptyCard);

      if (!manualMarker.isOpen() && trip.photos.length > 0) {
        await manualMarker.open(trip.photos);
      }
    } else {
      const photoUrlCache = new Map();
      for (const spot of trip.spots) {
        if (!photoUrlCache.has(spot.photo_id)) {
          try {
            const url = await photoUrl(spot.photo_id);
            objectUrls.push(url);
            photoUrlCache.set(spot.photo_id, url);
          } catch {
            photoUrlCache.set(spot.photo_id, null);
          }
        }
      }

      for (const [index, spot] of trip.spots.entries()) {
        const card = createSpotCard({
          spot,
          index,
          loadedPhotoUrl: photoUrlCache.get(spot.photo_id),
          registerMap: (map) => leafletMaps.push(map),
          onPatch: applySpotPatch,
          onWarn: (msg) => setFeedback(msg, "warn"),
        });
        spotsListEl.appendChild(card);
      }
    }

    updateReadiness(trip);
  }

  btnOpenManual.addEventListener("click", () => {
    if (currentTrip) manualMarker.open(currentTrip.photos);
  });
  btnRetryAnalysis.addEventListener("click", retryFailedAnalysis);
  btnGoReport.addEventListener("click", onProceedToReport);

  return {
    render,
    setFeedback,
    invalidateMaps() {
      setTimeout(() => {
        for (const map of leafletMaps) map.invalidateSize();
      }, 100);
    },
    destroy() {
      cleanupRenderResources();
      manualMarker.destroy();
    },
  };
}
