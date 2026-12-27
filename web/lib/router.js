// Persistent client-side SPA router across the 5 main routes:
// "/", "/roads/", "/capture/", "/reports/", and "/about/".
// Keeps the topbar, desktop side rail, and mobile bottom bar mounted permanently without
// full-page server reloads, while rendering page-specific skeletons during transitions.

import { confirmDialog } from "../components/confirm-modal.js";
import { mountShell } from "../components/shell.js";
import { createErrorCard, prefersReducedMotion } from "./dom.js";
import { buildRouteSkeletonHtml } from "./skeletons.js";

const LEAFLET_CSS_URL = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const LEAFLET_CSS_SRI = "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=";
const LEAFLET_JS_URL = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
const LEAFLET_JS_SRI = "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=";

const ROUTES = {
  map: {
    path: "/",
    order: 0,
    title: "JagaMarga — Road Damage Map",
    needsLeaflet: true,
    mainClass: "main-content is-full-bleed",
    loader: () => import("../routes/map.js"),
  },
  roads: {
    path: "/roads/",
    order: 1,
    title: "Public Roads & Reports — JagaMarga",
    needsLeaflet: false,
    mainClass: "main-content is-full-bleed",
    loader: () => import("../routes/roads.js"),
  },
  capture: {
    path: "/capture/",
    order: 2,
    title: "Report a Pothole — JagaMarga",
    needsLeaflet: false,
    mainClass: "main-content is-full-bleed",
    loader: () => import("../routes/capture.js"),
  },
  reports: {
    path: "/reports/",
    order: 3,
    navKey: "reports",
    title: "My Reports — JagaMarga",
    needsLeaflet: false,
    mainClass: "main-content is-full-bleed",
    loader: () => import("../routes/reports.js"),
  },
  review: {
    path: "/reports/review/",
    order: 3.1,
    navKey: "reports",
    title: "Review & Confirm Spots — JagaMarga",
    needsLeaflet: true,
    mainClass: "main-content is-full-bleed",
    loader: () => import("../routes/review.js"),
  },
  "report-detail": {
    path: "/reports/detail/",
    order: 3.2,
    navKey: "reports",
    title: "Report Detail — JagaMarga",
    needsLeaflet: false,
    mainClass: "main-content is-full-bleed",
    loader: () => import("../routes/report-detail.js"),
  },
  about: {
    path: "/about/",
    order: 4,
    title: "About JagaMarga — How It Works",
    needsLeaflet: false,
    mainClass: "main-content about-main",
    loader: () => import("../routes/about.js"),
  },
};

const MIN_SKELETON_MS = 160;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function resolveRoute(pathname) {
  const clean = (pathname || "/").replace(/\/index\.html$/i, "/");
  if (clean === "/" || clean === "") return "map";
  if (clean === "/roads" || clean === "/roads/") return "roads";
  if (clean === "/capture" || clean === "/capture/") return "capture";
  if (clean === "/reports/review" || clean === "/reports/review/") return "review";
  if (clean === "/reports/detail" || clean === "/reports/detail/") return "report-detail";
  if (clean === "/reports" || clean === "/reports/") return "reports";
  if (clean === "/about" || clean === "/about/") return "about";
  return null;
}

const templateCache = new Map();
let leafletPromise = null;
let shellInstance = null;
let activeRoute = null;
let activeHref = window.location.href;
let activeController = null;
let navToken = 0;
let initialized = false;

