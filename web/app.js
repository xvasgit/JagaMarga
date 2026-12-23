// Main shell coordinator for the 3 views: Capture, Review, Report.
// All API requests go through ./api.js only.

import { currentTrip, getMap, getTrip, photoUrl } from "./api.js";
import { initCapture } from "./capture.js";

const VIEWS = ["capture", "review", "report"];

const state = {
  activeView: "capture",
  trip: null,
  objectUrls: [],
};

const apiStatusEl = document.getElementById("api-status");
const httpsBannerEl = document.getElementById("https-banner");
const reviewBadgeEl = document.getElementById("review-badge");
const reviewEmptyEl = document.getElementById("review-empty");
const reviewContentEl = document.getElementById("review-content");
const btnRefreshTrip = document.getElementById("btn-refresh-trip");
const tripSummaryEl = document.getElementById("trip-summary");
const spotsListEl = document.getElementById("spots-list");
const reportReadinessTextEl = document.getElementById("report-readiness-text");

let captureController = null;

function revokeAllObjectUrls() {
  for (const url of state.objectUrls) {
    URL.revokeObjectURL(url);
  }
  state.objectUrls = [];
}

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

function setView(viewName) {
  if (!VIEWS.includes(viewName)) return;
  state.activeView = viewName;

  if (viewName !== "capture" && captureController) {
    // Stop camera hardware as soon as the user leaves Capture to save battery.
    captureController.stopCamera();
  }

  for (const name of VIEWS) {
    const section = document.getElementById(`view-${name}`);
    const active = name === viewName;
    section.hidden = !active;
    section.classList.toggle("is-active", active);
  }

  for (const tab of document.querySelectorAll(".step-tab")) {
    const active = tab.dataset.viewTarget === viewName;
    tab.classList.toggle("is-active", active);
    if (active) {
      tab.setAttribute("aria-current", "page");
    } else {
      tab.removeAttribute("aria-current");
    }
  }
}

