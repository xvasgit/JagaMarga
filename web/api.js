// Client for every API address. See section 6 of ARCHITECTURE.md.
// The trip token stays on this phone, in localStorage.

import { rememberTrip } from "./lib/storage.js";

const TRIP_KEY = "jagamarga.trip";

export function currentTrip() {
  return JSON.parse(localStorage.getItem(TRIP_KEY) ?? "null");
}

async function request(method, path, body, extraHeaders) {
  const headers = {};
  const trip = currentTrip();
  if (trip) headers["X-Trip-Token"] = trip.token;
  Object.assign(headers, extraHeaders);
  if (body !== undefined && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  const response = await fetch(`/api${path}`, { method, headers, body });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const detail = typeof error.detail === "string" ? error.detail : JSON.stringify(error.detail);
    const failure = new Error(detail ?? `Request failed (${response.status})`);
    failure.status = response.status;
    throw failure;
  }
  return response;
}

const json = async (...args) => (await request(...args)).json();

// mode: "photo" or "video"
export async function createTrip(mode) {
  const trip = await json("POST", "/trips", { mode });
  rememberTrip(currentTrip());
  rememberTrip(trip);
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

// token: optional, only for an earlier trip.
export const getTrip = (tripId, token) =>
  json("GET", `/trips/${tripId}`, undefined, token && { "X-Trip-Token": token });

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

// Deletes a sent report with its spots and photos. Returns { trip_deleted }.
// token: only for a report of an earlier trip.
export const deleteReport = (reportId, token) =>
  json("DELETE", `/reports/${reportId}`, undefined, token && { "X-Trip-Token": token });

// For /admin/: throws if the key is wrong.
export const checkAdminKey = (key) => request("GET", "/admin", undefined, { "X-Admin-Key": key });

// For /admin/: removes any spot.
export const adminDeleteSpot = (spotId, key) =>
  json("DELETE", `/admin/spots/${spotId}`, undefined, { "X-Admin-Key": key });

// Photos need the token, so <img src="/api/photos/..."> does not work. Use this instead,
// and call URL.revokeObjectURL() when the image is no longer shown.
// token: optional, only for a photo of an earlier trip.
export async function photoUrl(photoId, token) {
  const response = await request(
    "GET",
    `/photos/${photoId}`,
    undefined,
    token && { "X-Trip-Token": token },
  );
  return URL.createObjectURL(await response.blob());
}

export const getMap = () => json("GET", "/map");
