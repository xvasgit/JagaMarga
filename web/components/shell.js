// Shared application shell across all 5 routes (/, /roads/, /capture/, /reports/, /about/):
// - Desktop (>= 880px): Permanent left Civic Teal navigation rail (collapsed 72px icon-only by default;
//   clicking the rail logo expands/collapses feature labels). Active route has flat full-width orange overhang.
// - Topbar: Clickable JagaMarga brand (-> "/") + right API status pill.
// - Mobile (< 880px): Civic Teal 5-slot bottom bar (Map | Roads | [Camera FAB] | Reports | About).

import { currentTrip, getMap, getTrip } from "../api.js";
import { loadCachedReports } from "../lib/storage.js";

const ROUTE_URLS = {
  map: "/",
  roads: "/roads/",
  capture: "/capture/",
  reports: "/reports/",
  about: "/about/",
};

function iconSvg(pathD, extraClass = "") {
  return `<svg class="icon ${extraClass}" viewBox="0 0 24 24" aria-hidden="true"><path d="${pathD}" fill="currentColor"/></svg>`;
}

const ICONS = {
  brand: "M4.5 20 8.7 4h6.6l4.2 16h-4l-.9-3.8H9.4L8.5 20h-4Zm6-7.2h3l-.7-3.4h-1.6l-.7 3.4Z",
  map: "M15 5.1 9 3 3 5.2v15.7l6-2.1 6 2.1 6-2.2V3l-6 2.1ZM9 5.2l4 1.4v12.2l-4-1.4V5.2Zm-4 1.4 2-.7v12.2l-2 .7V6.6Zm14 10.8-2 .7V5.9l2-.7v12.2Z",
  roads: "M4 5h16v2H4V5Zm0 6h16v2H4v-2Zm0 6h10v2H4v-2Zm12.5-1.5 4 3.5-4 3.5v-7Z",
  camera: "M9 4 7.17 6H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-3.17L15 4H9Zm3 13a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9Z",
  reports: "M6 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6H6Zm7 1.5L18.5 9H13V3.5ZM8 13h8v2H8v-2Zm0 4h5v2H8v-2Z",
  about: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 15h-2v-6h2v6Zm0-8h-2V7h2v2Z",
  warn: "M12 3 2 20h20L12 3Zm0 4.2 6.5 10.8h-13L12 7.2Zm-1 3.8v4h2v-4h-2Zm0 5v2h2v-2h-2Z",
};

