// Reusable compact Leaflet pin placement widget with explicit Confirm Pin Location
// and collapsible manual Latitude/Longitude fallback.

import { DEFAULT_MAP_CENTER, prefersReducedMotion } from "../lib/dom.js";

export function createPinPicker({ spot, registerMap, onSavePin, autoExpand }) {
  const isConfirmedPin = spot.lat != null && spot.lon != null && spot.accuracy_m === 0;
  const defaultNeedsPin = !isConfirmedPin;
  const needsPin = autoExpand !== undefined ? autoExpand : defaultNeedsPin;
  const idPrefix = `pin-${spot.id}`;

  const wrap = document.createElement("div");
  wrap.className = `pin-box${isConfirmedPin ? " is-confirmed-pin" : ""}`;

  const top = document.createElement("div");
  top.className = "card-inline";

  const heading = document.createElement("strong");
  heading.className = "pin-box-heading";
  heading.textContent =
    spot.lat == null
      ? "Location not set — place pin"
      : isConfirmedPin
        ? "Location confirmed"
        : "Location unconfirmed — confirm pin";

  const bodyId = `${idPrefix}-body`;
  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "btn btn-sm btn-ghost";
  toggleBtn.textContent = needsPin ? "Hide Map" : isConfirmedPin ? "Move Pin" : "Open Map";
  toggleBtn.setAttribute("aria-expanded", String(needsPin));
  toggleBtn.setAttribute("aria-controls", bodyId);
  top.append(heading, toggleBtn);

  const body = document.createElement("div");
  body.id = bodyId;
  body.className = "pin-box-body";
  body.hidden = !needsPin;

  const canvasWrap = document.createElement("div");
  canvasWrap.className = "map-canvas-wrap";

  const canvas = document.createElement("div");
  canvas.className = "pin-map-canvas is-map-locked";
  canvas.setAttribute("role", "region");
  canvas.setAttribute("aria-label", "Pin placement map for this spot");

  const lockBtn = document.createElement("button");
  lockBtn.type = "button";
  lockBtn.className = "map-lock-btn is-compact";
  lockBtn.setAttribute("aria-pressed", "false");
  lockBtn.textContent = "Move / Zoom Map";

  canvasWrap.append(canvas, lockBtn);

  const hint = document.createElement("p");
  hint.className = "helper-text";
  hint.style.margin = "0";
  hint.textContent =
    "Tap the map to place the pin, or press Move / Zoom Map to pan and zoom, then press Confirm Pin Location.";

  // Collapsible offline/keyboard coordinate fallback so the card stays compact
  const coordsDetails = document.createElement("details");
  coordsDetails.className = "pin-coords-details";
  const coordsSummary = document.createElement("summary");
  coordsSummary.textContent = "Enter coordinates manually";
  coordsDetails.appendChild(coordsSummary);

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
  coordsDetails.appendChild(coordsGrid);

  const saveBtn = document.createElement("button");
  saveBtn.type = "button";
  saveBtn.className = "btn btn-sm btn-primary";
  saveBtn.textContent = "Confirm Pin Location";
  saveBtn.disabled = spot.lat == null || spot.lon == null;

  let draftLat = spot.lat;
  let draftLon = spot.lon;
  let map = null;
  let marker = null;
  let mapMounted = false;
  let mapInteractive = false;

  function setMapInteractive(enabled) {
    mapInteractive = enabled;
    canvas.classList.toggle("is-map-locked", !enabled);
    if (map) {
      if (enabled) {
        map.dragging.enable();
        map.touchZoom.enable();
        map.scrollWheelZoom.enable();
        map.doubleClickZoom.enable();
      } else {
        map.dragging.disable();
        map.touchZoom.disable();
        map.scrollWheelZoom.disable();
        map.doubleClickZoom.disable();
      }
    }
    lockBtn.classList.toggle("is-unlocked", enabled);
    lockBtn.setAttribute("aria-pressed", String(enabled));
    lockBtn.textContent = enabled ? "Lock Map to Scroll" : "Move / Zoom Map";
  }

  lockBtn.addEventListener("click", () => setMapInteractive(!mapInteractive));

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
      canvas.textContent = "Map tiles are unavailable offline. Enter coordinates below.";
      canvas.style.padding = "0.75rem";
      coordsDetails.open = true;
      return;
    }

    const startLat = spot.lat ?? DEFAULT_MAP_CENTER[0];
    const startLon = spot.lon ?? DEFAULT_MAP_CENTER[1];
    const startZoom = spot.lat != null ? 16 : 12;

    map = window.L.map(canvas, {
      preferCanvas: true,
      keyboard: true,
      dragging: false,
      touchZoom: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
    }).setView([startLat, startLon], startZoom);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    setMapInteractive(mapInteractive);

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
    toggleBtn.textContent = expanded ? "Hide Map" : isConfirmedPin ? "Move Pin" : "Open Map";
    toggleBtn.setAttribute("aria-expanded", String(expanded));
    if (expanded) {
      initMapIfNeeded();
      if (map) setTimeout(() => map.invalidateSize(), 100);
    }
  });

  const pinActionRow = document.createElement("div");
  pinActionRow.className = "pin-action-row";
  pinActionRow.append(hint, saveBtn);

  body.append(canvasWrap, pinActionRow, coordsDetails);
  wrap.append(top, body);

  if (needsPin) {
    requestAnimationFrame(() => initMapIfNeeded());
  }

  return wrap;
}
