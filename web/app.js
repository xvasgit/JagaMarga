// Main application router and state coordinator for Capture, Review, Report, and Public Map.
// All backend calls go strictly through ./api.js.

import { currentTrip, getMap, getTrip } from "./api.js";
import { initCapture } from "./capture.js";
import { clearCachedDraftReports, clearSavedTripSession } from "./lib/storage.js";
import { initPublicMap } from "./map.js";
import { initReport } from "./report.js";
import { initReview } from "./review.js";

const VIEWS = ["capture", "review", "report", "map"];

const state = {
  activeView: "capture",
  trip: null,
};

const apiStatusEl = document.getElementById("api-status");
const httpsBannerEl = document.getElementById("https-banner");
const reviewBadges = document.querySelectorAll(".review-badge");
const btnRefreshTrip = document.getElementById("btn-refresh-trip");

function checkSecureContext() {
  const isLocal =
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1" ||
    location.hostname === "[::1]";
  if (!window.isSecureContext && !isLocal) {
    httpsBannerEl.hidden = false;
  }
}

async function checkApiHealth() {
  try {
    const spots = await getMap();
    apiStatusEl.textContent = `API ready (${spots.length} on map)`;
    apiStatusEl.className = "pill pill-ok";
  } catch (error) {
    apiStatusEl.textContent = "API offline";
    apiStatusEl.className = "pill pill-err";
    apiStatusEl.title = error.message;
  }
}

function updateReviewBadges(trip) {
  const count = trip ? trip.spots.length : 0;
  for (const badge of reviewBadges) {
    badge.hidden = !trip;
    badge.textContent = String(count);
  }
}

const publicMapController = initPublicMap();

const reportController = initReport({
  onReportsChanged: () => {
    checkApiHealth();
  },
  onStartNewTrip: async () => {
    clearSavedTripSession();
    state.trip = null;
    updateReviewBadges(null);
    await reviewController.render(null);
    await reportController.syncReports(null);
    setView("capture");
  },
});

const reviewController = initReview({
  onTripUpdated: (trip, { invalidatedDrafts } = {}) => {
    state.trip = trip;
    updateReviewBadges(trip);
    if (invalidatedDrafts && trip?.id) {
      clearCachedDraftReports(trip.id);
    }
    checkApiHealth();
  },
  onProceedToReport: () => {
    setView("report");
  },
});

const captureController = initCapture({
  onTripAnalyzed: async (trip) => {
    state.trip = trip;
    updateReviewBadges(trip);
    await reviewController.render(trip);
    setView("review");
  },
});

async function setView(viewName) {
  if (!VIEWS.includes(viewName)) return;
  if (captureController.isRecording() && viewName !== "capture") {
    return;
  }

  state.activeView = viewName;

  if (viewName !== "capture") {
    captureController.stopCamera();
  }

  for (const name of VIEWS) {
    const section = document.getElementById(`view-${name}`);
    const active = name === viewName;
    section.hidden = !active;
    section.classList.toggle("is-active", active);
  }

  for (const navBtn of document.querySelectorAll("[data-view-target]")) {
    if (!navBtn.classList.contains("nav-link") && !navBtn.classList.contains("mobile-nav-btn")) {
      continue;
    }
    const active = navBtn.dataset.viewTarget === viewName;
    navBtn.classList.toggle("is-active", active);
    if (active) {
      navBtn.setAttribute("aria-current", "page");
    } else {
      navBtn.removeAttribute("aria-current");
    }
  }

  if (viewName === "review") {
    reviewController.invalidateMaps();
  } else if (viewName === "report") {
    await reportController.syncReports(state.trip);
  } else if (viewName === "map") {
    await publicMapController.load();
  }
}

async function restoreSavedTrip() {
  const saved = currentTrip();
  if (!saved?.trip_id) return;
  try {
    const trip = await getTrip(saved.trip_id);
    state.trip = trip;
    updateReviewBadges(trip);
    await reviewController.render(trip);
  } catch {
    // Saved trip may no longer exist if local DB was reset.
  }
}

document.addEventListener("click", (event) => {
  const targetBtn = event.target.closest("[data-view-target]");
  if (targetBtn) {
    setView(targetBtn.dataset.viewTarget);
  }
});

btnRefreshTrip.addEventListener("click", async () => {
  const saved = currentTrip();
  if (!saved?.trip_id) return;
  btnRefreshTrip.disabled = true;
  try {
    const trip = await getTrip(saved.trip_id);
    state.trip = trip;
    updateReviewBadges(trip);
    await reviewController.render(trip);
    reviewController.setFeedback("Trip refreshed from server.", "ok");
  } catch (error) {
    reviewController.setFeedback(`Refresh failed: ${error.message}`, "err");
  } finally {
    btnRefreshTrip.disabled = false;
  }
});

window.addEventListener("beforeunload", () => {
  captureController.destroy();
  reviewController.destroy();
});

checkSecureContext();
checkApiHealth();
restoreSavedTrip();
