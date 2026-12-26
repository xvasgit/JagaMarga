// Entry script for "/reports/" — Unified Tabbed Workspace (Review & Mark Spots + Official Reports).

import { currentTrip, getTrip } from "../api.js";
import { mountShell } from "../components/shell.js";
import { renderSkeletonCards } from "../lib/dom.js";
import {
  clearCachedDraftReports,
  clearSavedTripSession,
  forgetTrip,
  rememberTrip,
} from "../lib/storage.js";
import { initPastReports } from "../past-reports.js";
import { initReport } from "../report.js";
import { initReview } from "../review.js";

const shell = mountShell("reports");
const btnRefreshTrip = document.getElementById("btn-refresh-trip");
const reviewEmptyEl = document.getElementById("review-empty");
const reviewContentEl = document.getElementById("review-content");
const spotsListEl = document.getElementById("spots-list");
const reportsListEl = document.getElementById("reports-list");
const reportEmptyEl = document.getElementById("report-empty");

const tabBtnReview = document.getElementById("tab-btn-review");
const tabBtnReports = document.getElementById("tab-btn-reports");
const tabPanelReview = document.getElementById("tab-panel-review");
const tabPanelReports = document.getElementById("tab-panel-reports");
const tabCountReview = document.getElementById("tab-count-review");
const tabCountReports = document.getElementById("tab-count-reports");
const flowStepReview = document.getElementById("flow-step-review");
const flowStepReports = document.getElementById("flow-step-reports");
const btnEditSpots = document.getElementById("btn-edit-spots");
const btnEmptyReview = document.getElementById("btn-empty-review");

let activeTrip = null;
let activeTab = new URLSearchParams(window.location.search).get("tab") === "reports"
  ? "reports"
  : "review";

function setTab(nextTab, { syncHistory = true } = {}) {
  activeTab = nextTab === "reports" ? "reports" : "review";
  const isReview = activeTab === "review";

  tabBtnReview.classList.toggle("is-active", isReview);
  tabBtnReview.setAttribute("aria-selected", String(isReview));
  tabPanelReview.hidden = !isReview;

  tabBtnReports.classList.toggle("is-active", !isReview);
  tabBtnReports.setAttribute("aria-selected", String(!isReview));
  tabPanelReports.hidden = isReview;

  flowStepReview.classList.toggle("is-current", isReview);
  flowStepReview.classList.toggle("is-done", !isReview);
  flowStepReports.classList.toggle("is-current", !isReview);

  if (syncHistory) {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", activeTab);
    window.history.replaceState({}, "", url);
  }

  if (isReview) {
    reviewController.invalidateMaps();
  }
}

function showWorkspaceSkeleton() {
  reviewEmptyEl.hidden = true;
  reviewContentEl.hidden = false;
  reportEmptyEl.hidden = true;
  renderSkeletonCards(spotsListEl, 2, { withMedia: true });
  renderSkeletonCards(reportsListEl, 1);
}

const pastReports = initPastReports();

async function showTripDeleted(trip, message) {
  forgetTrip(trip.id);
  clearSavedTripSession();
  activeTrip = null;
  await reviewController.render(null);
  await reportController.syncReports(null);
  reviewEmptyEl.querySelector(".empty-title").textContent = message;
  shell.updateTripBadges(0);
  shell.refreshApiHealth();
  pastReports.render();
}

async function showTrip(trip) {
  activeTrip = trip;
  tabCountReview.textContent = String(trip.spots.length);
  shell.updateTripBadges(trip.spots.length);
  await reviewController.render(trip);
  const reports = await reportController.syncReports(trip);
  tabCountReports.textContent = String(reports.length);
}

const reportController = initReport({
  onReportDeleted: async (trip, { tripDeleted }) => {
    if (tripDeleted) {
      await showTripDeleted(trip, "Deleted: the report, its spots and its photos");
      return;
    }
    await showTrip(await getTrip(trip.id));
    shell.refreshApiHealth();
  },
  onReportsChanged: async ({ markedSent, reports = [] } = {}) => {
    tabCountReports.textContent = String(reports.length);
    shell.refreshApiHealth();
    if (markedSent && activeTrip) {
      await reviewController.render(activeTrip);
    }
  },
  onStartNewTrip: () => {
    clearSavedTripSession();
    shell.startRouteLoading();
    window.location.href = "/capture/";
  },
});

const reviewController = initReview({
  onOpenReportsTab: () => setTab("reports"),
  onTripDeleted: (trip) => showTripDeleted(trip, "Deleted: the spot, its photo and its report"),
  onTripUpdated: async (trip, { invalidatedDrafts } = {}) => {
    activeTrip = trip;
    tabCountReview.textContent = String(trip.spots.length);
    shell.updateTripBadges(trip.spots.length);
    if (invalidatedDrafts && trip?.id) {
      clearCachedDraftReports(trip.id);
    }
    const reports = await reportController.syncReports(trip);
    tabCountReports.textContent = String(reports.length);
    shell.refreshApiHealth();
  },
});

async function loadSavedTrip() {
  const saved = currentTrip();
  rememberTrip(saved);
  pastReports.render(saved?.trip_id);
  if (!saved?.trip_id) {
    activeTrip = null;
    await reviewController.render(null);
    await reportController.syncReports(null);
    return;
  }
  showWorkspaceSkeleton();
  try {
    await showTrip(await getTrip(saved.trip_id));
    setTab(activeTab, { syncHistory: false });
  } catch {
    activeTrip = null;
    await reviewController.render(null);
    await reportController.syncReports(null);
  }
}

for (const btn of document.querySelectorAll("[data-workspace-tab], [data-switch-tab]")) {
  btn.addEventListener("click", () => {
    const target = btn.dataset.workspaceTab || btn.dataset.switchTab;
    setTab(target);
  });
}

btnEditSpots?.addEventListener("click", () => setTab("review"));
btnEmptyReview?.addEventListener("click", () => setTab("review"));

btnRefreshTrip.addEventListener("click", async () => {
  const saved = currentTrip();
  if (!saved?.trip_id) return;
  btnRefreshTrip.disabled = true;
  try {
    await showTrip(await getTrip(saved.trip_id));
    reviewController.setFeedback("Trip refreshed from server.", "ok");
  } catch (error) {
    reviewController.setFeedback(`Refresh failed: ${error.message}`, "err");
  } finally {
    btnRefreshTrip.disabled = false;
  }
});

window.addEventListener("pagehide", () => {
  reviewController.destroy();
});

setTab(activeTab, { syncHistory: false });
loadSavedTrip();
