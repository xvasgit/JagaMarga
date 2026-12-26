// Client for every API address. See section 6 of ARCHITECTURE.md.
// The trip token stays on this phone, in localStorage.

const TRIP_KEY = "jagamarga.trip";

export function currentTrip() {
  return JSON.parse(localStorage.getItem(TRIP_KEY) ?? "null");
}

async function request(method, path, body) {
  const headers = {};
  const trip = currentTrip();
  if (trip) headers["X-Trip-Token"] = trip.token;
  if (body !== undefined && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch(`/api${path}`, { method, headers, body });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const detail = typeof error.detail === "string" ? error.detail : JSON.stringify(error.detail);
    throw new Error(detail ?? `Request failed (${response.status})`);
  }
  return response;
}

const json = async (...args) => (await request(...args)).json();

// mode: "photo" or "video"
export async function createTrip(mode) {
  const trip = await json("POST", "/trips", { mode });
  localStorage.setItem(TRIP_KEY, JSON.stringify(trip));
  return trip;
}

// photos: at most 10 of { blob, takenAt }, takenAt in epoch ms
export function uploadPhotos(tripId, photos) {
  const form = new FormData();
  for (const { blob, takenAt } of photos) {
    form.append("photos", blob, "photo.jpg");
    form.append("taken_at", String(Math.round(takenAt)));
  }
  return json("POST", `/trips/${tripId}/photos`, form);
}

// track: [{ t, lat, lon, accuracy_m }], t in epoch ms. Send [] without GPS.
export const analyze = (tripId, track) => json("POST", `/trips/${tripId}/analyze`, { track });

export const getTrip = (tripId) => json("GET", `/trips/${tripId}`);

export async function waitForAnalysis(tripId, everyMs = 1000) {
  for (;;) {
    const trip = await getTrip(tripId);
    if (trip.status !== "analyzing") return trip;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
}

// spot: { photo_id, box: [x, y, w, h], severity_final }
export const addSpot = (tripId, spot) => json("POST", `/trips/${tripId}/spots`, spot);

// changes: any of { status, severity_final, lat, lon, answer }
export const patchSpot = (spotId, changes) => json("PATCH", `/spots/${spotId}`, changes);

// Deletes the spot with its photo and draft reports. Returns { trip_deleted }.
export const deleteSpot = (spotId) => json("DELETE", `/spots/${spotId}`);

export const createReports = (tripId) => json("POST", `/trips/${tripId}/reports`);

// changes: any of { status, ticket }
export const patchReport = (reportId, changes) => json("PATCH", `/reports/${reportId}`, changes);

// Photos need the token, so <img src="/api/photos/..."> does not work. Use this instead,
// and call URL.revokeObjectURL() when the image is no longer shown.
export async function photoUrl(photoId) {
  const response = await request("GET", `/photos/${photoId}`);
  return URL.createObjectURL(await response.blob());
}

export const getMap = () => json("GET", "/map");
