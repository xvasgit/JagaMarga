// Public map view controller: renders confirmed spots from GET /api/map using Leaflet Canvas.
// Supports Quick Severity Filter pills + Manual Filter drop-up (severity, authority, road search)
// synced to URL query parameters, prefers-reduced-motion panning, and safe DOM-only popups.

import { getMap } from "./api.js";
import { createFilterDropdown } from "./components/filter-dropdown.js";
import { createErrorCard, DEFAULT_MAP_CENTER, NOT_CONFIRMED_BY_AI, prefersReducedMotion } from "./lib/dom.js";
import { renderMapListSkeleton } from "./lib/skeletons.js";

const SEVERITY_COLORS = {
  severe: "#b91c1c",
  moderate: "#b45309",
  minor: "#1d4ed8",
};

const VALID_SEVERITIES = new Set(["all", "severe", "moderate", "minor"]);

function readInitialFilters() {
  const params = new URLSearchParams(window.location.search);
  const severity = params.get("severity");
  return {
    severity: VALID_SEVERITIES.has(severity) ? severity : "all",
    authority: params.get("authority") || "all",
    query: (params.get("q") || "").trim(),
  };
}

function syncFiltersToUrl({ severity, authority, query }) {
  const url = new URL(window.location.href);
  if (severity === "all") url.searchParams.delete("severity");
  else url.searchParams.set("severity", severity);

  if (authority === "all") url.searchParams.delete("authority");
  else url.searchParams.set("authority", authority);

  if (!query) url.searchParams.delete("q");
  else url.searchParams.set("q", query);

  window.history.replaceState({}, "", url);
}

