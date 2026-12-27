// Shared DOM, formatting, and SVG helpers used across views and components.

export const DEFAULT_MAP_CENTER = [-6.28, 106.83]; // Jakarta Selatan

export const CERTAINTY_PREFIX = {
  matched: "Managed by",
  inferred: "Probably",
  uncertain: "To be checked by the authority",
};

export const CERTAINTY_LABELS = {
  matched: "Matched official data",
  inferred: "Probable, not in official road data",
  uncertain: "To be checked by the authority",
};

export function prefersReducedMotion() {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

// Public pages: a reported spot whose photo the server keeps private.
export const NOT_CONFIRMED_BY_AI = "Reported, but not confirmed by the AI. Photo not shown.";

export const DELETE_REPORT_QUESTION =
  "Delete this report with its spots and photos? They also leave the public map. " +
  "This cannot be undone, and it does not withdraw a report that an authority already received.";

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function setScopeChip(element, label) {
  if (!element) return;
  element.replaceChildren();
  const dot = document.createElement("span");
  dot.className = "scope-chip-dot";
  dot.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.textContent = label;
  element.append(dot, text);
}

export function setStatusStrip(element, message, tone = "neutral", { loading = false } = {}) {
  if (!message) {
    element.hidden = true;
    element.replaceChildren();
    element.className = "status-strip";
    return;
  }
  element.hidden = false;
  element.className = `status-strip${tone !== "neutral" ? ` is-${tone}` : ""}`;
  element.replaceChildren();
  if (loading) {
    const spinner = document.createElement("span");
    spinner.className = "spinner";
    spinner.setAttribute("aria-hidden", "true");
    element.appendChild(spinner);
  }
  const text = document.createElement("span");
  text.textContent = message;
  element.appendChild(text);
}

export function renderSkeletonCards(container, count = 3, { withMedia = false } = {}) {
  container.replaceChildren();
  for (let i = 0; i < count; i += 1) {
    const card = document.createElement("div");
    card.className = "skeleton-card";
    card.setAttribute("aria-hidden", "true");
    if (withMedia) {
      const media = document.createElement("div");
      media.className = "skeleton skeleton-media";
      card.appendChild(media);
    }
    const title = document.createElement("div");
    title.className = "skeleton skeleton-title";
    const line1 = document.createElement("div");
    line1.className = "skeleton skeleton-line";
    const line2 = document.createElement("div");
    line2.className = "skeleton skeleton-line is-med";
    card.append(title, line1, line2);
    container.appendChild(card);
  }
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

export function createErrorCard({
  title = "Something went wrong",
  message = "Could not load data from the server.",
  retryLabel = "Try Again",
  onRetry,
  secondaryHref,
  secondaryLabel,
} = {}) {
  const card = document.createElement("div");
  card.className = "card empty-state error-state-card";
  card.setAttribute("role", "alert");

  const iconWrap = document.createElement("span");
  iconWrap.className = "error-state-icon";
  iconWrap.setAttribute("aria-hidden", "true");
  iconWrap.innerHTML =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 11h-2V7h2v6Zm0 4h-2v-2h2v2Z" fill="currentColor"/>' +
    "</svg>";

  const heading = document.createElement("p");
  heading.className = "empty-title";
  heading.textContent = title;

  const desc = document.createElement("p");
  desc.className = "card-desc";
  desc.textContent = message;

  card.append(iconWrap, heading, desc);

  if (onRetry || (secondaryHref && secondaryLabel)) {
    const actions = document.createElement("div");
    actions.className = "action-row";
    if (onRetry) {
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "btn btn-primary btn-sm";
      retryBtn.textContent = retryLabel;
      retryBtn.addEventListener("click", onRetry);
      actions.appendChild(retryBtn);
    }
    if (secondaryHref && secondaryLabel) {
      const link = document.createElement("a");
      link.href = secondaryHref;
      link.className = "btn btn-ghost btn-sm";
      link.textContent = secondaryLabel;
      actions.appendChild(link);
    }
    card.appendChild(actions);
  }

  return card;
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
