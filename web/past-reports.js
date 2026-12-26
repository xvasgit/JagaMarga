// Sent reports of earlier trips on this phone, so the reporter can still delete them.

import { deleteReport } from "./api.js";
import { DELETE_REPORT_QUESTION } from "./lib/dom.js";
import {
  forgetTrip,
  loadCachedReports,
  rememberedTrips,
  saveCachedReports,
} from "./lib/storage.js";

export function initPastReports() {
  const sectionEl = document.getElementById("past-reports");
  const listEl = document.getElementById("past-reports-list");
  const statusEl = document.getElementById("past-reports-status");

  function createCard(trip, report) {
    const card = document.createElement("article");
    card.className = "report-card is-sent";

    const head = document.createElement("div");
    head.className = "report-card-head";
    const title = document.createElement("h3");
    title.className = "card-title";
    title.textContent = report.authority.name ?? "Road Authority";
    const badge = document.createElement("span");
    badge.className = "pill pill-ok";
    badge.textContent = report.ticket ? `Sent (#${report.ticket})` : "Sent";
    head.append(title, badge);

    const body = document.createElement("div");
    body.className = "report-card-body";
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Show report text";
    const text = document.createElement("pre");
    text.className = "report-text";
    text.textContent = report.text;
    details.append(summary, text);

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-ghost btn-sm";
    deleteBtn.textContent = "Delete Report";
    deleteBtn.addEventListener("click", async () => {
      if (!window.confirm(DELETE_REPORT_QUESTION)) return;
      deleteBtn.disabled = true;
      try {
        await deleteReport(report.id, trip.token);
      } catch (error) {
        // 404: it is already gone from the server, for example removed by the admin.
        if (error.status !== 404) {
          statusEl.textContent = `Could not delete the report: ${error.message}`;
          deleteBtn.disabled = false;
          return;
        }
      }
      const kept = loadCachedReports(trip.trip_id).filter((r) => r.id !== report.id);
      if (kept.some((r) => r.status === "sent")) saveCachedReports(trip.trip_id, kept);
      else forgetTrip(trip.trip_id);
      statusEl.textContent = "The report, its spots and its photos were deleted.";
      renderCards();
    });

    body.append(details, deleteBtn);
    card.append(head, body);
    return card;
  }

  let activeTripId = null;

  function renderCards() {
    const cards = rememberedTrips()
      .filter((trip) => trip.trip_id !== activeTripId)
      .reverse()
      .flatMap((trip) =>
        loadCachedReports(trip.trip_id)
          .filter((report) => report.status === "sent")
          .map((report) => createCard(trip, report)),
      );
    listEl.replaceChildren(...cards);
    sectionEl.hidden = cards.length === 0 && !statusEl.textContent;
  }

  return {
    // The active trip is left out: its reports are in the workspace above.
    render(tripId) {
      activeTripId = tripId ?? null;
      renderCards();
    },
  };
}
