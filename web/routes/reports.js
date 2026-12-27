// Route controller for "/reports/" — My Reports Management Hub:
// - Official Reports table (click any row -> /reports/detail/?id=...)
// - Collapsible Trip Spots dropdown with compact summary rows (click any spot -> /reports/review/?spot=...)
// - Past Reports table (click any row -> /reports/detail/?id=...&trip=...)

import { currentTrip, getTrip } from "../api.js";
import { onTablePageSizeChange } from "../components/pagination.js";
import { renderSpotTree } from "../components/spot-tree.js";
import { createErrorCard, setScopeChip } from "../lib/dom.js";
import { renderReportCardsSkeleton } from "../lib/skeletons.js";
import {
  clearSavedTripSession,
  countActionNeeded,
  forgetTrip,
  rememberTrip,
  saveTripMeta,
} from "../lib/storage.js";
import {
  getSentSpotIds,
  hasUnmarkedPhotos,
  renderTripMetricsStrip,
} from "../lib/trip-helpers.js";
import { initPastReports } from "../past-reports.js";
import { initReport } from "../report.js";

export function mount(shell) {
  const ownerEl = document.getElementById("review-trip-owner");
  const summaryEl = document.getElementById("trip-summary");
  const flowReviewLinkEl = document.getElementById("hub-flow-review-link");
  const btnManual = document.getElementById("btn-hub-manual");
  const hubTopBarEl = document.getElementById("hub-top-bar");
  const btnRefresh = document.getElementById("btn-refresh-trip");
  const btnNewTrip = document.getElementById("btn-new-trip");
  const emptyEl = document.getElementById("review-empty");
  const reportsListEl = document.getElementById("reports-list");
  const reportEmptyEl = document.getElementById("report-empty");
  const reportEmptyTitleEl = document.getElementById("report-empty-title");
  const reportEmptyCtaEl = document.getElementById("report-empty-cta");
  const spotsListEl = document.getElementById("hub-spots-list");
  const spotFilterBtns = document.querySelectorAll("[data-spot-filter]");
  const tabBtns = document.querySelectorAll("[data-hub-tab]");
  const panelReportsEl = document.getElementById("tab-panel-reports");
  const panelReviewEl = document.getElementById("tab-panel-review");
  const tabReportsCountEl = document.getElementById("hub-tab-reports-count");
  const tabReviewCountEl = document.getElementById("hub-tab-review-count");
  const pastReportsSectionEl = document.getElementById("past-reports");

  const initialTabParam = new URLSearchParams(window.location.search).get("tab");
  let activeTab = initialTabParam === "review" ? "review" : "reports";
  let userSelectedTab = initialTabParam === "review" || initialTabParam === "reports";
  let destroyed = false;
  let loadedTrip = null;
  let activeSpotFilter = "all";
  let spotsPage = 1;

  function setActiveTab(nextTab, { syncQuery = false } = {}) {
    activeTab = nextTab === "review" ? "review" : "reports";
    for (const btn of tabBtns) {
      const isAct = btn.dataset.hubTab === activeTab;
      btn.classList.toggle("is-active", isAct);
      btn.setAttribute("aria-selected", String(isAct));
    }
    if (panelReportsEl) panelReportsEl.hidden = activeTab !== "reports";
    if (panelReviewEl) panelReviewEl.hidden = activeTab !== "review";
    if (pastReportsSectionEl) {
      const hasPast = pastReportsSectionEl.querySelector("#past-reports-list")?.childElementCount > 0;
      pastReportsSectionEl.hidden = !hasPast || activeTab !== "reports";
    }
    if (syncQuery) {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", activeTab);
      window.history.replaceState(window.history.state, "", url);
    }
  }

  for (const btn of tabBtns) {
    btn.addEventListener("click", () => {
      userSelectedTab = true;
      setActiveTab(btn.dataset.hubTab, { syncQuery: true });
    });
  }
  setActiveTab(activeTab);

  const pastReports = initPastReports({
    onOpenDetail: (reportId, tripId) =>
      shell.navigate(`/reports/detail/?id=${encodeURIComponent(reportId)}&trip=${encodeURIComponent(tripId)}`),
  });

  const reportController = initReport({
    onOpenDetail: (reportId) => shell.navigate(`/reports/detail/?id=${encodeURIComponent(reportId)}`),
    onReportsChanged: ({ reports = [] } = {}) => {
      if (loadedTrip) {
        renderTripSummaryAndSpots(loadedTrip);
        if (tabReportsCountEl) {
          tabReportsCountEl.textContent = String(reports.length);
          tabReportsCountEl.className = `pill ${reports.length > 0 ? "pill-ok" : "pill-neutral"}`;
        }
        shell.updateTripBadges(countActionNeeded(loadedTrip, reports));
      }
      shell.refreshApiHealth();
    },
    onStartNewTrip: () => {
      clearSavedTripSession();
      shell.navigate("/capture/");
    },
  });

  function syncReportEmptyCta(hasTrip) {
    if (reportEmptyTitleEl) {
      reportEmptyTitleEl.textContent = hasTrip ? "No reports ready yet" : "No official reports yet";
    }
    if (reportEmptyCtaEl) {
      if (hasTrip) {
        reportEmptyCtaEl.href = "/reports/review/";
        reportEmptyCtaEl.className = "btn btn-primary btn-sm";
        reportEmptyCtaEl.textContent = "Review & Confirm Spots →";
      } else {
        reportEmptyCtaEl.href = "/capture/";
        reportEmptyCtaEl.className = "btn btn-accent btn-sm";
        reportEmptyCtaEl.textContent = "Report a Pothole";
      }
    }
  }

  function renderTripSummaryAndSpots(trip) {
    syncReportEmptyCta(Boolean(trip));
    if (!trip) {
      emptyEl.hidden = false;
      summaryEl.hidden = true;
      if (hubTopBarEl) hubTopBarEl.hidden = true;
      setScopeChip(ownerEl, "No active trip on this device");
      if (btnManual) btnManual.hidden = true;
      if (btnRefresh) btnRefresh.hidden = true;
      if (btnNewTrip) btnNewTrip.hidden = true;
      if (tabReviewCountEl) {
        tabReviewCountEl.textContent = "0";
        tabReviewCountEl.className = "pill pill-neutral";
      }
      if (tabReportsCountEl) {
        tabReportsCountEl.textContent = "0";
        tabReportsCountEl.className = "pill pill-neutral";
      }
      spotsListEl.replaceChildren();
      return;
    }

    const sentSpotIds = getSentSpotIds(trip.id);
    const lockedPhotoIds = new Set(
      (trip.spots ?? []).filter((s) => sentSpotIds.has(s.id)).map((s) => s.photo_id),
    );
    const hasUnlockedPhoto = (trip.photos ?? []).some((p) => !lockedPhotoIds.has(p.id));

    emptyEl.hidden = true;
    summaryEl.hidden = false;
    if (hubTopBarEl) hubTopBarEl.hidden = false;
    setScopeChip(ownerEl, `Device trip #${trip.id.slice(0, 8)}`);
    if (btnManual) btnManual.hidden = !hasUnlockedPhoto;
    if (btnRefresh) btnRefresh.hidden = false;
    if (btnNewTrip) btnNewTrip.hidden = false;

    // Structured 4-cell Trip Metrics Strip (Waiting includes unconfirmed spots + unmarked photos)
    const { waitingCount, unmarkedCount } = renderTripMetricsStrip(summaryEl, trip, sentSpotIds);
    const totalSpotsOrPhotos = trip.spots.length + unmarkedCount;
    if (tabReviewCountEl) {
      tabReviewCountEl.textContent = String(totalSpotsOrPhotos);
      tabReviewCountEl.className = `pill ${waitingCount > 0 ? "pill-warn" : "pill-neutral"}`;
    }

    // Once all spots in the active trip are confirmed/sent and no unmarked photo remains,
    // step "2 Review & Mark" prompts for a new photo instead of reusing confirmed spots.
    const allSpotsDone = trip.spots.length > 0 && waitingCount === 0 && !hasUnmarkedPhotos(trip);
    if (flowReviewLinkEl) {
      flowReviewLinkEl.setAttribute("href", allSpotsDone ? "/capture/" : "/reports/review/");
    }

    // Compact Photo -> Spot tree (includes unmarked photos & supports live status filter!)
    spotsListEl.replaceChildren();
    if (trip.spots.length === 0 && (trip.photos?.length ?? 0) === 0) {
      const emptyBox = document.createElement("div");
      emptyBox.className = "empty-state";
      emptyBox.style.padding = "1.25rem";
      const t = document.createElement("p");
      t.className = "empty-title";
      t.textContent = "No photos in this trip yet";
      emptyBox.append(t);
      spotsListEl.appendChild(emptyBox);
      return;
    }

    spotsListEl.appendChild(
      renderSpotTree({
        trip,
        sentSpotIds,
        mode: "link",
        defaultOpenGroups: false,
        filter: activeSpotFilter,
        page: spotsPage,
        onPageChange: (nextPage) => {
          spotsPage = nextPage;
          renderTripSummaryAndSpots(trip);
        },
      }),
    );
  }

  for (const btn of spotFilterBtns) {
    btn.addEventListener("click", () => {
      activeSpotFilter = btn.dataset.spotFilter || "all";
      spotsPage = 1;
      for (const b of spotFilterBtns) {
        const isAct = b === btn;
        b.classList.toggle("is-active", isAct);
        b.setAttribute("aria-pressed", String(isAct));
      }
      if (loadedTrip) renderTripSummaryAndSpots(loadedTrip);
    });
  }

  const unsubSpotResize = onTablePageSizeChange(() => {
    if (loadedTrip) renderTripSummaryAndSpots(loadedTrip);
  });

  async function loadSavedTrip() {
    const saved = currentTrip();
    rememberTrip(saved);
    pastReports.render(saved?.trip_id);
    if (!saved?.trip_id) {
      loadedTrip = null;
      renderTripSummaryAndSpots(null);
      await reportController.syncReports(null);
      setActiveTab(activeTab);
      return;
    }

    emptyEl.hidden = true;
    if (hubTopBarEl) hubTopBarEl.hidden = false;
    reportEmptyEl.hidden = true;
    renderReportCardsSkeleton(reportsListEl, 1);

    try {
      const trip = await getTrip(saved.trip_id);
      if (destroyed) return;
      loadedTrip = trip;
      saveTripMeta(trip);
      renderTripSummaryAndSpots(trip);
      const reports = await reportController.syncReports(trip);
      if (destroyed) return;
      if (tabReportsCountEl) {
        tabReportsCountEl.textContent = String(reports.length);
        tabReportsCountEl.className = `pill ${reports.length > 0 ? "pill-ok" : "pill-neutral"}`;
      }
      // Smart default: if user didn't pick a tab explicitly, show Official Reports when ready,
      // or Review & Spots when there are still unconfirmed spots and 0 reports.
      if (!userSelectedTab) {
        setActiveTab(reports.length > 0 ? "reports" : "review");
      } else {
        setActiveTab(activeTab);
      }
      shell.updateTripBadges(countActionNeeded(trip, reports));
    } catch (error) {
      if (destroyed) return;
      if (error?.status === 404) {
        forgetTrip(saved.trip_id);
        clearSavedTripSession();
        shell.updateTripBadges(0);
        pastReports.render(null);
        loadedTrip = null;
        renderTripSummaryAndSpots(null);
        await reportController.syncReports(null);
        return;
      }
      loadedTrip = null;
      emptyEl.hidden = true;
      if (hubTopBarEl) hubTopBarEl.hidden = false;
      summaryEl.hidden = true;
      reportEmptyEl.hidden = true;
      if (btnRefresh) btnRefresh.hidden = false;
      if (btnNewTrip) btnNewTrip.hidden = false;
      setScopeChip(ownerEl, "Connection error");
      setActiveTab("reports");
      reportsListEl.replaceChildren(
        createErrorCard({
          title: "Could not load your active trip",
          message: error.message || "Check your internet connection or try again in a moment.",
          retryLabel: "Try Again",
          onRetry: loadSavedTrip,
        }),
      );
      spotsListEl.replaceChildren();
    }
  }

  btnRefresh?.addEventListener("click", async () => {
    btnRefresh.disabled = true;
    try {
      await loadSavedTrip();
    } finally {
      if (!destroyed) btnRefresh.disabled = false;
    }
  });

  loadSavedTrip();

  return {
    destroy() {
      destroyed = true;
      unsubSpotResize();
      reportController.destroy?.();
      pastReports.destroy?.();
    },
  };
}
