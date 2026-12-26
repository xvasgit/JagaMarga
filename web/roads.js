// Public Roads & Reports directory controller backed strictly by GET /api/map.
// Renders live authority breakdowns, searchable/sortable public pothole cards with crops,
// Google Maps links, and deep-links to focus the spot on the main Road Damage Map.

import { getMap } from "./api.js";
import { NOT_CONFIRMED_BY_AI, renderSkeletonCards, setScopeChip } from "./lib/dom.js";

const SEVERITY_RANK = { severe: 3, moderate: 2, minor: 1 };
const VALID_SEVERITIES = new Set(["all", "severe", "moderate", "minor"]);
const VALID_SORTS = new Set(["severity", "road", "authority"]);

function readInitialState() {
  const params = new URLSearchParams(window.location.search);
  const sev = params.get("severity");
  const sort = params.get("sort");
  return {
    query: (params.get("q") || "").trim(),
    authority: params.get("authority") || "all",
    severity: VALID_SEVERITIES.has(sev) ? sev : "all",
    sort: VALID_SORTS.has(sort) ? sort : "severity",
  };
}

function syncUrl(state) {
  const url = new URL(window.location.href);
  if (state.query) url.searchParams.set("q", state.query);
  else url.searchParams.delete("q");

  if (state.authority !== "all") url.searchParams.set("authority", state.authority);
  else url.searchParams.delete("authority");

  if (state.severity !== "all") url.searchParams.set("severity", state.severity);
  else url.searchParams.delete("severity");

  if (state.sort !== "severity") url.searchParams.set("sort", state.sort);
  else url.searchParams.delete("sort");

  window.history.replaceState({}, "", url);
}

