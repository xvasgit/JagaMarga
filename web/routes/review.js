// Route controller for "/reports/review/" — dedicated Spot Review & Manual Marking page.
// Reached automatically right after AI finishes analyzing, or when tapping any spot from My Reports.

import { currentTrip, getTrip } from "../api.js";
import { createErrorCard } from "../lib/dom.js";
import { renderSpotCardsSkeleton } from "../lib/skeletons.js";
import {
  clearCachedDraftReports,
  clearSavedTripSession,
  countActionNeeded,
  forgetTrip,
  loadCachedReports,
  rememberTrip,
  saveTripMeta,
} from "../lib/storage.js";
import {
  countTripSpotBuckets,
  getSentSpotIds,
  hasUnmarkedPhotos,
} from "../lib/trip-helpers.js";
import { initReview } from "../review.js";

export function mount(shell) {
  const btnRefreshTrip = document.getElementById("btn-refresh-trip");
  const reviewEmptyEl = document.getElementById("review-empty");
  const reviewContentEl = document.getElementById("review-content");
  const spotsListEl = document.getElementById("spots-list");

  const params = new URLSearchParams(window.location.search);
  const initialSpotId = params.get("spot");
  const initialPhotoId = params.get("photo");
  const openManualParam = params.get("manual") === "1";
  const editModeParam = params.get("edit") === "1";

  let destroyed = false;

  const reviewController = initReview({
    initialSpotId,
    initialPhotoId,
    openManualOnLoad: openManualParam,
    onOpenReportsTab: () => shell.navigate("/reports/"),
    onTripDeleted: async (trip) => {
      forgetTrip(trip.id);
      clearSavedTripSession();
      if (destroyed) return;
      await reviewController.render(null);
      const emptyTitle = reviewEmptyEl?.querySelector(".empty-title");
      if (emptyTitle) emptyTitle.textContent = "Deleted: the spot, its photo and its report";
      shell.updateTripBadges(0);
      shell.refreshApiHealth();
    },
    onTripUpdated: async (trip, { invalidatedDrafts } = {}) => {
      if (destroyed) return;
      saveTripMeta(trip);
      if (invalidatedDrafts && trip?.id) {
        clearCachedDraftReports(trip.id);
      }
      shell.updateTripBadges(countActionNeeded(trip, loadCachedReports(trip.id)));
      shell.refreshApiHealth();
    },
  });

  async function loadSavedTrip() {
    const saved = currentTrip();
    rememberTrip(saved);
    if (!saved?.trip_id) {
      await reviewController.render(null);
      return;
    }
    reviewEmptyEl.hidden = true;
    reviewContentEl.hidden = false;
    renderSpotCardsSkeleton(spotsListEl, 1);
    try {
      const trip = await getTrip(saved.trip_id);
      if (destroyed) return;
      saveTripMeta(trip);
      const cachedReports = loadCachedReports(trip.id);
      shell.updateTripBadges(countActionNeeded(trip, cachedReports));

      // If arriving generically at Step 2 (/reports/review/ without ?spot= or ?manual=1)
      // after all spots in this trip are already confirmed/sent and no photo is left unmarked,
      // ask for a new photo instead.
      const sentSpotIds = getSentSpotIds(trip.id);
      const { waitingCount } = countTripSpotBuckets(trip, sentSpotIds);
      if (
        !initialSpotId &&
        !openManualParam &&
        !editModeParam &&
        trip.spots.length > 0 &&
        waitingCount === 0 &&
        !hasUnmarkedPhotos(trip)
      ) {
        await reviewController.render(null);
        const titleEl = reviewEmptyEl?.querySelector(".empty-title");
        const descEl = reviewEmptyEl?.querySelector(".card-desc");
        if (titleEl) titleEl.textContent = "All spots in your last photo are already confirmed";
        if (descEl) {
          descEl.textContent =
            "Take or upload a new road photo to mark and review new potholes, or check your reports in My Reports.";
        }
        return;
      }

      await reviewController.render(trip);
    } catch (error) {
      if (destroyed) return;
      if (error?.status === 404) {
        forgetTrip(saved.trip_id);
        clearSavedTripSession();
        shell.updateTripBadges(0);
        await reviewController.render(null);
        return;
      }
      reviewEmptyEl.hidden = true;
      reviewContentEl.hidden = false;
      if (btnRefreshTrip) btnRefreshTrip.hidden = false;
      spotsListEl.replaceChildren(
        createErrorCard({
          title: "Could not load trip for review",
          message: error.message || "Check your internet connection or try again in a moment.",
          retryLabel: "Try Again",
          onRetry: loadSavedTrip,
          secondaryHref: "/reports/",
          secondaryLabel: "Back to My Reports",
        }),
      );
    }
  }

  btnRefreshTrip?.addEventListener("click", async () => {
    const saved = currentTrip();
    if (!saved?.trip_id) return;
    btnRefreshTrip.disabled = true;
    try {
      const trip = await getTrip(saved.trip_id);
      if (destroyed) return;
      await reviewController.render(trip);
      reviewController.setFeedback("Trip refreshed from server.", "ok");
    } catch (error) {
      if (!destroyed) reviewController.setFeedback(`Refresh failed: ${error.message}`, "err");
    } finally {
      if (!destroyed) btnRefreshTrip.disabled = false;
    }
  });

  loadSavedTrip();

  return {
    destroy() {
      destroyed = true;
      reviewController.destroy();
    },
  };
}