export function mountShell(activeRoute) {
  const headerSlot = document.getElementById("shell-header");
  const mobileNavSlot = document.getElementById("shell-mobile-nav");

  const activeClass = (route) => (route === activeRoute ? " is-active" : "");
  const ariaCurrent = (route) => (route === activeRoute ? ' aria-current="page"' : "");

  function replaceSlotWithHtml(slot, html) {
    if (!slot) return;
    const tpl = document.createElement("template");
    tpl.innerHTML = html.trim();
    slot.replaceWith(tpl.content);
  }

  replaceSlotWithHtml(
    headerSlot,
    `
      <div id="route-progress" class="route-progress" aria-hidden="true"></div>

      <div id="rail-backdrop" class="rail-backdrop" aria-hidden="true"></div>
      <aside id="side-rail" class="side-rail" aria-label="Primary navigation">
        <button
          type="button"
          id="btn-rail-toggle"
          class="rail-brand-toggle"
          aria-label="Toggle navigation labels"
          aria-expanded="false"
          aria-controls="side-rail-nav"
          title="Expand or collapse menu"
        >
          <span class="rail-logo-badge" aria-hidden="true">${iconSvg(ICONS.brand, "icon-brand")}</span>
          <span class="rail-brand-text" translate="no">JagaMarga</span>
        </button>

        <nav id="side-rail-nav" class="rail-nav" aria-label="Dashboard sections">
          <a
            href="${ROUTE_URLS.map}"
            class="rail-link${activeClass("map")}"${ariaCurrent("map")}
            title="Road Damage Map"
          >
            <span class="rail-icon-wrap">${iconSvg(ICONS.map)}</span>
            <span class="rail-label">Road Damage Map</span>
          </a>

          <a
            href="${ROUTE_URLS.roads}"
            class="rail-link${activeClass("roads")}"${ariaCurrent("roads")}
            title="Public Roads & Reports"
          >
            <span class="rail-icon-wrap">${iconSvg(ICONS.roads)}</span>
            <span class="rail-label">Public Roads</span>
          </a>

          <a
            href="${ROUTE_URLS.capture}"
            class="rail-link${activeClass("capture")}"${ariaCurrent("capture")}
            title="Report a Pothole"
          >
            <span class="rail-icon-wrap">${iconSvg(ICONS.camera)}</span>
            <span class="rail-label">Report a Pothole</span>
          </a>

          <a
            href="${ROUTE_URLS.reports}"
            class="rail-link${activeClass("reports")}"${ariaCurrent("reports")}
            title="My Reports & Review"
          >
            <span class="rail-icon-wrap">
              ${iconSvg(ICONS.reports)}
              <span class="rail-dot-badge trip-badge" hidden>0</span>
            </span>
            <span class="rail-label">My Reports</span>
            <span class="nav-badge rail-inline-badge trip-badge" hidden>0</span>
          </a>

          <a
            href="${ROUTE_URLS.about}"
            class="rail-link${activeClass("about")}"${ariaCurrent("about")}
            title="About JagaMarga"
          >
            <span class="rail-icon-wrap">${iconSvg(ICONS.about)}</span>
            <span class="rail-label">About JagaMarga</span>
          </a>
        </nav>
      </aside>

      <header class="topbar">
        <div class="topbar-inner">
          <div class="topbar-left">
            <a href="${ROUTE_URLS.map}" class="brand-btn" aria-label="JagaMarga home, Road Damage Map">
              <span class="brand-mark" aria-hidden="true">${iconSvg(ICONS.brand, "icon-brand")}</span>
              <span class="brand-copy">
                <span class="brand-title" translate="no">JagaMarga</span>
                <span class="brand-subtitle">Jakarta, Depok &amp; Bekasi</span>
              </span>
            </a>
          </div>

          <div class="topbar-right">
            <span id="api-status" class="pill pill-neutral" role="status" aria-live="polite">
              <span class="status-dot" aria-hidden="true"></span>
              <span>Checking API…</span>
            </span>
          </div>
        </div>
      </header>

      <div id="https-banner" class="banner banner-warn" role="alert" hidden>
        <div class="banner-inner">
          ${iconSvg(ICONS.warn)}
          <p>
            Camera, GPS, and Wake Lock require <strong>HTTPS</strong> on phones. Open this app via a
            Cloudflare Tunnel URL (or <code>localhost</code> on desktop). Gallery uploads work anytime.
          </p>
        </div>
      </div>
    `,
  );

  replaceSlotWithHtml(
    mobileNavSlot,
    `
      <nav class="mobile-nav" aria-label="Mobile navigation">
        <a href="${ROUTE_URLS.map}" class="mobile-nav-btn${activeClass("map")}"${ariaCurrent("map")}>
          ${iconSvg(ICONS.map)}
          <span>Map</span>
        </a>

        <a href="${ROUTE_URLS.roads}" class="mobile-nav-btn${activeClass("roads")}"${ariaCurrent("roads")}>
          ${iconSvg(ICONS.roads)}
          <span>Public</span>
        </a>

        <div class="mobile-fab-slot">
          <a
            href="${ROUTE_URLS.capture}"
            class="mobile-fab-btn${activeClass("capture")}"${ariaCurrent("capture")}
            aria-label="Report a pothole with camera or gallery"
          >
            ${iconSvg(ICONS.camera, "icon-fab")}
          </a>
          <span class="mobile-fab-label" aria-hidden="true">Report</span>
        </div>

        <a href="${ROUTE_URLS.reports}" class="mobile-nav-btn${activeClass("reports")}"${ariaCurrent("reports")}>
          ${iconSvg(ICONS.reports)}
          <span>My Reports</span>
          <span class="nav-badge trip-badge" hidden>0</span>
        </a>

        <a href="${ROUTE_URLS.about}" class="mobile-nav-btn${activeClass("about")}"${ariaCurrent("about")}>
          ${iconSvg(ICONS.about)}
          <span>About</span>
        </a>
      </nav>
    `,
  );

  const routeProgressEl = document.getElementById("route-progress");
  const apiStatusEl = document.getElementById("api-status");
  const httpsBannerEl = document.getElementById("https-banner");
  const sideRailEl = document.getElementById("side-rail");
  const btnRailToggle = document.getElementById("btn-rail-toggle");
  const railBackdropEl = document.getElementById("rail-backdrop");

  let railExpanded = false;

  function setRailExpanded(expanded, { restoreFocus = false } = {}) {
    if (!sideRailEl || !btnRailToggle) return;
    railExpanded = expanded;
    sideRailEl.classList.toggle("is-expanded", expanded);
    railBackdropEl?.classList.toggle("is-open", expanded);
    btnRailToggle.setAttribute("aria-expanded", String(expanded));
    if (!expanded && restoreFocus) {
      btnRailToggle.focus();
    }
  }

  function startRouteLoading() {
    if (routeProgressEl) {
      routeProgressEl.classList.remove("is-done");
      routeProgressEl.classList.add("is-loading");
    }
    const main = document.querySelector(".main-content");
    if (main) main.classList.add("is-leaving");
  }

  document.addEventListener("click", (event) => {
    const link = event.target.closest("a[href]");
    if (!link) return;
    if (link.target === "_blank" || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const href = link.getAttribute("href");
    if (href && href.startsWith("/") && href !== location.pathname) {
      event.preventDefault();
      if (link.classList.contains("rail-link")) {
        for (const item of document.querySelectorAll(".rail-link.is-active")) {
          item.classList.remove("is-active");
        }
        link.classList.add("is-active");
      } else if (link.classList.contains("mobile-nav-btn")) {
        for (const item of document.querySelectorAll(".mobile-nav-btn.is-active")) {
          item.classList.remove("is-active");
        }
        link.classList.add("is-active");
      }
      setRailExpanded(false);
      startRouteLoading();

      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (reduced) {
        window.location.href = href;
      } else {
        setTimeout(() => {
          window.location.href = href;
        }, 125);
      }
    }
  });

  window.addEventListener("pageshow", () => {
    if (routeProgressEl) {
      routeProgressEl.classList.remove("is-loading", "is-done");
    }
    const main = document.querySelector(".main-content");
    if (main) main.classList.remove("is-leaving");
  });

  btnRailToggle?.addEventListener("click", () => setRailExpanded(!railExpanded));
  railBackdropEl?.addEventListener("click", () => setRailExpanded(false));

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && railExpanded) {
      event.preventDefault();
      setRailExpanded(false, { restoreFocus: true });
    }
  });

  const isLocal =
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1" ||
    location.hostname === "[::1]";
  if (httpsBannerEl && !window.isSecureContext && !isLocal) {
    httpsBannerEl.hidden = false;
  }

  function updateTripBadges(count) {
    for (const badge of document.querySelectorAll(".trip-badge")) {
      if (count == null || count === 0) {
        badge.hidden = true;
      } else {
        badge.hidden = false;
        badge.textContent = String(count);
        badge.setAttribute("aria-label", `${count} spots in your current trip`);
      }
    }
  }

  function setApiBadge(label, tone, title = "") {
    if (!apiStatusEl) return;
    apiStatusEl.className = `pill pill-${tone}`;
    apiStatusEl.title = title;
    apiStatusEl.replaceChildren();
    const dot = document.createElement("span");
    dot.className = "status-dot";
    dot.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = label;
    apiStatusEl.append(dot, text);
  }

  async function refreshApiHealth() {
    try {
      const spots = await getMap();
      setApiBadge(`API ready (${spots.length})`, "ok");
    } catch (error) {
      setApiBadge("API offline", "err", error.message);
    }
  }

  async function refreshBadgesFromSavedTrip() {
    const saved = currentTrip();
    if (!saved?.trip_id) {
      updateTripBadges(null);
      return;
    }
    try {
      const trip = await getTrip(saved.trip_id);
      const cachedReports = loadCachedReports(saved.trip_id);
      updateTripBadges(Math.max(trip.spots.length, cachedReports.length));
    } catch {
      updateTripBadges(null);
    }
  }

  refreshApiHealth();
  refreshBadgesFromSavedTrip();

  return {
    refreshApiHealth,
    updateReviewBadges: updateTripBadges,
    updateTripBadges,
    startRouteLoading,
    collapseRail: () => setRailExpanded(false),
  };
}