export function initRoadsDirectory() {
  const totalChipEl = document.getElementById("roads-total-chip");
  const authorityCardsEl = document.getElementById("roads-authority-cards");
  const filteredCountEl = document.getElementById("roads-filtered-count");
  const cardsGridEl = document.getElementById("roads-cards-grid");

  const searchEl = document.getElementById("roads-search");
  const authorityEl = document.getElementById("roads-authority");
  const severityEl = document.getElementById("roads-severity");
  const sortEl = document.getElementById("roads-sort");
  const btnReset = document.getElementById("btn-reset-roads");
  const btnReload = document.getElementById("btn-reload-roads");

  let allSpots = [];
  const state = readInitialState();

  function syncControls() {
    if (searchEl && searchEl.value !== state.query) searchEl.value = state.query;
    if (authorityEl) authorityEl.value = state.authority;
    if (severityEl) severityEl.value = state.severity;
    if (sortEl) sortEl.value = state.sort;
  }

  function populateAuthorities() {
    const names = [...new Set(allSpots.map((s) => s.authority_name || "Unknown authority"))].sort();
    authorityEl.replaceChildren();
    const allOpt = document.createElement("option");
    allOpt.value = "all";
    allOpt.textContent = "All authorities";
    authorityEl.appendChild(allOpt);
    for (const name of names) {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      authorityEl.appendChild(opt);
    }
    if (state.authority !== "all" && !names.includes(state.authority)) {
      state.authority = "all";
    }
    authorityEl.value = state.authority;
  }

  function renderAuthoritySummary() {
    authorityCardsEl.replaceChildren();
    const grouped = new Map();
    for (const spot of allSpots) {
      const key = spot.authority_name || "Unknown authority";
      if (!grouped.has(key)) {
        grouped.set(key, { name: key, total: 0, severe: 0, moderate: 0, minor: 0 });
      }
      const entry = grouped.get(key);
      entry.total += 1;
      if (spot.severity === "severe") entry.severe += 1;
      else if (spot.severity === "moderate") entry.moderate += 1;
      else entry.minor += 1;
    }

    const items = [
      {
        key: "all",
        name: "All Authorities",
        total: allSpots.length,
        severe: allSpots.filter((s) => s.severity === "severe").length,
        moderate: allSpots.filter((s) => s.severity === "moderate").length,
        minor: allSpots.filter((s) => s.severity === "minor").length,
      },
      ...[...grouped.values()]
        .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
        .map((x) => ({ ...x, key: x.name })),
    ];

    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `authority-summary-card${state.authority === item.key ? " is-active" : ""}`;
      btn.setAttribute("aria-pressed", String(state.authority === item.key));

      const top = document.createElement("div");
      top.className = "card-inline";
      const name = document.createElement("strong");
      name.className = "authority-summary-name";
      name.textContent = item.name;
      const count = document.createElement("span");
      count.className = "authority-summary-count";
      count.textContent = String(item.total);
      top.append(name, count);

      const breakdown = document.createElement("div");
      breakdown.className = "authority-summary-pills";
      const levels = [
        ["Severe", item.severe, "pill-err"],
        ["Mod", item.moderate, "pill-warn"],
        ["Minor", item.minor, "pill-info"],
      ];
      for (const [label, num, cls] of levels) {
        const tag = document.createElement("span");
        tag.className = `pill ${cls}`;
        tag.textContent = `${label} ${num}`;
        breakdown.appendChild(tag);
      }

      btn.append(top, breakdown);
      btn.addEventListener("click", () => {
        updateState({ authority: item.key });
      });
      authorityCardsEl.appendChild(btn);
    }
  }

  function renderSpotCards() {
    const q = state.query.toLowerCase();
    const filtered = allSpots.filter((spot) => {
      const authName = spot.authority_name || "Unknown authority";
      if (state.authority !== "all" && authName !== state.authority) return false;
      if (state.severity !== "all" && spot.severity !== state.severity) return false;
      if (q) {
        const hay = `${spot.road_name || ""} ${authName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (state.sort === "road") {
        return (a.road_name || "Unnamed road").localeCompare(b.road_name || "Unnamed road");
      }
      if (state.sort === "authority") {
        return (a.authority_name || "").localeCompare(b.authority_name || "");
      }
      const rankDiff = (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0);
      if (rankDiff !== 0) return rankDiff;
      return (a.road_name || "").localeCompare(b.road_name || "");
    });

    filteredCountEl.textContent = `Showing ${filtered.length} of ${allSpots.length} confirmed spot${allSpots.length === 1 ? "" : "s"}`;
    cardsGridEl.replaceChildren();

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.style.gridColumn = "1 / -1";
      const title = document.createElement("p");
      title.className = "empty-title";
      title.textContent =
        allSpots.length === 0 ? "No public reports yet" : "No public spots match these filters";
      const desc = document.createElement("p");
      desc.className = "card-desc";
      desc.textContent =
        allSpots.length === 0
          ? "Report and confirm a pothole to publish the first road damage entry."
          : "Clear or adjust your search, authority, or severity filter to view other spots.";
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
        resetBtn.addEventListener("click", resetFilters);
        empty.appendChild(resetBtn);
      }
      cardsGridEl.appendChild(empty);
      return;
    }

    for (const spot of filtered) {
      const card = document.createElement("article");
      card.className = "public-spot-card";

      const media = document.createElement("div");
      media.className = "public-spot-media";
      if (spot.crop) {
        const img = document.createElement("img");
        img.src = spot.crop;
        img.width = 320;
        img.height = 240;
        img.loading = "lazy";
        img.alt = `Confirmed pothole crop on ${spot.road_name || "unnamed road"}`;
        media.appendChild(img);
      } else {
        const fallback = document.createElement("div");
        fallback.className = "public-spot-media-empty";
        fallback.textContent = spot.ai_confirmed ? "No crop preview" : NOT_CONFIRMED_BY_AI;
        media.appendChild(fallback);
      }

      const body = document.createElement("div");
      body.className = "public-spot-body";

      const head = document.createElement("div");
      head.className = "card-inline";
      const road = document.createElement("h3");
      road.className = "card-title";
      road.style.overflowWrap = "anywhere";
      road.textContent = spot.road_name || "Unnamed road";

      const sevPill = document.createElement("span");
      const sevCls =
        spot.severity === "severe"
          ? "pill-err"
          : spot.severity === "moderate"
            ? "pill-warn"
            : "pill-info";
      sevPill.className = `pill ${sevCls}`;
      sevPill.textContent = spot.severity[0].toUpperCase() + spot.severity.slice(1);
      head.append(road, sevPill);

      const authTag = document.createElement("span");
      authTag.className = "map-authority-tag";
      authTag.style.width = "fit-content";
      authTag.textContent = spot.authority_name || "Unknown authority";

      const coords = document.createElement("p");
      coords.className = "helper-text coord-mono";
      coords.style.margin = "0";
      coords.textContent = `${spot.lat.toFixed(5)}, ${spot.lon.toFixed(5)}`;

      const actions = document.createElement("div");
      actions.className = "action-row";
      actions.style.marginTop = "auto";

      const mapUrl = new URL("/", window.location.origin);
      mapUrl.searchParams.set("severity", spot.severity);
      if (spot.road_name) mapUrl.searchParams.set("q", spot.road_name);

      const locateLink = document.createElement("a");
      locateLink.className = "btn btn-secondary btn-sm";
      locateLink.href = `${mapUrl.pathname}${mapUrl.search}`;
      locateLink.textContent = "Locate on Map";

      const gmapsLink = document.createElement("a");
      gmapsLink.className = "btn btn-ghost btn-sm";
      gmapsLink.href = `https://maps.google.com/?q=${spot.lat.toFixed(5)},${spot.lon.toFixed(5)}`;
      gmapsLink.target = "_blank";
      gmapsLink.rel = "noopener noreferrer";
      gmapsLink.textContent = "Google Maps";

      actions.append(locateLink, gmapsLink);
      body.append(head, authTag, coords, actions);
      card.append(media, body);
      cardsGridEl.appendChild(card);
    }
  }

  function updateState(partial) {
    Object.assign(state, partial);
    syncControls();
    syncUrl(state);
    renderAuthoritySummary();
    renderSpotCards();
  }

  function resetFilters() {
    updateState({ query: "", authority: "all", severity: "all", sort: "severity" });
  }

  async function load() {
    btnReload.disabled = true;
    setScopeChip(totalChipEl, "Loading public reports…");
    renderSkeletonCards(cardsGridEl, 6, { withMedia: true });
    try {
      allSpots = await getMap();
      setScopeChip(
        totalChipEl,
        `${allSpots.length} confirmed public spot${allSpots.length === 1 ? "" : "s"}`,
      );
      populateAuthorities();
      syncControls();
      renderAuthoritySummary();
      renderSpotCards();
    } catch (error) {
      setScopeChip(totalChipEl, `Load failed: ${error.message}`);
      cardsGridEl.replaceChildren();
    } finally {
      btnReload.disabled = false;
    }
  }

  searchEl?.addEventListener("input", () => updateState({ query: searchEl.value.trim() }));
  authorityEl?.addEventListener("change", () => updateState({ authority: authorityEl.value }));
  severityEl?.addEventListener("change", () => updateState({ severity: severityEl.value }));
  sortEl?.addEventListener("change", () => updateState({ sort: sortEl.value }));
  btnReset?.addEventListener("click", resetFilters);
  btnReload?.addEventListener("click", load);

  syncControls();
  return { load };
}
