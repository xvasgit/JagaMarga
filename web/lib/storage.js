// Local storage helpers for report caching and starting a fresh trip.

const TRIP_KEY = "jagamarga.trip";
const REPORTS_CACHE_PREFIX = "jagamarga.reports.";

function cacheKey(tripId) {
  return `${REPORTS_CACHE_PREFIX}${tripId}`;
}

export function loadCachedReports(tripId) {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(tripId)) ?? "[]");
  } catch {
    return [];
  }
}

export function saveCachedReports(tripId, reports) {
  localStorage.setItem(cacheKey(tripId), JSON.stringify(reports));
}

export function clearCachedDraftReports(tripId) {
  const existing = loadCachedReports(tripId);
  const kept = existing.filter((r) => r.status === "sent");
  saveCachedReports(tripId, kept);
}

export function clearCachedReports(tripId) {
  localStorage.removeItem(cacheKey(tripId));
}

export function clearSavedTripSession() {
  localStorage.removeItem(TRIP_KEY);
}
