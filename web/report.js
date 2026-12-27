// Official Reports list controller on "/reports/":
// Builds draft reports for confirmed spots and renders a clean clickable table.
// Clicking any report row navigates to the dedicated Report Detail page (/reports/detail/?id=...).

import { createReports } from "./api.js";
import {
  createPaginationBar,
  onTablePageSizeChange,
  paginateItems,
} from "./components/pagination.js";
import { CERTAINTY_LABELS, setStatusStrip } from "./lib/dom.js";
import { loadCachedReports, saveCachedReports } from "./lib/storage.js";

export function initReport({ onOpenDetail, onReportsChanged, onStartNewTrip }) {
  const feedbackEl = document.getElementById("report-feedback");
  const emptyEl = document.getElementById("report-empty");
  const emptyReasonEl = document.getElementById("report-empty-reason");
  const listEl = document.getElementById("reports-list");
  const btnRebuild = document.getElementById("btn-rebuild-reports");
  const btnNewTrip = document.getElementById("btn-new-trip");
  const filterBtns = document.querySelectorAll("[data-report-filter]");

  let currentTrip = null;
  let reports = [];
  let activeFilter = "all";
  let currentPage = 1;

  const setFeedback = (msg, tone = "neutral") => setStatusStrip(feedbackEl, msg, tone);

  function renderList() {
    listEl.replaceChildren();
    if (reports.length === 0) {
      emptyEl.hidden = false;
      return;
    }
    emptyEl.hidden = true;

    const filtered = reports.filter((r) => {
      if (activeFilter === "draft") return r.status !== "sent";
      if (activeFilter === "sent") return r.status === "sent";
      return true;
    });

    const tableWrap = document.createElement("div");
    tableWrap.className = "manage-table-wrap";

    const head = document.createElement("div");
    head.className = "manage-table-head is-reports";
    head.innerHTML =
      "<span>Road Authority</span><span>Spots</span><span>Channel</span><span>Status</span><span style='text-align:right'>Detail</span>";

    const rowsEl = document.createElement("div");
    rowsEl.className = "manage-table-rows";

    if (filtered.length === 0) {
      const emptyRow = document.createElement("div");
      emptyRow.className = "empty-state";
      emptyRow.style.padding = "1.25rem";
      const p = document.createElement("p");
      p.className = "card-desc";
      p.style.margin = "0";
      p.textContent = `No ${activeFilter} reports in this trip.`;
      emptyRow.appendChild(p);
      rowsEl.appendChild(emptyRow);
      tableWrap.append(head, rowsEl);
      listEl.appendChild(tableWrap);
      return;
    }

    const paged = paginateItems(filtered, currentPage);
    currentPage = paged.page;

    for (const report of paged.slice) {
      const primaryChannel = report.channels?.[0]?.name ?? report.channel_id ?? "SP4N-LAPOR";
      const spotCount = report.spot_ids.length;
      const detailUrl = `/reports/detail/?id=${encodeURIComponent(report.id)}`;

      const row = document.createElement("a");
      row.href = detailUrl;
      row.className = "manage-row is-reports manage-row-link";

      const primary = document.createElement("div");
      primary.className = "manage-row-primary";
      const titleBox = document.createElement("div");
      titleBox.style.minWidth = "0";
      const title = document.createElement("span");
      title.className = "manage-row-title";
      title.textContent = report.authority.name ?? "Road Authority";
      const sub = document.createElement("span");
      sub.className = "manage-row-sub";
      sub.textContent = CERTAINTY_LABELS[report.authority.certainty] ?? report.authority.certainty;
      titleBox.append(title, sub);
      primary.appendChild(titleBox);

      const cells = document.createElement("div");
      cells.className = "manage-row-cells";

      const spotsPill = document.createElement("span");
      spotsPill.className = "pill pill-neutral";
      spotsPill.textContent = `${spotCount} spot${spotCount === 1 ? "" : "s"}`;

      const channelText = document.createElement("span");
      channelText.className = "manage-row-sub";
      channelText.textContent = primaryChannel;

      const statusBadge = document.createElement("span");
      statusBadge.className = `pill ${report.status === "sent" ? "pill-ok" : "pill-warn"}`;
      statusBadge.textContent =
        report.status === "sent"
          ? report.ticket
            ? `Sent (#${report.ticket})`
            : "Sent"
          : "Draft";

      const actionLabel = document.createElement("span");
      actionLabel.className = "manage-row-action";
      actionLabel.textContent = "Detail →";

      cells.append(spotsPill, channelText, statusBadge, actionLabel);
      row.append(primary, cells);

      if (onOpenDetail) {
        row.addEventListener("click", (event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onOpenDetail(report.id);
        });
      }

      rowsEl.appendChild(row);
    }

    tableWrap.append(head, rowsEl);
    const pager = createPaginationBar({
      ...paged,
      label: "reports",
      onPageChange: (nextPage) => {
        currentPage = nextPage;
        renderList();
      },
    });
    if (pager) tableWrap.appendChild(pager);
    listEl.appendChild(tableWrap);
  }

  async function syncReports(trip, { forceBuild = false } = {}) {
    currentTrip = trip;
    if (!forceBuild) setFeedback("");

    if (!trip) {
      reports = [];
      if (btnRebuild) btnRebuild.hidden = true;
      emptyReasonEl.textContent = "Capture a photo and confirm at least one spot in Review first.";
      renderList();
      return reports;
    }

    const cached = loadCachedReports(trip.id);
    const sentReports = cached.filter((r) => r.status === "sent");
    const sentSpotIds = new Set(sentReports.flatMap((r) => r.spot_ids ?? []));
    const confirmedEditable = trip.spots.filter(
      (s) => s.status === "confirmed" && !sentSpotIds.has(s.id),
    );
    const unreadySpots = confirmedEditable.filter((s) => !(s.authority && s.authority.id));

    if (unreadySpots.length > 0) {
      reports = sentReports;
      if (btnRebuild) btnRebuild.hidden = true;
      emptyReasonEl.textContent = `${unreadySpots.length} confirmed spot${unreadySpots.length === 1 ? "" : "s"} still need a confirmed map pin in Review.`;
      renderList();
      return reports;
    }

    if (confirmedEditable.length === 0) {
      reports = sentReports;
      if (btnRebuild) btnRebuild.hidden = true;
      if (sentReports.length > 0 && forceBuild) {
        setFeedback("All confirmed spots in this trip are already marked as sent.", "ok");
      } else if (sentReports.length === 0) {
        emptyReasonEl.textContent =
          "Select a spot below to confirm severity and location pin, then press Confirm Spot.";
      }
      renderList();
      return reports;
    }

    if (btnRebuild) {
      btnRebuild.hidden = false;
      btnRebuild.disabled = true;
    }
    try {
      const freshDrafts = await createReports(trip.id);
      const merged = [...sentReports, ...freshDrafts];
      reports = merged;
      saveCachedReports(trip.id, merged);
      renderList();
      await onReportsChanged?.({ markedSent: false, reports });
      return reports;
    } catch (error) {
      if (sentReports.length > 0) {
        reports = sentReports;
        if (forceBuild) {
          setFeedback("All confirmed spots in this trip are already marked as sent.", "ok");
        }
        renderList();
      } else {
        reports = [];
        emptyReasonEl.textContent = error.message;
        renderList();
      }
      return reports;
    } finally {
      if (btnRebuild) btnRebuild.disabled = false;
    }
  }

  for (const btn of filterBtns) {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.reportFilter || "all";
      currentPage = 1;
      for (const b of filterBtns) {
        const isAct = b === btn;
        b.classList.toggle("is-active", isAct);
        b.setAttribute("aria-pressed", String(isAct));
      }
      renderList();
    });
  }

  const unsubResize = onTablePageSizeChange(() => {
    if (reports.length > 0) renderList();
  });

  btnRebuild?.addEventListener("click", () => {
    if (currentTrip) syncReports(currentTrip, { forceBuild: true });
  });

  btnNewTrip?.addEventListener("click", () => {
    onStartNewTrip?.();
  });

  return {
    syncReports,
    destroy() {
      unsubResize();
    },
  };
}
