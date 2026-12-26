// Reusable Leaflet pin placement widget with labeled offline Latitude & Longitude fallback.

import { DEFAULT_MAP_CENTER } from "../lib/dom.js";

export function createPinPicker({ spot, registerMap, onSavePin }) {
  const needsPin = spot.lat == null || (spot.accuracy_m != null && spot.accuracy_m > 15);
  const idPrefix = `pin-${spot.id}`;

  const wrap = document.createElement("div");
  wrap.className = "pin-box";

  const top = document.createElement("div");
  top.className = "card-inline";

  const heading = document.createElement("strong");
  heading.style.fontSize = "0.88rem";
  heading.textContent =
    spot.lat == null
      ? "Location required: place a pin on the map"
      : needsPin
        ? "Check pin location (GPS accuracy > 15 m)"
        : "Map pin location";

  const bodyId = `${idPrefix}-body`;
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "btn btn-sm btn-ghost";
  toggleBtn.textContent = needsPin ? "Hide Map" : "Move Pin";
  toggleBtn.setAttribute("aria-expanded", String(needsPin));
  toggleBtn.setAttribute("aria-controls", bodyId);
  top.append(heading, toggleBtn);

  const body = document.createElement("div");
  body.id = bodyId;
  body.hidden = !needsPin;

  const canvas = document.createElement("div");
  canvas.className = "pin-map-canvas";
  canvas.setAttribute("role", "region");
  canvas.setAttribute("aria-label", "Pin placement map for this spot");

  const hint = document.createElement("p");
  hint.className = "helper-text";
  hint.textContent =
    "Tap the map, drag the marker, or enter coordinates below, then choose Save Pin Location.";

  // Labeled offline/keyboard coordinate fallback
  const coordsGrid = document.createElement("div");
  coordsGrid.className = "pin-coords-grid";

  const latField = document.createElement("div");
  latField.className = "field";
  const latLabel = document.createElement("label");
  latLabel.className = "field-label";
  latLabel.htmlFor = `${idPrefix}-lat`;
  latLabel.textContent = "Latitude";

  const latInput = document.createElement("input");
  latInput.id = `${idPrefix}-lat`;
  latInput.name = "spot_lat";
  latInput.type = "number";
  latInput.inputMode = "decimal";
  latInput.autocomplete = "off";
  latInput.step = "any";
  latInput.min = "-90";
  latInput.max = "90";
  latInput.className = "input input-sm";
  latInput.placeholder = "-6.2297…";
  if (spot.lat != null) latInput.value = spot.lat.toFixed(6);
  latField.append(latLabel, latInput);

  const lonField = document.createElement("div");
  lonField.className = "field";
  const lonLabel = document.createElement("label");
  lonLabel.className = "field-label";
  lonLabel.htmlFor = `${idPrefix}-lon`;
  lonLabel.textContent = "Longitude";

  const lonInput = document.createElement("input");
  lonInput.id = `${idPrefix}-lon`;
  lonInput.name = "spot_lon";
  lonInput.type = "number";
  lonInput.inputMode = "decimal";
  lonInput.autocomplete = "off";
  lonInput.step = "any";
  lonInput.min = "-180";
  lonInput.max = "180";
  lonInput.className = "input input-sm";
  lonInput.placeholder = "106.8295…";
  if (spot.lon != null) lonInput.value = spot.lon.toFixed(6);
  lonField.append(lonLabel, lonInput);

  coordsGrid.append(latField, lonField);

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "btn btn-sm btn-primary";
  saveBtn.style.marginTop = "0.6rem";
  saveBtn.textContent = "Save Pin Location";
  saveBtn.disabled = spot.lat == null || spot.lon == null;

  let draftLat = spot.lat;
  let draftLon = spot.lon;
  let map = null;
  let marker = null;
  let mapMounted = false;

  const prefersReducedMotion = () =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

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
      map.panTo([lat, lon], { animate: !prefersReducedMotion() });
    }
    saveBtn.disabled = false;
  }

  function handleManualCoordInput() {
    const lat = Number.parseFloat(latInput.value);
    const lon = Number.parseFloat(lonInput.value);
    const valid =
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180;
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
      canvas.textContent = "Map tiles are unavailable offline. Enter Latitude and Longitude below.";
      canvas.style.padding = "1rem";
      return;
    }

    const startLat = spot.lat ?? DEFAULT_MAP_CENTER[0];
    const startLon = spot.lon ?? DEFAULT_MAP_CENTER[1];
    const startZoom = spot.lat != null ? 16 : 12;

    map = window.L.map(canvas, { preferCanvas: true, keyboard: true }).setView(
      [startLat, startLon],
      startZoom,
    );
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
    const expanded = !body.hidden;
    toggleBtn.textContent = expanded ? "Hide Map" : "Move Pin";
    toggleBtn.setAttribute("aria-expanded", String(expanded));
    if (expanded) {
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
