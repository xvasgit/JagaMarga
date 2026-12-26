// Local storage helpers for report caching and starting a fresh trip.

const TRIP_KEY = "jagamarga.trip";
const ALL_TRIPS_KEY = "jagamarga.trips"; // Every trip of this phone, so old reports stay deletable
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

export function rememberedTrips() {
  try {
    return JSON.parse(localStorage.getItem(ALL_TRIPS_KEY) ?? "[]");
  } catch {
    return [];
  }
}

// trip: { trip_id, token }
export function rememberTrip(trip) {
  const trips = rememberedTrips();
  if (!trip || trips.some((t) => t.trip_id === trip.trip_id)) return;
  localStorage.setItem(ALL_TRIPS_KEY, JSON.stringify([...trips, trip]));
}

export function forgetTrip(tripId) {
  const kept = rememberedTrips().filter((t) => t.trip_id !== tripId);
  localStorage.setItem(ALL_TRIPS_KEY, JSON.stringify(kept));
  clearCachedReports(tripId);
}

export function clearSavedTripSession() {
  localStorage.removeItem(TRIP_KEY);
}
