// Public map view controller: renders confirmed spots from GET /api/map using Leaflet Canvas.
// Crop images are lazy-created only inside popups when a marker is clicked.

import { getMap } from "./api.js";
import { DEFAULT_MAP_CENTER } from "./lib/dom.js";

const SEVERITY_COLORS = {
  minor: "#0f766e",
  moderate: "#d97706",
  severe: "#dc2626",
};

export function initPublicMap() {
  const canvasEl = document.getElementById("public-map-canvas");
  const listEl = document.getElementById("public-map-list");
  const countEl = document.getElementById("map-count");
  const btnRefresh = document.getElementById("btn-refresh-map");
  const filterButtons = document.querySelectorAll("[data-map-filter]");

  let map = null;
  let markerLayer = null;
  let allSpots = [];
  let activeFilter = "all";
  let markerById = new Map();

  function ensureMap() {
    if (map) {
      setTimeout(() => map.invalidateSize(), 100);
      return true;
    }
    if (typeof window.L === "undefined") {
      canvasEl.textContent = "Leaflet map library unavailable offline.";
      canvasEl.style.padding = "1rem";
      return false;
    }

    map = window.L.map(canvasEl, { preferCanvas: true }).setView(DEFAULT_MAP_CENTER, 11);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    markerLayer = window.L.layerGroup().addTo(map);
    setTimeout(() => map.invalidateSize(), 120);
    return true;
  }

  function buildPopupNode(spot) {
    const wrap = document.createElement("div");
    wrap.style.minWidth = "170px";

    const road = document.createElement("strong");
    road.textContent = spot.road_name || "Unnamed road";
    const meta = document.createElement("div");
    meta.style.fontSize = "12px";
    meta.style.marginTop = "2px";
    meta.textContent = `Severity: ${spot.severity} • ${spot.authority_name || "Unknown authority"}`;
    wrap.append(road, meta);

    if (spot.crop) {
      const img = document.createElement("img");
      img.className = "popup-crop";
      img.src = spot.crop;
      img.alt = "Cropped pothole preview";
      wrap.appendChild(img);
    }
    return wrap;
  }

  function renderFiltered() {
    const filtered =
      activeFilter === "all" ? allSpots : allSpots.filter((s) => s.severity === activeFilter);

    countEl.textContent = `${filtered.length} confirmed spot${filtered.length === 1 ? "" : "s"}`;
    markerById.clear();

    if (markerLayer) {
      markerLayer.clearLayers();
      const bounds = [];

      for (const spot of filtered) {
        const color = SEVERITY_COLORS[spot.severity] ?? "#0f172a";
        const marker = window.L.circleMarker([spot.lat, spot.lon], {
          radius: spot.severity === "severe" ? 9 : 7,
          color: "#ffffff",
          weight: 2,
          fillColor: color,
          fillOpacity: 0.9,
        });
        marker.bindPopup(() => buildPopupNode(spot), { maxWidth: 220 });
        marker.addTo(markerLayer);
        markerById.set(spot.id, marker);
        bounds.push([spot.lat, spot.lon]);
      }

      if (bounds.length > 0 && map) {
        map.fitBounds(bounds, { padding: [32, 32], maxZoom: 15 });
      }
    }

    listEl.replaceChildren();
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "card empty-state";
      const p = document.createElement("p");
      p.className = "card-desc";
      p.textContent = "No confirmed spots match this filter yet.";
      empty.appendChild(p);
      listEl.appendChild(empty);
      return;
    }

    for (const spot of filtered) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "map-list-item";

      const top = document.createElement("div");
      top.className = "card-inline";
      const road = document.createElement("strong");
      road.style.fontSize = "0.9rem";
      road.textContent = spot.road_name || "Unnamed road";
      const pill = document.createElement("span");
      const pillTone =
        spot.severity === "severe"
          ? "pill-err"
          : spot.severity === "moderate"
            ? "pill-warn"
            : "pill-ok";
      pill.className = `pill ${pillTone}`;
      pill.textContent = spot.severity;
      top.append(road, pill);

      const auth = document.createElement("span");
      auth.className = "helper-text";
      auth.style.margin = "0";
      auth.textContent = `${spot.authority_name || "Unknown authority"} • ${spot.lat.toFixed(4)}, ${spot.lon.toFixed(4)}`;

      item.append(top, auth);
      item.addEventListener("click", () => {
        const marker = markerById.get(spot.id);
        if (map && marker) {
          map.setView([spot.lat, spot.lon], Math.max(map.getZoom(), 15), { animate: true });
          marker.openPopup();
        }
      });
      listEl.appendChild(item);
    }
  }

  async function load() {
    ensureMap();
    btnRefresh.disabled = true;
    try {
      allSpots = await getMap();
      renderFiltered();
    } catch (error) {
      countEl.textContent = `Could not load map: ${error.message}`;
    } finally {
      btnRefresh.disabled = false;
    }
  }

  for (const btn of filterButtons) {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.mapFilter;
      for (const b of filterButtons) {
        b.classList.toggle("is-active", b.dataset.mapFilter === activeFilter);
      }
      renderFiltered();
    });
  }

  btnRefresh.addEventListener("click", load);

  return {
    load,
    invalidate() {
      if (map) setTimeout(() => map.invalidateSize(), 100);
    },
  };
}
