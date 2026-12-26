// Reusable Leaflet pin placement widget with offline manual Latitude / Longitude fallback.

import { DEFAULT_MAP_CENTER } from "../lib/dom.js";

export function createPinPicker({ spot, registerMap, onSavePin }) {
  const needsPin = spot.lat == null || (spot.accuracy_m != null && spot.accuracy_m > 15);

  const wrap = document.createElement("div");
  wrap.className = "pin-box";

  const top = document.createElement("div");
  top.className = "card-inline";

  const heading = document.createElement("strong");
  heading.style.fontSize = "0.84rem";
  heading.textContent =
    spot.lat == null
      ? "Location required: place a pin on the map"
      : needsPin
        ? "Check pin location (GPS accuracy > 15 m)"
        : "Map pin location";

  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "btn btn-sm btn-ghost";
  toggleBtn.textContent = needsPin ? "Hide Map" : "Move Pin";
  top.append(heading, toggleBtn);

  const body = document.createElement("div");
  body.hidden = !needsPin;

  const canvas = document.createElement("div");
  canvas.className = "pin-map-canvas";

  const hint = document.createElement("p");
  hint.className = "helper-text";
  hint.textContent = "Tap the map, drag the marker, or enter coordinates below, then click Save Pin.";

  // Offline/manual fallback inputs for Latitude & Longitude
  const coordsGrid = document.createElement("div");
  coordsGrid.className = "pin-coords-grid";

  const latInput = document.createElement("input");
  latInput.type = "number";
  latInput.step = "any";
  latInput.min = "-90";
  latInput.max = "90";
  latInput.className = "input input-sm";
  latInput.placeholder = "Latitude (e.g. -6.2297)";
  latInput.setAttribute("aria-label", "Latitude");
  if (spot.lat != null) latInput.value = spot.lat.toFixed(6);

  const lonInput = document.createElement("input");
  lonInput.type = "number";
  lonInput.step = "any";
  lonInput.min = "-180";
  lonInput.max = "180";
  lonInput.className = "input input-sm";
  lonInput.placeholder = "Longitude (e.g. 106.8295)";
  lonInput.setAttribute("aria-label", "Longitude");
  if (spot.lon != null) lonInput.value = spot.lon.toFixed(6);

  coordsGrid.append(latInput, lonInput);

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "btn btn-sm btn-primary";
  saveBtn.style.marginTop = "0.55rem";
  saveBtn.textContent = "Save Pin Location";
  saveBtn.disabled = spot.lat == null || spot.lon == null;

  let draftLat = spot.lat;
  let draftLon = spot.lon;
  let map = null;
  let marker = null;
  let mapMounted = false;

  function syncDraft(lat, lon, { updateInputs = true, updateMarker = false } = {}) {
    draftLat = lat;
    draftLon = lon;
    if (updateInputs) {
      latInput.value = lat.toFixed(6);
      lonInput.value = lon.toFixed(6);
    }
    if (updateMarker && map && typeof window.L !== "undefined") {
      if (!marker) {
        marker = window.L.marker([lat, lon], { draggable: true }).addTo(map);
        marker.on("dragend", () => {
          const pos = marker.getLatLng();
          syncDraft(pos.lat, pos.lng);
        });
      } else {
        marker.setLatLng([lat, lon]);
      }
      map.panTo([lat, lon]);
    }
    saveBtn.disabled = false;
  }

  function handleManualCoordInput() {
    const lat = Number.parseFloat(latInput.value);
    const lon = Number.parseFloat(lonInput.value);
    const valid =
      Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
    if (valid) {
      syncDraft(lat, lon, { updateInputs: false, updateMarker: true });
    } else {
      saveBtn.disabled = true;
    }
  }

  latInput.addEventListener("input", handleManualCoordInput);
  lonInput.addEventListener("input", handleManualCoordInput);

  function initMapIfNeeded() {
    if (mapMounted) return;
    mapMounted = true;
    if (typeof window.L === "undefined") {
      canvas.textContent = "Map tiles unavailable offline. Enter Latitude and Longitude below.";
      canvas.style.padding = "1rem";
      return;
    }

    const startLat = spot.lat ?? DEFAULT_MAP_CENTER[0];
    const startLon = spot.lon ?? DEFAULT_MAP_CENTER[1];
    const startZoom = spot.lat != null ? 16 : 12;

    map = window.L.map(canvas, { preferCanvas: true }).setView([startLat, startLon], startZoom);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);

    if (spot.lat != null && spot.lon != null) {
      syncDraft(spot.lat, spot.lon, { updateInputs: true, updateMarker: true });
    }

    map.on("click", (ev) => {
      syncDraft(ev.latlng.lat, ev.latlng.lng, { updateInputs: true, updateMarker: true });
    });

    registerMap(map);
    setTimeout(() => map.invalidateSize(), 120);
  }

  saveBtn.addEventListener("click", () => {
    if (draftLat == null || draftLon == null) return;
    onSavePin(Number(draftLat.toFixed(6)), Number(draftLon.toFixed(6)));
  });

  toggleBtn.addEventListener("click", () => {
    body.hidden = !body.hidden;
    toggleBtn.textContent = body.hidden ? "Move Pin" : "Hide Map";
    if (!body.hidden) {
      initMapIfNeeded();
      if (map) setTimeout(() => map.invalidateSize(), 100);
    }
  });

  body.append(canvas, hint, coordsGrid, saveBtn);
  wrap.append(top, body);

  if (needsPin) {
    requestAnimationFrame(() => initMapIfNeeded());
  }

  return wrap;
}
