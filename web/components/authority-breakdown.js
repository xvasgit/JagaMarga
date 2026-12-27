// Breakdown by Road Authority strip on "/roads/":
// Single-row horizontal scroll strip with search, severity quick filter,
// and Manual Filter dropdown (severity, sort, min/max spots).

import { createFilterDropdown } from "./filter-dropdown.js";

export function createAuthorityBreakdown({ onSelectAuthority, onOpenManualFilter }) {
  const authorityCardsEl = document.getElementById("roads-authority-cards");
  const btnPrev = document.getElementById("btn-auth-prev");
  const btnNext = document.getElementById("btn-auth-next");
  const searchEl = document.getElementById("auth-breakdown-search");
  const filterBtns = document.querySelectorAll("[data-auth-filter]");
  const btnManual = document.getElementById("btn-auth-manual-filter");
  const manualBadgeEl = document.getElementById("auth-manual-badge");
  const manualMenuEl = document.getElementById("auth-manual-menu");
  const btnClose = document.getElementById("btn-close-auth-filter");
  const btnApply = document.getElementById("btn-apply-auth-filter");
  const btnReset = document.getElementById("btn-reset-auth-filter");
  const sevSelectEl = document.getElementById("auth-sev-select");
  const sortSelectEl = document.getElementById("auth-sort-select");
  const minSpotsEl = document.getElementById("auth-min-spots");
  const maxSpotsEl = document.getElementById("auth-max-spots");

  let allSpots = [];
  let selectedAuthority = "all";
  let query = "";
  let sevFilter = "all";
  let sortBy = "total";
  let minSpots = "";
  let maxSpots = "";

  const dropdown = createFilterDropdown({
    triggerBtn: btnManual,
    menuEl: manualMenuEl,
    closeBtn: btnClose,
    applyBtn: btnApply,
    focusOnOpen: sevSelectEl,
    onBeforeOpen: onOpenManualFilter,
  });

  function syncControls() {
    for (const b of filterBtns) {
      const isAct = b.dataset.authFilter === sevFilter;
      b.classList.toggle("is-active", isAct);
      b.setAttribute("aria-pressed", String(isAct));
    }
    if (sevSelectEl) sevSelectEl.value = sevFilter;
    if (sortSelectEl) sortSelectEl.value = sortBy;
    if (minSpotsEl && minSpotsEl.value !== minSpots) minSpotsEl.value = minSpots;
    if (maxSpotsEl && maxSpotsEl.value !== maxSpots) maxSpotsEl.value = maxSpots;
    if (searchEl && searchEl.value !== query) searchEl.value = query;

    const manualCount =
      (sortBy !== "total" ? 1 : 0) + (minSpots !== "" ? 1 : 0) + (maxSpots !== "" ? 1 : 0);
    if (manualBadgeEl) {
      manualBadgeEl.hidden = manualCount === 0;
      manualBadgeEl.textContent = String(manualCount);
    }
  }

  function render() {
    if (!authorityCardsEl) return;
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

    const q = query.toLowerCase();
    const minVal = minSpots !== "" ? Number.parseInt(minSpots, 10) : null;
    const maxVal = maxSpots !== "" ? Number.parseInt(maxSpots, 10) : null;
    const hasMin = minVal !== null && Number.isFinite(minVal) && minVal >= 0;
    const hasMax = maxVal !== null && Number.isFinite(maxVal) && maxVal >= 0;

    const authorityEntries = [...grouped.values()]
      .filter((entry) => {
        if (sevFilter === "severe" && entry.severe === 0) return false;
        if (sevFilter === "moderate" && entry.moderate === 0) return false;
        if (sevFilter === "minor" && entry.minor === 0) return false;
        if (hasMin && entry.total < minVal) return false;
        if (hasMax && entry.total > maxVal) return false;
        if (q && !entry.name.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === "name") return a.name.localeCompare(b.name);
        if (sortBy === "severe") {
          return b.severe - a.severe || b.total - a.total || a.name.localeCompare(b.name);
        }
        return b.total - a.total || a.name.localeCompare(b.name);
      })
      .map((x) => ({ ...x, key: x.name }));

    const allCard = {
      key: "all",
      name: "All Authorities",
      total: allSpots.length,
      severe: allSpots.filter((s) => s.severity === "severe").length,
      moderate: allSpots.filter((s) => s.severity === "moderate").length,
      minor: allSpots.filter((s) => s.severity === "minor").length,
    };

    const showAllCard =
      (!q || allCard.name.toLowerCase().includes(q)) &&
      (sevFilter === "all" || allCard[sevFilter] > 0) &&
      (!hasMin || allCard.total >= minVal) &&
      (!hasMax || allCard.total <= maxVal);

    const items = [...(showAllCard ? [allCard] : []), ...authorityEntries];

    if (items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.style.padding = "1rem";
      empty.style.minWidth = "100%";
      const p = document.createElement("p");
      p.className = "card-desc";
      p.style.margin = "0";
      p.textContent =
        allSpots.length === 0
          ? "No road authorities with confirmed spots yet."
          : "No road authorities match your breakdown search or filter.";
      empty.appendChild(p);
      authorityCardsEl.appendChild(empty);
      return;
    }

    for (const item of items) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `authority-summary-card${selectedAuthority === item.key ? " is-active" : ""}`;
      btn.setAttribute("aria-pressed", String(selectedAuthority === item.key));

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
      btn.addEventListener("click", () => onSelectAuthority?.(item.key));
      authorityCardsEl.appendChild(btn);
    }
  }

  btnPrev?.addEventListener("click", () => {
    authorityCardsEl?.scrollBy({ left: -280, behavior: "smooth" });
  });
  btnNext?.addEventListener("click", () => {
    authorityCardsEl?.scrollBy({ left: 280, behavior: "smooth" });
  });
  searchEl?.addEventListener("input", () => {
    query = searchEl.value.trim();
    render();
  });
  for (const btn of filterBtns) {
    btn.addEventListener("click", () => {
      sevFilter = btn.dataset.authFilter || "all";
      syncControls();
      render();
    });
  }
  btnReset?.addEventListener("click", () => {
    query = "";
    sevFilter = "all";
    sortBy = "total";
    minSpots = "";
    maxSpots = "";
    syncControls();
    render();
  });
  sevSelectEl?.addEventListener("change", () => {
    sevFilter = sevSelectEl.value;
    syncControls();
    render();
  });
  sortSelectEl?.addEventListener("change", () => {
    sortBy = sortSelectEl.value;
    syncControls();
    render();
  });
  minSpotsEl?.addEventListener("input", () => {
    minSpots = minSpotsEl.value.trim();
    syncControls();
    render();
  });
  maxSpotsEl?.addEventListener("input", () => {
    maxSpots = maxSpotsEl.value.trim();
    syncControls();
    render();
  });

  syncControls();

  return {
    container: authorityCardsEl,
    setData(spots, activeAuthority) {
      allSpots = spots;
      selectedAuthority = activeAuthority;
      render();
    },
    setSelectedAuthority(activeAuthority) {
      selectedAuthority = activeAuthority;
      render();
    },
    closeDropdown: () => dropdown.close(),
    destroy() {
      dropdown.destroy();
    },
  };
}
