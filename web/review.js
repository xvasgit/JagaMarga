// Review panel inside the unified My Reports workspace: orchestrates SpotCard list
// (Pending review, Confirmed (editable), Dismissed, Sent (locked)), ManualMarker, and Retry Analysis.

import {
  addSpot,
  analyze,
  deleteSpot,
  getTrip,
  patchSpot,
  photoUrl,
  waitForAnalysis,
} from "./api.js";
import { createManualMarker } from "./components/manual-marker.js";
import { createSpotCard, isUnconfirmedMark, UNCONFIRMED_MARK } from "./components/spot-card.js";
import { setScopeChip, setStatusStrip } from "./lib/dom.js";
import { loadCachedReports } from "./lib/storage.js";

export function initReview({ onTripUpdated, onTripDeleted, onOpenReportsTab }) {
  const emptyEl = document.getElementById("review-empty");
  const contentEl = document.getElementById("review-content");
  const btnOpenManual = document.getElementById("btn-open-manual");
  const btnProceedReports = document.getElementById("btn-proceed-reports");
  const btnRetryAnalysis = document.getElementById("btn-retry-analysis");
  const btnRefresh = document.getElementById("btn-refresh-trip");
  const btnNewTrip = document.getElementById("btn-new-trip");
  const summaryEl = document.getElementById("trip-summary");
  const ownerEl = document.getElementById("review-trip-owner");
  const feedbackEl = document.getElementById("review-feedback");
  const spotsListEl = document.getElementById("spots-list");
  const readinessEl = document.getElementById("review-readiness-summary");

  let currentTrip = null;
  let objectUrls = [];
  let leafletMaps = [];

  const setFeedback = (msg, tone = "neutral", opts) => setStatusStrip(feedbackEl, msg, tone, opts);

  function cleanupRenderResources() {
    for (const map of leafletMaps) map.remove();
    leafletMaps = [];
    for (const url of objectUrls) URL.revokeObjectURL(url);
    objectUrls = [];
  }

  function getSentSpotIds(tripId) {
    const cached = loadCachedReports(tripId);
    const ids = new Set();
    for (const report of cached) {
      if (report.status === "sent" && Array.isArray(report.spot_ids)) {
        for (const id of report.spot_ids) ids.add(id);
      }
    }
    return ids;
  }

  const manualMarker = createManualMarker({
    onSubmitSpot: async (spotPayload) => {
      if (!currentTrip) return;
      setFeedback("Checking the marked area with AI…", "neutral", { loading: true });
      const created = await addSpot(currentTrip.id, spotPayload);
      currentTrip.spots.push(created);
      if (isUnconfirmedMark(created)) setFeedback(UNCONFIRMED_MARK, "warn");
      else setFeedback("Pothole spot added as Confirmed (Editable).", "ok");
      await render(currentTrip);
      await onTripUpdated(currentTrip, { invalidatedDrafts: true });
    },
    onError: (msg) => setFeedback(msg, "err"),
  });

  async function applySpotPatch(spot, changes, successMsg) {
    setFeedback("Saving changes…", "neutral", { loading: true });
    try {
      const updated = await patchSpot(spot.id, changes);
      const idx = currentTrip.spots.findIndex((s) => s.id === spot.id);
      if (idx !== -1) currentTrip.spots[idx] = updated;
      setFeedback(successMsg, "ok");
      await render(currentTrip);
      await onTripUpdated(currentTrip, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Update failed: ${error.message}`, "err");
    }
  }

  async function removeSpot(spot, index) {
    const question = `Delete spot #${index + 1}, its photo and its draft report? This cannot be undone.`;
    if (!window.confirm(question)) return;
    setFeedback("Deleting spot…", "neutral", { loading: true });
    try {
      const { trip_deleted: tripDeleted } = await deleteSpot(spot.id);
      if (tripDeleted) {
        await onTripDeleted(currentTrip);
        return;
      }
      const updated = await getTrip(currentTrip.id);
      setFeedback(`Spot #${index + 1} and its draft report were deleted.`, "ok");
      await render(updated);
      await onTripUpdated(updated, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Could not delete the spot: ${error.message}`, "err");
    }
  }

  async function retryFailedAnalysis() {
    if (!currentTrip || currentTrip.status !== "failed") return;
    btnRetryAnalysis.disabled = true;
    setFeedback("Retrying automatic pothole detection…", "neutral", { loading: true });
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
      await onTripUpdated(refreshed, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Retry failed: ${error.message}`, "err");
    } finally {
      btnRetryAnalysis.disabled = false;
    }
  }

  function updateSummaryAndReadiness(trip, sentSpotIds) {
    const pendingCount = trip.spots.filter((s) => s.status === "pending").length;
    const confirmedEditable = trip.spots.filter(
      (s) => s.status === "confirmed" && !sentSpotIds.has(s.id),
    );
    const sentLockedCount = trip.spots.filter((s) => sentSpotIds.has(s.id)).length;
    const blocking = confirmedEditable.filter((s) => !(s.authority && s.authority.id));

    summaryEl.replaceChildren();
    const statusPill = document.createElement("span");
    statusPill.className = `pill ${trip.status === "ready" ? "pill-ok" : "pill-warn"}`;
    statusPill.textContent = trip.mode === "video" ? "Record Trip" : "Photo Mode";

    const pendingPill = document.createElement("span");
    pendingPill.className = "pill pill-warn";
    pendingPill.textContent = `${pendingCount} pending`;

    const editablePill = document.createElement("span");
    editablePill.className = "pill pill-ok";
    editablePill.textContent = `${confirmedEditable.length} confirmed (editable)`;

    summaryEl.append(statusPill, pendingPill, editablePill);

    if (sentLockedCount > 0) {
      const sentPill = document.createElement("span");
      sentPill.className = "pill pill-info";
      sentPill.textContent = `${sentLockedCount} sent (locked)`;
      summaryEl.appendChild(sentPill);
    }

    const hasReadyOrSent =
      (confirmedEditable.length > 0 && blocking.length === 0) || sentLockedCount > 0;
    if (btnProceedReports) btnProceedReports.hidden = !hasReadyOrSent;

    if (confirmedEditable.length === 0 && sentLockedCount === 0) {
      readinessEl.textContent = "Confirm at least 1 spot or mark a pothole manually.";
    } else if (blocking.length > 0) {
      readinessEl.textContent = `${blocking.length} confirmed spot(s) still need a map pin or road answer.`;
    } else if (confirmedEditable.length > 0) {
      readinessEl.textContent = `${confirmedEditable.length} confirmed spot(s) ready for Official Reports.`;
    } else {
      readinessEl.textContent = "All confirmed spots have been marked as sent.";
    }
  }

  async function render(trip) {
    cleanupRenderResources();
    currentTrip = trip;

    if (!trip) {
      emptyEl.hidden = false;
      contentEl.hidden = true;
      summaryEl.hidden = true;
      setScopeChip(ownerEl, "No active trip on this device");
      btnOpenManual.hidden = true;
      if (btnProceedReports) btnProceedReports.hidden = true;
      btnRetryAnalysis.hidden = true;
      btnRefresh.hidden = true;
      btnNewTrip.hidden = true;
      manualMarker.close();
      return;
    }

    emptyEl.hidden = true;
    contentEl.hidden = false;
    summaryEl.hidden = false;
    setScopeChip(ownerEl, `Device trip #${trip.id.slice(0, 8)}`);
    btnOpenManual.hidden = trip.photos.length === 0;
    btnRetryAnalysis.hidden = trip.status !== "failed";
    btnRefresh.hidden = false;
    btnNewTrip.hidden = false;

    const sentSpotIds = getSentSpotIds(trip.id);
    updateSummaryAndReadiness(trip, sentSpotIds);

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
          isLocked: sentSpotIds.has(spot.id),
          registerMap: (map) => leafletMaps.push(map),
          onPatch: applySpotPatch,
          onRemove: removeSpot,
          onWarn: (msg) => setFeedback(msg, "warn"),
        });
        spotsListEl.appendChild(card);
      }
    }
  }

  btnOpenManual.addEventListener("click", () => {
    if (currentTrip) manualMarker.open(currentTrip.photos);
  });
  btnProceedReports?.addEventListener("click", () => onOpenReportsTab?.());
  btnRetryAnalysis.addEventListener("click", retryFailedAnalysis);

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