function formatCoords(lat, lon, accuracyM) {
  if (lat == null || lon == null) return "No GPS (pin needed in Review)";
  const acc = accuracyM != null ? ` (±${Math.round(accuracyM)} m)` : "";
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}${acc}`;
}

function createBboxSvg(boxes) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "bbox-layer");
  svg.setAttribute("viewBox", "0 0 1 1");
  svg.setAttribute("preserveAspectRatio", "none");

  for (const item of boxes) {
    const [x, y, w, h] = item.box;
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("class", "bbox-rect");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", String(w));
    rect.setAttribute("height", String(h));
    svg.appendChild(rect);
  }
  return svg;
}

async function renderReviewAndReport(trip) {
  revokeAllObjectUrls();
  state.trip = trip;

  if (!trip) {
    reviewBadgeEl.hidden = true;
    reviewEmptyEl.hidden = false;
    reviewContentEl.hidden = true;
    btnRefreshTrip.hidden = true;
    return;
  }

  reviewEmptyEl.hidden = true;
  reviewContentEl.hidden = false;
  btnRefreshTrip.hidden = false;
  reviewBadgeEl.hidden = false;
  reviewBadgeEl.textContent = String(trip.spots.length);

  tripSummaryEl.replaceChildren();
  const statusPill = document.createElement("span");
  statusPill.className = `pill ${trip.status === "ready" ? "pill-ok" : "pill-warn"}`;
  statusPill.textContent = `Status: ${trip.status}`;

  const counts = document.createElement("span");
  counts.textContent = `Trip ${trip.id} • ${trip.photos.length} photo(s) • ${trip.spots.length} spot(s)`;
  tripSummaryEl.append(statusPill, counts);

  spotsListEl.replaceChildren();

  if (trip.spots.length === 0) {
    const emptySpotCard = document.createElement("div");
    emptySpotCard.className = "card";
    const title = document.createElement("h3");
    title.className = "card-title";
    title.textContent = "No potholes detected automatically";
    const desc = document.createElement("p");
    desc.className = "card-desc";
    desc.textContent =
      "This matches the Stage 1 flow for dark or undetected photos. Stage 2 will let you tap the photo to mark the pothole manually.";
    emptySpotCard.append(title, desc);

    if (trip.photos[0]) {
      try {
        const url = await photoUrl(trip.photos[0].id);
        state.objectUrls.push(url);
        const media = document.createElement("div");
        media.className = "spot-media";
        media.style.marginTop = "0.75rem";
        const img = document.createElement("img");
        img.src = url;
        img.alt = "Captured photo with no automatic detection";
        media.appendChild(img);
        emptySpotCard.appendChild(media);
      } catch {
        // Ignore photo preview errors in empty-spot fallback.
      }
    }
    spotsListEl.appendChild(emptySpotCard);
  } else {
    for (const [index, spot] of trip.spots.entries()) {
      const card = document.createElement("article");
      card.className = "spot-card";

      const media = document.createElement("div");
      media.className = "spot-media";
      try {
        const url = await photoUrl(spot.photo_id);
        state.objectUrls.push(url);
        const img = document.createElement("img");
        img.src = url;
        img.alt = `Damage spot ${index + 1}`;
        media.append(img, createBboxSvg(spot.boxes));
      } catch (error) {
        const errText = document.createElement("p");
        errText.className = "card-desc";
        errText.style.padding = "1rem";
        errText.textContent = `Could not load photo: ${error.message}`;
        media.appendChild(errText);
      }

      const body = document.createElement("div");
      body.className = "spot-body";

      const metaRow = document.createElement("div");
      metaRow.className = "spot-meta-row";
      const heading = document.createElement("h3");
      heading.className = "card-title";
      heading.textContent = `Spot #${index + 1} (${spot.id})`;
      const badge = document.createElement("span");
      badge.className = `pill ${spot.status === "confirmed" ? "pill-ok" : "pill-warn"}`;
      badge.textContent = spot.status;
      metaRow.append(heading, badge);

      const dl = document.createElement("dl");
      dl.className = "spot-dl";
      const authorityLabel = spot.authority
        ? spot.authority.question
          ? `Question pending: ${spot.authority.question.text}`
          : `${spot.authority.name} (${spot.authority.certainty})`
        : "Pending GPS location";

      const rows = [
        ["Location", formatCoords(spot.lat, spot.lon, spot.accuracy_m)],
        ["Road", spot.road_name ?? "Unknown"],
        ["AI severity", spot.severity_ai ?? "None (user must choose)"],
        ["Description", spot.description ?? "None"],
        ["Authority", authorityLabel],
      ];
      for (const [label, value] of rows) {
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        dd.textContent = value;
        dl.append(dt, dd);
      }

      body.append(metaRow, dl);
      card.append(media, body);
      spotsListEl.appendChild(card);
    }
  }

  const confirmedCount = trip.spots.filter((s) => s.status === "confirmed").length;
  const openQuestions = trip.spots.filter((s) => s.authority?.question).length;
  reportReadinessTextEl.textContent = `Current trip ${trip.id}: ${confirmedCount} confirmed of ${trip.spots.length} spot(s), ${openQuestions} open authority question(s).`;
}

async function restoreSavedTrip() {
  const saved = currentTrip();
  if (!saved?.trip_id) return;
  try {
    const trip = await getTrip(saved.trip_id);
    await renderReviewAndReport(trip);
  } catch {
    // Saved trip may no longer exist if server DB was reset.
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
    await renderReviewAndReport(trip);
  } finally {
    btnRefreshTrip.disabled = false;
  }
});

window.addEventListener("beforeunload", () => {
  revokeAllObjectUrls();
  captureController?.destroy();
});

checkSecureContext();
checkApiHealth();
restoreSavedTrip();

captureController = initCapture({
  onTripAnalyzed: async (trip) => {
    await renderReviewAndReport(trip);
    setView("review");
  },
});