function ensureLeaflet() {
  if (typeof window.L !== "undefined") return Promise.resolve();
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve) => {
    const done = () => resolve();
    const timeoutId = setTimeout(done, 4500);
    const finish = () => {
      clearTimeout(timeoutId);
      done();
    };

    if (!document.querySelector('link[href*="leaflet"]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = LEAFLET_CSS_URL;
      link.integrity = LEAFLET_CSS_SRI;
      link.crossOrigin = "";
      document.head.appendChild(link);
    }

    const existingScript = document.querySelector('script[src*="leaflet"]');
    if (existingScript) {
      if (typeof window.L !== "undefined") {
        finish();
        return;
      }
      existingScript.addEventListener("load", finish, { once: true });
      existingScript.addEventListener("error", finish, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = LEAFLET_JS_URL;
    script.integrity = LEAFLET_JS_SRI;
    script.crossOrigin = "";
    script.async = true;
    script.addEventListener("load", finish, { once: true });
    script.addEventListener("error", finish, { once: true });
    document.head.appendChild(script);
  });

  return leafletPromise;
}

async function fetchRouteTemplate(route) {
  if (templateCache.has(route)) return templateCache.get(route);

  const meta = ROUTES[route];
  const response = await fetch(meta.path, { headers: { Accept: "text/html" } });
  if (!response.ok) {
    throw new Error(`Could not load page (${response.status})`);
  }
  const html = await response.text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const parsedMain = doc.getElementById("main-content");
  if (!parsedMain) throw new Error("Page layout missing main region");

  const entry = {
    title: doc.title || meta.title,
    bodyClass: doc.body?.className || "",
    mainClass: parsedMain.className || meta.mainClass,
    mainHtml: parsedMain.innerHTML,
  };
  templateCache.set(route, entry);
  return entry;
}

function syncAboutChrome(isAbout) {
  document.body.classList.toggle("page-about", isAbout);
  const shellEl = document.querySelector(".app-shell");
  const mainEl = document.getElementById("main-content");
  if (!shellEl || !mainEl) return;

  const existing = shellEl.querySelectorAll(".about-edge-fade");
  if (isAbout) {
    if (existing.length === 0) {
      const topFade = document.createElement("div");
      topFade.className = "about-edge-fade is-top";
      topFade.setAttribute("aria-hidden", "true");
      const bottomFade = document.createElement("div");
      bottomFade.className = "about-edge-fade is-bottom";
      bottomFade.setAttribute("aria-hidden", "true");
      mainEl.before(topFade, bottomFade);
    }
  } else {
    for (const el of existing) el.remove();
  }
}

function showRouteSkeleton(route) {
  const mainEl = document.getElementById("main-content");
  if (!mainEl) return;
  const meta = ROUTES[route];
  syncAboutChrome(route === "about");
  mainEl.className = meta.mainClass;
  mainEl.innerHTML = buildRouteSkeletonHtml(route);
}

function showRouteError(message, href) {
  const mainEl = document.getElementById("main-content");
  if (!mainEl) return;
  syncAboutChrome(false);
  mainEl.className = "main-content";
  mainEl.replaceChildren(
    createErrorCard({
      title: "Could not load this page",
      message,
      retryLabel: "Reload Page",
      onRetry: () => {
        window.location.href = href;
      },
      secondaryHref: "/",
      secondaryLabel: "Back to Road Map",
    }),
  );
}

function cleanupCurrentController() {
  if (!activeController) return;
  try {
    activeController.destroy?.();
  } catch {
    // Ignore cleanup errors so navigation always succeeds.
  }
  activeController = null;
}

async function mountRouteController(route, token) {
  const meta = ROUTES[route];
  if (meta.needsLeaflet) {
    await ensureLeaflet();
    if (token !== navToken) return;
  }
  const mod = await meta.loader();
  if (token !== navToken) return;
  activeController = (await mod.mount(shellInstance)) || null;
}

export async function navigate(rawHref, { pushHistory = true } = {}) {
  const targetUrl = new URL(rawHref, window.location.origin);
  if (targetUrl.origin !== window.location.origin) {
    window.location.href = targetUrl.href;
    return;
  }

  const nextRoute = resolveRoute(targetUrl.pathname);
  if (!nextRoute) {
    window.location.href = targetUrl.href;
    return;
  }

  const sameUrl =
    nextRoute === activeRoute &&
    targetUrl.search === window.location.search &&
    targetUrl.hash === window.location.hash;
  if (sameUrl) {
    shellInstance?.collapseRail();
    return;
  }

  if (activeController?.canLeave && !activeController.canLeave()) {
    const confirmed = await confirmDialog({
      title: "AI Analysis Still Running",
      message:
        "Pothole detection and severity analysis are still in progress. Leave this page now and stop waiting?",
      confirmLabel: "Leave Page",
      cancelLabel: "Stay & Wait",
      tone: "warn",
    });
    if (!confirmed) {
      if (!pushHistory) {
        window.history.pushState({ route: activeRoute }, "", activeHref);
      }
      return;
    }
  }

  const myToken = ++navToken;
  shellInstance?.collapseRail();
  shellInstance?.setActiveRoute(ROUTES[nextRoute].navKey || nextRoute);
  shellInstance?.startRouteLoading();

  cleanupCurrentController();

  if (pushHistory) {
    window.history.pushState({ route: nextRoute }, "", `${targetUrl.pathname}${targetUrl.search}${targetUrl.hash}`);
  }

  activeRoute = nextRoute;
  activeHref = window.location.href;

  const meta = ROUTES[nextRoute];
  const reduceMotion = prefersReducedMotion();

  // Switch immediately into the route-specific skeleton (keeping the dark Civic Teal header band
  // continuous with zero opacity-0 white flash) while loading the route template & module.
  showRouteSkeleton(nextRoute);
  window.scrollTo({ top: 0, behavior: "auto" });

  try {
    const [template] = await Promise.all([
      fetchRouteTemplate(nextRoute),
      meta.needsLeaflet ? ensureLeaflet() : Promise.resolve(),
      meta.loader(),
      reduceMotion ? Promise.resolve() : wait(MIN_SKELETON_MS),
    ]);
    if (myToken !== navToken) return;

    const currentMain = document.getElementById("main-content");
    if (!currentMain) return;

    document.title = template.title;
    syncAboutChrome(nextRoute === "about");
    currentMain.className = template.mainClass;
    currentMain.classList.remove("is-route-settling");
    currentMain.innerHTML = template.mainHtml;

    // Gentle non-flashing content settle (keeps page-band solid; never drops to opacity: 0).
    if (!reduceMotion) {
      void currentMain.offsetWidth;
      currentMain.classList.add("is-route-settling");
    }

    await mountRouteController(nextRoute, myToken);
    if (myToken !== navToken) return;

    shellInstance?.finishRouteLoading();
  } catch (error) {
    if (myToken !== navToken) return;
    shellInstance?.finishRouteLoading();
    showRouteError(error.message || "Unexpected navigation error.", targetUrl.href);
  }
}

export async function bootApp(initialRoute) {
  if (initialized) return;
  initialized = true;

  const route = ROUTES[initialRoute] ? initialRoute : resolveRoute(window.location.pathname) || "map";
  activeRoute = route;

  // Snapshot the clean initial <main> template before any controller mutates its DOM.
  const initialMain = document.getElementById("main-content");
  if (initialMain) {
    templateCache.set(route, {
      title: document.title || ROUTES[route].title,
      bodyClass: document.body?.className || "",
      mainClass: initialMain.className || ROUTES[route].mainClass,
      mainHtml: initialMain.innerHTML,
    });
  }

  // Mount persistent client-side shell immediately so topbar + navbar are always visible
  // even before heavier route modules or Leaflet finish loading.
  shellInstance = mountShell(ROUTES[route].navKey || route, {
    onNavigate: (href) => navigate(href, { pushHistory: true }),
  });

  window.history.replaceState({ route }, "", window.location.href);

  window.addEventListener("popstate", () => {
    const targetRoute = resolveRoute(window.location.pathname);
    if (targetRoute) {
      navigate(window.location.href, { pushHistory: false });
    } else {
      window.location.reload();
    }
  });

  window.addEventListener("beforeunload", (event) => {
    if (activeController?.canLeave && !activeController.canLeave()) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  window.addEventListener("pagehide", () => {
    cleanupCurrentController();
  });

  const myToken = ++navToken;
  try {
    await mountRouteController(route, myToken);
  } catch (error) {
    showRouteError(error.message || "Could not initialize this page.", window.location.href);
  }
}
