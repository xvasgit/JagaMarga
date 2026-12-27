// Official Road Authority Channels directory list on "/roads/":
// Searchable, quick-filterable, manual-filterable open-sided table with responsive pagination.

import { createFilterDropdown } from "./filter-dropdown.js";
import { createPaginationBar, onTablePageSizeChange, paginateItems } from "./pagination.js";

// Official channels catalog kept in step with authority/channels.json
const OFFICIAL_CHANNELS = [
  {
    authority: "Dinas Bina Marga DKI Jakarta",
    coverage: "City roads in Jakarta",
    channels: "WhatsApp / JAKI / SP4N-LAPOR",
    tags: ["whatsapp", "sp4n", "other"],
    region: "jakarta",
  },
  {
    authority: "Kementerian PU",
    coverage: "National roads, such as Jalan Transyogi",
    channels: "WhatsApp / SP4N-LAPOR",
    tags: ["whatsapp", "sp4n"],
    region: "national",
  },
  {
    authority: "Dinas BMPR Provinsi Jawa Barat",
    coverage: "Provincial roads, such as Lembang–Ciater–Subang",
    channels: "Teman Jabar / SP4N-LAPOR",
    tags: ["sp4n", "other"],
    region: "west_java",
  },
  {
    authority: "Dinas PUPR Kabupaten Bogor",
    coverage: "Regency public roads in Gunung Putri",
    channels: "SP4N-LAPOR",
    tags: ["sp4n"],
    region: "west_java",
  },
  {
    authority: "Kota Tangerang Selatan",
    coverage: "Jalan Raya Rawa Buntu and Jalan Ciater Barat",
    channels: "SP4N-LAPOR",
    tags: ["sp4n"],
    region: "tangsel",
  },
  {
    authority: "Toll Road Operators",
    coverage: "Toll roads in covered areas",
    channels: "SP4N-LAPOR",
    tags: ["sp4n"],
    region: "toll_estate",
  },
  {
    authority: "Local City / Regency Governments",
    coverage: "Other public roads across Indonesia",
    channels: "SP4N-LAPOR",
    tags: ["sp4n"],
    region: "nationwide",
  },
];

export function createChannelsDirectory({ onOpenManualFilter }) {
  const searchEl = document.getElementById("channels-search");
  const filterBtns = document.querySelectorAll("[data-channel-filter]");
  const listEl = document.getElementById("channels-ref-list");
  const btnManual = document.getElementById("btn-channels-manual-filter");
  const manualBadgeEl = document.getElementById("channels-manual-badge");
  const manualMenuEl = document.getElementById("channels-manual-menu");
  const btnClose = document.getElementById("btn-close-channels-filter");
  const btnApply = document.getElementById("btn-apply-channels-filter");
  const btnReset = document.getElementById("btn-reset-channels-filter");
  const typeSelectEl = document.getElementById("channels-type-select");
  const regionSelectEl = document.getElementById("channels-region-select");
  const sortSelectEl = document.getElementById("channels-sort-select");

  let query = "";
  let filter = "all";
  let region = "all";
  let sortBy = "default";
  let page = 1;

  const dropdown = createFilterDropdown({
    triggerBtn: btnManual,
    menuEl: manualMenuEl,
    closeBtn: btnClose,
    applyBtn: btnApply,
    focusOnOpen: typeSelectEl,
    onBeforeOpen: onOpenManualFilter,
  });

  function syncControls() {
    for (const b of filterBtns) {
      const isAct = b.dataset.channelFilter === filter;
      b.classList.toggle("is-active", isAct);
      b.setAttribute("aria-pressed", String(isAct));
    }
    if (typeSelectEl) typeSelectEl.value = filter;
    if (regionSelectEl) regionSelectEl.value = region;
    if (sortSelectEl) sortSelectEl.value = sortBy;
    if (searchEl && searchEl.value !== query) searchEl.value = query;

    const manualCount = (region !== "all" ? 1 : 0) + (sortBy !== "default" ? 1 : 0);
    if (manualBadgeEl) {
      manualBadgeEl.hidden = manualCount === 0;
      manualBadgeEl.textContent = String(manualCount);
    }
  }

  function render() {
    if (!listEl) return;
    listEl.replaceChildren();

    const q = query.toLowerCase();
    const filtered = OFFICIAL_CHANNELS.filter((item) => {
      if (filter !== "all" && !item.tags.includes(filter)) return false;
      if (region !== "all" && item.region !== region) return false;
      if (q) {
        const hay = `${item.authority} ${item.coverage} ${item.channels}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === "authority") {
      filtered.sort((a, b) => a.authority.localeCompare(b.authority));
    } else if (sortBy === "channels") {
      filtered.sort((a, b) => a.channels.localeCompare(b.channels));
    }

    const tableWrap = document.createElement("div");
    tableWrap.className = "manage-table-wrap is-open-sides";

    const head = document.createElement("div");
    head.className = "manage-table-head is-channels";
    head.innerHTML =
      "<span>Road Authority</span><span>Covered Roads</span><span>Official Channels</span>";

    const rowsEl = document.createElement("div");
    rowsEl.className = "manage-table-rows";

    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.style.padding = "1.25rem";
      const p = document.createElement("p");
      p.className = "card-desc";
      p.style.margin = "0";
      p.textContent = "No official road authorities match your search or channel filter.";
      empty.appendChild(p);
      rowsEl.appendChild(empty);
      tableWrap.append(head, rowsEl);
      listEl.appendChild(tableWrap);
      return;
    }

    const paged = paginateItems(filtered, page);
    page = paged.page;

    for (const item of paged.slice) {
      const row = document.createElement("div");
      row.className = "manage-row is-channels is-static-row";

      const title = document.createElement("strong");
      title.className = "manage-row-title";
      title.textContent = item.authority;

      const coverage = document.createElement("span");
      coverage.className = "manage-row-sub";
      coverage.textContent = item.coverage;

      const channels = document.createElement("span");
      channels.className = "channel-ref-meta";
      channels.textContent = item.channels;

      row.append(title, coverage, channels);
      rowsEl.appendChild(row);
    }

    tableWrap.append(head, rowsEl);
    const pager = createPaginationBar({
      ...paged,
      label: "authorities",
      onPageChange: (nextPage) => {
        page = nextPage;
        render();
      },
    });
    if (pager) tableWrap.appendChild(pager);
    listEl.appendChild(tableWrap);
  }

  searchEl?.addEventListener("input", () => {
    query = searchEl.value.trim();
    page = 1;
    render();
  });
  for (const btn of filterBtns) {
    btn.addEventListener("click", () => {
      filter = btn.dataset.channelFilter || "all";
      page = 1;
      syncControls();
      render();
    });
  }
  btnReset?.addEventListener("click", () => {
    query = "";
    filter = "all";
    region = "all";
    sortBy = "default";
    page = 1;
    syncControls();
    render();
  });
  typeSelectEl?.addEventListener("change", () => {
    filter = typeSelectEl.value;
    page = 1;
    syncControls();
    render();
  });
  regionSelectEl?.addEventListener("change", () => {
    region = regionSelectEl.value;
    page = 1;
    syncControls();
    render();
  });
  sortSelectEl?.addEventListener("change", () => {
    sortBy = sortSelectEl.value;
    page = 1;
    syncControls();
    render();
  });

  const unsubResize = onTablePageSizeChange(() => render());
  syncControls();
  render();

  return {
    render,
    closeDropdown: () => dropdown.close(),
    destroy() {
      unsubResize();
      dropdown.destroy();
    },
  };
}
