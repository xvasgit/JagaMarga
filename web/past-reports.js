// Sent reports of earlier trips on this phone, rendered as a clean clickable table.
// Clicking any row opens the dedicated Report Detail page (/reports/detail/?id=...&trip=...).

import {
  createPaginationBar,
  onTablePageSizeChange,
  paginateItems,
} from "./components/pagination.js";
import { loadCachedReports, rememberedTrips } from "./lib/storage.js";

export function initPastReports({ onOpenDetail } = {}) {
  const sectionEl = document.getElementById("past-reports");
  const listEl = document.getElementById("past-reports-list");
  const statusEl = document.getElementById("past-reports-status");

  let activeTripId = null;
  let currentPage = 1;

  function renderCards() {
    const entries = rememberedTrips()
      .filter((trip) => trip.trip_id !== activeTripId)
      .reverse()
      .flatMap((trip) =>
        loadCachedReports(trip.trip_id)
          .filter((report) => report.status === "sent")
          .map((report) => ({ trip, report })),
      );

    listEl.replaceChildren();
    sectionEl.hidden = entries.length === 0 && !statusEl.textContent;
    if (entries.length === 0) return;

    const tableWrap = document.createElement("div");
    tableWrap.className = "manage-table-wrap";

    const head = document.createElement("div");
    head.className = "manage-table-head is-reports";
    head.innerHTML =
      "<span>Road Authority</span><span>Spots</span><span>Trip</span><span>Status</span><span style='text-align:right'>Detail</span>";

    const rowsEl = document.createElement("div");
    rowsEl.className = "manage-table-rows";

    const paged = paginateItems(entries, currentPage);
    currentPage = paged.page;

    for (const { trip, report } of paged.slice) {
      const spotCount = report.spot_ids?.length ?? 0;
      const detailUrl = `/reports/detail/?id=${encodeURIComponent(report.id)}&trip=${encodeURIComponent(trip.trip_id)}`;

      const row = document.createElement("a");
      row.href = detailUrl;
      row.className = "manage-row is-reports manage-row-link";

      const primary = document.createElement("div");
      primary.className = "manage-row-primary";
      const title = document.createElement("span");
      title.className = "manage-row-title";
      title.textContent = report.authority.name ?? "Road Authority";
      primary.appendChild(title);

      const cells = document.createElement("div");
      cells.className = "manage-row-cells";

      const spotsPill = document.createElement("span");
      spotsPill.className = "pill pill-neutral";
      spotsPill.textContent = `${spotCount} spot${spotCount === 1 ? "" : "s"}`;

      const tripText = document.createElement("span");
      tripText.className = "manage-row-sub coord-mono";
      tripText.textContent = `#${trip.trip_id.slice(0, 8)}`;

      const statusBadge = document.createElement("span");
      statusBadge.className = "pill pill-ok";
      statusBadge.textContent = report.ticket ? `Sent (#${report.ticket})` : "Sent";

      const actionLabel = document.createElement("span");
      actionLabel.className = "manage-row-action";
      actionLabel.textContent = "Detail →";

      cells.append(spotsPill, tripText, statusBadge, actionLabel);
      row.append(primary, cells);

      if (onOpenDetail) {
        row.addEventListener("click", (event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          onOpenDetail(report.id, trip.trip_id);
        });
      }

      rowsEl.appendChild(row);
    }

    tableWrap.append(head, rowsEl);
    const pager = createPaginationBar({
      ...paged,
      label: "past reports",
      onPageChange: (nextPage) => {
        currentPage = nextPage;
        renderCards();
      },
    });
    if (pager) tableWrap.appendChild(pager);
    listEl.appendChild(tableWrap);
  }

  const unsubResize = onTablePageSizeChange(() => renderCards());

  return {
    render(tripId) {
      activeTripId = tripId ?? null;
      renderCards();
    },
    destroy() {
      unsubResize();
    },
  };
}
