// Local storage helpers for report caching and starting a fresh trip.

const TRIP_KEY = "jagamarga.trip";
const ALL_TRIPS_KEY = "jagamarga.trips"; // Every trip of this phone, so old reports & unmarked photos stay reachable
const REPORTS_CACHE_PREFIX = "jagamarga.reports.";
const TRIP_META_PREFIX = "jagamarga.tripmeta.";

function cacheKey(tripId) {
  return `${REPORTS_CACHE_PREFIX}${tripId}`;
}

function metaKey(tripId) {
  return `${TRIP_META_PREFIX}${tripId}`;
}

export function saveTripMeta(trip) {
  if (!trip?.id) return;
  const meta = {
    trip_id: trip.id,
    mode: trip.mode ?? "photo",
    status: trip.status ?? "ready",
    photoCount: trip.photos?.length ?? 0,
    spotCount: trip.spots?.length ?? 0,
    confirmedCount: (trip.spots ?? []).filter((s) => s.status === "confirmed").length,
    updatedAt: Date.now(),
  };
  localStorage.setItem(metaKey(trip.id), JSON.stringify(meta));
}

export function loadTripMeta(tripId) {
  try {
    return JSON.parse(localStorage.getItem(metaKey(tripId)) ?? "null");
  } catch {
    return null;
  }
}

export function setActiveTrip(trip) {
  if (!trip?.trip_id || !trip?.token) return;
  rememberTrip(trip);
  localStorage.setItem(TRIP_KEY, JSON.stringify({ trip_id: trip.trip_id, token: trip.token }));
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
  localStorage.removeItem(metaKey(tripId));
}

export function clearSavedTripSession() {
  localStorage.removeItem(TRIP_KEY);
}

// Counts items in the active trip that still require user action (unmarked photos,
// spots awaiting confirmation, or confirmed spots in unsent draft reports).
// Returns 0 when everything is sent or dismissed so the navbar badge hides cleanly.
export function countActionNeeded(trip, cachedReports = []) {
  if (!trip) return 0;
  const sentReports = cachedReports.filter((r) => r.status === "sent");
  const sentSpotIds = new Set(sentReports.flatMap((r) => r.spot_ids ?? []));
  const spots = trip.spots ?? [];
  const photos = trip.photos ?? [];
  const spottedPhotoIds = new Set(spots.map((s) => s.photo_id));
  const includeEmptyPhotos = trip.mode === "photo" || photos.length <= 10;
  const unmarkedPhotos = includeEmptyPhotos
    ? photos.filter((p) => !spottedPhotoIds.has(p.id)).length
    : 0;

  let waitingSpots = 0;
  const unsentConfirmedAuthorities = new Set();
  for (const spot of spots) {
    if (sentSpotIds.has(spot.id) || spot.status === "rejected") continue;
    const fullyConfirmed =
      spot.status === "confirmed" &&
      spot.lat != null &&
      spot.lon != null &&
      spot.accuracy_m === 0 &&
      Boolean(spot.severity_final) &&
      Boolean(spot.authority && spot.authority.id && !spot.authority.question);
    if (!fullyConfirmed) {
      waitingSpots += 1;
    } else {
      unsentConfirmedAuthorities.add(spot.authority.id);
    }
  }

  return unmarkedPhotos + waitingSpots + unsentConfirmedAuthorities.size;
}
