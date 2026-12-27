// Shared trip status, sent-spot lookup, unmarked-photo checks, and Trip Metrics Strip renderer
// used across My Reports, Review & Mark, and Report Detail views.

import { isSpotFullyConfirmed } from "../components/spot-card.js";
import { loadCachedReports } from "./storage.js";

export function getSentSpotIds(tripId) {
  const cached = loadCachedReports(tripId);
  const ids = new Set();
  for (const report of cached) {
    if (report.status === "sent" && Array.isArray(report.spot_ids)) {
      for (const id of report.spot_ids) ids.add(id);
    }
  }
  return ids;
}

export function countUnmarkedPhotos(trip) {
  if (!trip) return 0;
  const photos = trip.photos ?? [];
  if (trip.mode !== "photo" && photos.length > 10) return 0;
  const spottedPhotoIds = new Set((trip.spots ?? []).map((s) => s.photo_id));
  return photos.filter((p) => !spottedPhotoIds.has(p.id)).length;
}

export function hasUnmarkedPhotos(trip) {
  return countUnmarkedPhotos(trip) > 0;
}

export function countTripSpotBuckets(trip, sentSpotIds) {
  const spots = trip?.spots ?? [];
  let sentCount = 0;
  let confirmedCount = 0;
  let waitingSpotCount = 0;

  for (const spot of spots) {
    if (sentSpotIds.has(spot.id)) {
      sentCount += 1;
    } else if (isSpotFullyConfirmed(spot)) {
      confirmedCount += 1;
    } else if (spot.status !== "rejected") {
      waitingSpotCount += 1;
    }
  }
  const unmarkedCount = countUnmarkedPhotos(trip);
  const waitingCount = waitingSpotCount + unmarkedCount;
  return { waitingCount, waitingSpotCount, unmarkedCount, confirmedCount, sentCount };
}

export function renderTripMetricsStrip(container, trip, sentSpotIds) {
  if (!container || !trip) {
    return { waitingCount: 0, waitingSpotCount: 0, unmarkedCount: 0, confirmedCount: 0, sentCount: 0 };
  }
  const buckets = countTripSpotBuckets(trip, sentSpotIds);
  container.replaceChildren();
  const metrics = [
    {
      label: "Capture Mode",
      value: trip.mode === "video" ? "Record Trip" : "Photo Mode",
      cls: "is-mode",
    },
    { label: "Waiting", value: String(buckets.waitingCount), cls: "is-waiting" },
    { label: "Confirmed", value: String(buckets.confirmedCount), cls: "is-confirmed" },
    { label: "Sent", value: String(buckets.sentCount), cls: "is-sent" },
  ];
  for (const item of metrics) {
    const cell = document.createElement("div");
    cell.className = `trip-metric-cell ${item.cls}`;
    const lbl = document.createElement("span");
    lbl.className = "trip-metric-label";
    lbl.textContent = item.label;
    const val = document.createElement("strong");
    val.className = "trip-metric-val";
    val.textContent = item.value;
    cell.append(lbl, val);
    container.appendChild(cell);
  }
  return buckets;
}
