// Shared DOM, formatting, and SVG helpers used across views and components.

export const DEFAULT_MAP_CENTER = [-6.28, 106.83]; // Jakarta / Depok / Bekasi overview

export const CERTAINTY_PREFIX = {
  matched: "Managed by",
  inferred: "Probably",
  uncertain: "To be checked by the authority",
};

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function setStatusStrip(element, message, tone = "neutral") {
  if (!message) {
    element.hidden = true;
    element.textContent = "";
    element.className = "status-strip";
    return;
  }
  element.hidden = false;
  element.textContent = message;
  element.className = `status-strip${tone !== "neutral" ? ` is-${tone}` : ""}`;
}

export function formatAuthority(authority) {
  if (!authority) return "Pending location pin";
  if (authority.question) return `Question needed: ${authority.question.text}`;
  const prefix = CERTAINTY_PREFIX[authority.certainty] ?? "Authority";
  if (authority.certainty === "uncertain") {
    return `${authority.name} — ${prefix}`;
  }
  return `${prefix}: ${authority.name}`;
}

export function formatCoords(lat, lon, accuracyM) {
  if (lat == null || lon == null) return "No GPS fix (place pin on map)";
  if (accuracyM === 0) return `${lat.toFixed(5)}, ${lon.toFixed(5)} (pin placed manually)`;
  const acc = accuracyM != null ? ` (±${Math.round(accuracyM)} m)` : "";
  return `${lat.toFixed(5)}, ${lon.toFixed(5)}${acc}`;
}

export function createBboxSvg(boxes, isManual = false) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "bbox-layer");
  svg.setAttribute("viewBox", "0 0 1 1");
  svg.setAttribute("preserveAspectRatio", "none");

  for (const item of boxes) {
    const [x, y, w, h] = item.box;
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("class", isManual ? "bbox-rect-manual" : "bbox-rect");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", String(w));
    rect.setAttribute("height", String(h));
    svg.appendChild(rect);
  }
  return svg;
}
