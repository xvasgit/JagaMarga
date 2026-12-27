// Public Roads & Reports directory coordinator backed strictly by GET /api/map:
// Composes Breakdown by Road Authority, Confirmed Public Spots, and Official Channels.

import { getMap } from "./api.js";
import { createAuthorityBreakdown } from "./components/authority-breakdown.js";
import { createChannelsDirectory } from "./components/channels-directory.js";
import { createPublicSpotsGrid } from "./components/public-spots-grid.js";
import { createErrorCard, setScopeChip } from "./lib/dom.js";
import { renderRoadsAuthoritySkeleton, renderRoadsGridSkeleton } from "./lib/skeletons.js";

export function initRoadsDirectory() {
  const totalChipEl = document.getElementById("roads-total-chip");
  const btnReload = document.getElementById("btn-reload-roads");

  let destroyed = false;
  let breakdown = null;
  let channels = null;

  const spotsGrid = createPublicSpotsGrid({
    onAuthorityChange: (authority) => breakdown?.setSelectedAuthority(authority),
  });

  breakdown = createAuthorityBreakdown({
    onSelectAuthority: (authority) => spotsGrid.setAuthority(authority),
    onOpenManualFilter: () => channels?.closeDropdown(),
  });

  channels = createChannelsDirectory({
    onOpenManualFilter: () => breakdown?.closeDropdown(),
  });

  async function load() {
    if (btnReload) btnReload.disabled = true;
    setScopeChip(totalChipEl, "Loading public reports…");
    renderRoadsAuthoritySkeleton(breakdown.container, 3);
    renderRoadsGridSkeleton(spotsGrid.gridEl, 6);
    channels.render();
    try {
      const spots = await getMap();
      if (destroyed) return;
      setScopeChip(
        totalChipEl,
        `${spots.length} confirmed public spot${spots.length === 1 ? "" : "s"}`,
      );
      const activeAuthority = spotsGrid.setData(spots);
      breakdown.setData(spots, activeAuthority);
    } catch (error) {
      if (destroyed) return;
      setScopeChip(totalChipEl, "Could not load public reports");
      breakdown.container?.replaceChildren();
      const errCard = createErrorCard({
        title: "Could not load public road directory",
        message: error.message || "Check your connection or verify the API server is running.",
        retryLabel: "Try Again",
        onRetry: load,
        secondaryHref: "/",
        secondaryLabel: "Open Road Map",
      });
      errCard.style.gridColumn = "1 / -1";
      spotsGrid.gridEl?.replaceChildren(errCard);
    } finally {
      if (!destroyed && btnReload) btnReload.disabled = false;
    }
  }

  btnReload?.addEventListener("click", load);

  return {
    load,
    destroy() {
      destroyed = true;
      breakdown.destroy();
      spotsGrid.destroy();
      channels.destroy();
    },
  };
}