export function initPublicMap({ onSpotsLoaded } = {}) {
  const canvasEl = document.getElementById("public-map-canvas");
  const btnMapLock = document.getElementById("btn-toggle-map-lock");
  const listEl = document.getElementById("public-map-list");
  const countEl = document.getElementById("map-count");
  const btnRefresh = document.getElementById("btn-refresh-map");
  const filterButtons = document.querySelectorAll("[data-map-filter]");

  const btnManualFilter = document.getElementById("btn-manual-filter");
  const manualFilterBadge = document.getElementById("manual-filter-badge");
  const manualFilterMenu = document.getElementById("manual-filter-menu");
  const btnCloseFilter = document.getElementById("btn-close-filter");
  const btnApplyFilter = document.getElementById("btn-apply-filter");
  const btnResetFilters = document.getElementById("btn-reset-filters");
  const severitySelectEl = document.getElementById("filter-severity-select");
  const authoritySelectEl = document.getElementById("filter-authority");
  const searchInputEl = document.getElementById("filter-search");

  const initial = readInitialFilters();
  let map = null;
  let markerLayer = null;
  let allSpots = [];
  let activeSeverity = initial.severity;
  let activeAuthority = initial.authority;
  let searchQuery = initial.query;
  let markerById = new Map();
  let mapInteractive = false;
  let destroyed = false;

  const filterDropdown = createFilterDropdown({
    triggerBtn: btnManualFilter,
    menuEl: manualFilterMenu,
    closeBtn: btnCloseFilter,
    applyBtn: btnApplyFilter,
    focusOnOpen: severitySelectEl,
  });

  function setMapInteractive(enabled) {
    mapInteractive = enabled;
    canvasEl?.classList.toggle("is-map-locked", !enabled);
    if (map) {
      if (enabled) {
        map.dragging.enable();
        map.touchZoom.enable();
        map.scrollWheelZoom.enable();
        map.doubleClickZoom.enable();
        map.boxZoom.enable();
      } else {
        map.dragging.disable();
        map.touchZoom.disable();
        map.scrollWheelZoom.disable();
        map.doubleClickZoom.disable();
        map.boxZoom.disable();
      }
    }
    if (btnMapLock) {
      btnMapLock.classList.toggle("is-unlocked", enabled);
      btnMapLock.setAttribute("aria-pressed", String(enabled));
      const labelEl = btnMapLock.querySelector("span");
      if (labelEl) {
        labelEl.textContent = enabled ? "Lock Map to Scroll" : "Move / Zoom Map";
      }
    }
  }

  function syncFilterControls() {
    for (const btn of filterButtons) {
      const isActive = btn.dataset.mapFilter === activeSeverity;
      btn.classList.toggle("is-active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    }
    if (severitySelectEl) severitySelectEl.value = activeSeverity;
    if (authoritySelectEl) authoritySelectEl.value = activeAuthority;
    if (searchInputEl && searchInputEl.value !== searchQuery) {
      searchInputEl.value = searchQuery;
    }

    const manualCount = (activeAuthority !== "all" ? 1 : 0) + (searchQuery ? 1 : 0);
    if (manualFilterBadge) {
      manualFilterBadge.hidden = manualCount === 0;
      manualFilterBadge.textContent = String(manualCount);
    }
  }

  function populateAuthorityOptions() {
    if (!authoritySelectEl) return;
    const names = [...new Set(allSpots.map((s) => s.authority_name).filter(Boolean))].sort();
    authoritySelectEl.replaceChildren();
    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "All authorities";
    authoritySelectEl.appendChild(allOpt);
    for (const name of names) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      authoritySelectEl.appendChild(opt);
    }
    if (activeAuthority !== "all" && !names.includes(activeAuthority)) {
      activeAuthority = "all";
    }
    authoritySelectEl.value = activeAuthority;
  }

  function ensureMap() {
    if (map) {
      setTimeout(() => map.invalidateSize(), 100);
      return true;
    }
    if (typeof window.L === "undefined") {
      canvasEl.textContent = "Map tiles are unavailable offline. Use the road list to inspect confirmed spots.";
      canvasEl.style.padding = "1rem";
      return false;
    }

    map = window.L.map(canvasEl, {
      preferCanvas: true,
      keyboard: true,
      dragging: false,
      touchZoom: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
    }).setView(DEFAULT_MAP_CENTER, 11);
    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors",
      maxZoom: 19,
    }).addTo(map);
    markerLayer = window.L.layerGroup().addTo(map);
    setMapInteractive(mapInteractive);
    setTimeout(() => map.invalidateSize(), 120);
    return true;
  }

  function buildPopupNode(spot) {
    const wrap = document.createElement("div");
    wrap.style.minWidth = "175px";

    const road = document.createElement("strong");
    road.textContent = spot.road_name || "Unnamed road";

    const sev = document.createElement("div");
    sev.style.fontSize = "12px";
    sev.style.marginTop = "2px";
    sev.textContent = `Severity: ${spot.severity}`;

    const auth = document.createElement("div");
    auth.style.fontSize = "12px";
    auth.style.color = "#475569";
    auth.textContent = spot.authority_name || "Unknown authority";

    wrap.append(road, sev, auth);

    if (spot.crop) {
      const img = document.createElement("img");
      img.className = "popup-crop";
      img.width = 180;
      img.height = 135;
      img.src = spot.crop;
      img.alt = "Cropped pothole preview";
      wrap.appendChild(img);
    } else if (!spot.ai_confirmed) {
      const note = document.createElement("div");
      note.className = "popup-note";
      note.textContent = NOT_CONFIRMED_BY_AI;
      wrap.appendChild(note);
    }
    return wrap;
  }

  function applyFilters() {
    const q = searchQuery.toLowerCase();
    const filtered = allSpots.filter((spot) => {
      if (activeSeverity !== "all" && spot.severity !== activeSeverity) return false;
      if (activeAuthority !== "all" && (spot.authority_name || "") !== activeAuthority) return false;
      if (q) {
        const hay = `${spot.road_name || ""} ${spot.authority_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    countEl.textContent = `${filtered.length} confirmed spot${filtered.length === 1 ? "" : "s"}`;
    markerById.clear();

    if (markerLayer) {
      markerLayer.clearLayers();
      const bounds = [];

      for (const spot of filtered) {
        const color = SEVERITY_COLORS[spot.severity] ?? "#0f766e";
        const marker = window.L.circleMarker([spot.lat, spot.lon], {
          radius: spot.severity === "severe" ? 9 : spot.severity === "moderate" ? 8 : 7,
          color: "#ffffff",
          weight: 2,
          fillColor: color,
          fillOpacity: 0.92,
        });
        marker.bindPopup(() => buildPopupNode(spot), { maxWidth: 220 });
        marker.addTo(markerLayer);
        markerById.set(spot.id, marker);
        bounds.push([spot.lat, spot.lon]);
      }

      if (bounds.length > 0 && map) {
        map.fitBounds(bounds, {
          padding: [32, 32],
          maxZoom: 15,
          animate: !prefersReducedMotion(),
        });
      }
    }

    listEl.replaceChildren();
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      const title = document.createElement("p");
      title.className = "empty-title";
      title.textContent =
        allSpots.length === 0 ? "No confirmed spots yet" : "No spots match your filter";
      const desc = document.createElement("p");
      desc.className = "card-desc";
      desc.textContent =
        allSpots.length === 0
          ? "Report a pothole to add the first location on the map."
          : "Reset or adjust your quick and manual filters to view other confirmed roads.";
      empty.append(title, desc);
      if (allSpots.length === 0) {
        const cta = document.createElement("a");
        cta.href = "/capture/";
        cta.className = "btn btn-accent btn-sm";
        cta.textContent = "Report a Pothole";
        empty.appendChild(cta);
      } else {
        const resetBtn = document.createElement("button");
        resetBtn.type = "button";
        resetBtn.className = "btn btn-secondary btn-sm";
        resetBtn.textContent = "Reset Filters";
        resetBtn.addEventListener("click", resetAllFilters);
        empty.appendChild(resetBtn);
      }
      listEl.appendChild(empty);
      return;
    }

    for (const spot of filtered) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "map-list-item";

      const top = document.createElement("div");
      top.className = "card-inline";

      const road = document.createElement("span");
      road.className = "map-list-road";
      road.textContent = spot.road_name || "Unnamed road";

      const pill = document.createElement("span");
      const pillTone =
        spot.severity === "severe"
          ? "pill-err"
          : spot.severity === "moderate"
            ? "pill-warn"
            : "pill-info";
      pill.className = `pill ${pillTone}`;
      pill.textContent = spot.severity[0].toUpperCase() + spot.severity.slice(1);
      top.append(road, pill);

      const meta = document.createElement("div");
      meta.className = "map-list-meta";
      const auth = document.createElement("span");
      auth.className = "map-authority-tag";
      auth.textContent = spot.authority_name || "Unknown authority";
      const coords = document.createElement("span");
      coords.className = "coord-mono";
      coords.textContent = `${spot.lat.toFixed(4)}, ${spot.lon.toFixed(4)}`;
      meta.append(auth, coords);

      item.append(top, meta);
      item.addEventListener("click", () => {
        const marker = markerById.get(spot.id);
        if (map && marker) {
          map.setView([spot.lat, spot.lon], Math.max(map.getZoom(), 15), {
            animate: !prefersReducedMotion(),
          });
          marker.openPopup();
        }
      });
      listEl.appendChild(item);
    }
  }

  function updateFilters(next) {
    if (next.severity !== undefined) activeSeverity = next.severity;
    if (next.authority !== undefined) activeAuthority = next.authority;
    if (next.query !== undefined) searchQuery = next.query.trim();
    syncFilterControls();
    syncFiltersToUrl({ severity: activeSeverity, authority: activeAuthority, query: searchQuery });
    applyFilters();
  }

  function resetAllFilters() {
    updateFilters({ severity: "all", authority: "all", query: "" });
  }

  async function load() {
    ensureMap();
    syncFilterControls();
    btnRefresh.disabled = true;
    countEl.textContent = "Loading confirmed spots…";
    renderMapListSkeleton(listEl, 4);
    try {
      const spots = await getMap();
      if (destroyed) return;
      allSpots = spots;
      populateAuthorityOptions();
      syncFilterControls();
      onSpotsLoaded?.(allSpots);
      applyFilters();
    } catch (error) {
      if (destroyed) return;
      countEl.textContent = "Could not load map";
      listEl.replaceChildren(
        createErrorCard({
          title: "Could not load road damage data",
          message: error.message || "Check your connection or verify the API server is running.",
          retryLabel: "Try Again",
          onRetry: load,
        }),
      );
    } finally {
      if (!destroyed) btnRefresh.disabled = false;
    }
  }

  for (const btn of filterButtons) {
    btn.addEventListener("click", () => updateFilters({ severity: btn.dataset.mapFilter }));
  }

  btnResetFilters?.addEventListener("click", resetAllFilters);

  severitySelectEl?.addEventListener("change", () =>
    updateFilters({ severity: severitySelectEl.value }),
  );
  authoritySelectEl?.addEventListener("change", () =>
    updateFilters({ authority: authoritySelectEl.value }),
  );
  searchInputEl?.addEventListener("input", () =>
    updateFilters({ query: searchInputEl.value }),
  );

  btnRefresh.addEventListener("click", load);
  btnMapLock?.addEventListener("click", () => setMapInteractive(!mapInteractive));
  setMapInteractive(false);
  syncFilterControls();

  return {
    load,
    invalidate() {
      if (map) setTimeout(() => map.invalidateSize(), 100);
    },
    destroy() {
      destroyed = true;
      filterDropdown.destroy();
      if (map) {
        map.remove();
        map = null;
        markerLayer = null;
      }
      markerById.clear();
    },
  };
}
