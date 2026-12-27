// Reusable SpotCard component: full-width zoomed crop proportioned to the uploaded photo,
// top-to-bottom workflow (Preview -> Severity -> Location Pin -> Confirm Spot at bottom),
// centered popup on Confirm Spot, and green confirmed state ONLY after BOTH location and spot are confirmed.

import { clamp, createBboxSvg, formatAuthority, formatCoords } from "../lib/dom.js";
import { confirmDialog } from "./confirm-modal.js";
import { createPinPicker } from "./pin-picker.js";

export const UNCONFIRMED_MARK =
  "The AI did not confirm road damage here. Check the box and photo. You can still report it: the public map then shows the spot, but not its photo.";

// The server never publishes the photo of these spots.
export const isUnconfirmedMark = (spot) => spot.source === "user" && !spot.severity_ai;

const STATUS_ICONS = {
  confirmed:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-3.5-3.5 1.4-1.4 2.1 2.1 4.5-4.5 1.4 1.4-5.9 5.9Z",
  pending:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 11h-2V7h2v6Zm0 4h-2v-2h2v2Z",
  locked:
    "M17 10h-1V8a4 4 0 0 0-8 0v2H7a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2Zm-7-2a2 2 0 1 1 4 0v2h-4V8Z",
  rejected:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.2 12.8-1.4 1.4L12 13.4l-2.8 2.8-1.4-1.4 2.8-2.8-2.8-2.8 1.4-1.4 2.8 2.8 2.8-2.8 1.4 1.4-2.8 2.8 2.8 2.8Z",
};

// A pin explicitly confirmed by the user has accuracy_m === 0 in backend/main.py.
export function isLocationConfirmed(spot) {
  return spot.lat != null && spot.lon != null && spot.accuracy_m === 0;
}

// Green confirmed state ONLY when user confirmed location AND severity AND pressed Confirm Spot.
export function isSpotFullyConfirmed(spot) {
  return (
    spot.status === "confirmed" &&
    isLocationConfirmed(spot) &&
    Boolean(spot.severity_final) &&
    Boolean(spot.authority && spot.authority.id && !spot.authority.question)
  );
}

function getStatusBadgeMeta(spot, isLocked) {
  if (isLocked) {
    return {
      key: "locked",
      label: "Sent (locked)",
      bannerTitle: "Report sent (locked)",
      bannerHint: "Included in a sent report and locked from edits.",
      cls: "pill-info",
    };
  }
  if (spot.status === "rejected") {
    return {
      key: "rejected",
      label: "Dismissed",
      bannerTitle: "Dismissed (not a pothole)",
      bannerHint: "Excluded from your report. Tap Restore Spot if needed.",
      cls: "pill-neutral",
    };
  }
  if (isSpotFullyConfirmed(spot)) {
    return {
      key: "confirmed",
      label: "Confirmed",
      bannerTitle: "Pothole confirmed",
      bannerHint: "Location & severity confirmed — ready for Official Reports.",
      cls: "pill-ok",
    };
  }
  if (spot.status === "confirmed" && !isLocationConfirmed(spot)) {
    return {
      key: "pending",
      label: "Confirm location",
      bannerTitle: "Waiting for location confirmation",
      bannerHint: "Press Confirm Pin Location below to finish confirming this pothole.",
      cls: "pill-warn",
    };
  }
  return {
    key: "pending",
    label: "Waiting confirmation",
    bannerTitle: isLocationConfirmed(spot)
      ? "Location confirmed — waiting for spot confirmation"
      : "Waiting for confirmation",
    bannerHint: isLocationConfirmed(spot)
      ? "Choose severity and press Confirm Spot at the bottom to confirm this pothole."
      : "Choose severity, confirm the map pin location, then press Confirm Spot below.",
    cls: "pill-warn",
  };
}

// Renders a zoomed-in crop matching the uploaded photo's natural aspect ratio, centered around
// the spot's marked bounding box(es) with crisp highlight outlines.
function mountSpotMedia(mediaEl, photoUrl, boxes, isManual, altText) {
  if (!photoUrl) {
    const err = document.createElement("p");
    err.className = "card-desc";
    err.style.padding = "1rem";
    err.textContent = "Photo preview unavailable.";
    mediaEl.appendChild(err);
    return;
  }

  if (!boxes || boxes.length === 0) {
    const img = document.createElement("img");
    img.src = photoUrl;
    img.loading = "lazy";
    img.alt = altText;
    mediaEl.appendChild(img);
    return;
  }

  const canvas = document.createElement("canvas");
  canvas.className = "spot-crop-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", altText);
  mediaEl.appendChild(canvas);

  const img = new Image();
  img.onload = () => {
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    if (!iw || !ih) return;

    // Match the uploaded photo's natural aspect ratio (full width, proportional height).
    const maxW = 720;
    const photoAspect = iw / ih;
    canvas.width = maxW;
    canvas.height = Math.max(240, Math.round(maxW / photoAspect));

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (const item of boxes) {
      const [bx, by, bw, bh] = item.box;
      minX = Math.min(minX, bx);
      minY = Math.min(minY, by);
      maxX = Math.max(maxX, bx + bw);
      maxY = Math.max(maxY, by + bh);
    }

    const boxW = Math.max(0.04, maxX - minX);
    const boxH = Math.max(0.04, maxY - minY);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;

    const targetAspect = canvas.width / canvas.height;
    let cropWpx = Math.max(boxW * iw * 1.9, iw * 0.28);
    let cropHpx = Math.max(boxH * ih * 1.9, ih * 0.28);

    if (cropWpx / cropHpx < targetAspect) {
      cropWpx = cropHpx * targetAspect;
    } else {
      cropHpx = cropWpx / targetAspect;
    }

    if (cropWpx > iw) {
      cropWpx = iw;
      cropHpx = Math.min(ih, cropWpx / targetAspect);
    }
    if (cropHpx > ih) {
      cropHpx = ih;
      cropWpx = Math.min(iw, cropHpx * targetAspect);
    }

    const sx = clamp(cx * iw - cropWpx / 2, 0, Math.max(0, iw - cropWpx));
    const sy = clamp(cy * ih - cropHpx / 2, 0, Math.max(0, ih - cropHpx));

    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, cropWpx, cropHpx, 0, 0, canvas.width, canvas.height);

    ctx.lineWidth = 3;
    ctx.strokeStyle = isManual ? "#14b8a6" : "#ea580c";
    ctx.fillStyle = isManual ? "rgba(20, 184, 166, 0.16)" : "rgba(234, 88, 12, 0.14)";
    for (const item of boxes) {
      const [bx, by, bw, bh] = item.box;
      const rx = ((bx * iw - sx) / cropWpx) * canvas.width;
      const ry = ((by * ih - sy) / cropHpx) * canvas.height;
      const rw = ((bw * iw) / cropWpx) * canvas.width;
      const rh = ((bh * ih) / cropHpx) * canvas.height;
      ctx.fillRect(rx, ry, rw, rh);
      ctx.strokeRect(rx, ry, rw, rh);
    }
  };
  img.onerror = () => {
    mediaEl.replaceChildren();
    const fallbackImg = document.createElement("img");
    fallbackImg.src = photoUrl;
    fallbackImg.alt = altText;
    mediaEl.append(fallbackImg, createBboxSvg(boxes, isManual));
  };
  img.src = photoUrl;
}

export function createSpotCard({
  spot,
  index,
  loadedPhotoUrl,
  isLocked = false,
  sharedPhotoFirstIndex = null,
  registerMap,
  onPatch,
  onSavePin,
  onSeverityChange,
  onRemove,
  onWarn,
}) {
  const statusMeta = getStatusBadgeMeta(spot, isLocked);

  const card = document.createElement("article");
  card.className = `spot-card is-${statusMeta.key}`;
  card.dataset.spotId = spot.id;

  // 1. Color-coded status banner
  const statusBanner = document.createElement("div");
  statusBanner.className = `spot-status-banner is-${statusMeta.key}`;
  statusBanner.innerHTML =
    `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${STATUS_ICONS[statusMeta.key]}" fill="currentColor"/></svg>`;
  const bannerCopy = document.createElement("div");
  bannerCopy.className = "spot-status-copy";
  const bannerTitle = document.createElement("strong");
  bannerTitle.textContent = `Spot #${index + 1} — ${statusMeta.bannerTitle}`;
  const bannerHint = document.createElement("span");
  bannerHint.textContent = statusMeta.bannerHint;
  bannerCopy.append(bannerTitle, bannerHint);
  statusBanner.appendChild(bannerCopy);
  card.appendChild(statusBanner);

  // 2. Full-width zoomed pothole media proportioned to the uploaded photo
  const media = document.createElement("div");
  media.className = "spot-media";
  mountSpotMedia(
    media,
    loadedPhotoUrl,
    spot.boxes,
    spot.source === "user",
    `Zoomed road damage photo for spot ${index + 1}`,
  );
  card.appendChild(media);

  // 3. Metadata & interactive controls
  const body = document.createElement("div");
  body.className = "spot-body";

  const headerRow = document.createElement("div");
  headerRow.className = "spot-meta-row";
  const title = document.createElement("h3");
  title.className = "card-title";
  title.textContent = `Spot #${index + 1}`;

  const badges = document.createElement("div");
  badges.className = "spot-badges";
  const sourceBadge = document.createElement("span");
  sourceBadge.className = "pill pill-neutral";
  sourceBadge.textContent = spot.source === "user" ? "Manual mark" : "AI detected";
  const statusBadge = document.createElement("span");
  statusBadge.className = `pill ${statusMeta.cls}`;
  statusBadge.textContent = statusMeta.label;
  badges.append(sourceBadge, statusBadge);
  headerRow.append(title, badges);

  const infoLines = document.createElement("div");
  infoLines.className = "spot-compact-info";

  const roadLine = document.createElement("p");
  roadLine.className = "spot-road-line";
  roadLine.textContent = spot.road_name ?? "Unknown road";

  const authLine = document.createElement("p");
  authLine.className = "spot-meta-line";
  authLine.textContent = spot.authority?.name
    ? formatAuthority(spot.authority)
    : "Authority will be assigned once location pin is confirmed";

  const coordLine = document.createElement("p");
  coordLine.className = "spot-meta-line coord-mono";
  coordLine.textContent = formatCoords(spot.lat, spot.lon, spot.accuracy_m);

  infoLines.append(roadLine, authLine, coordLine);
  body.append(headerRow, infoLines);

  if (spot.description) {
    const descNote = document.createElement("p");
    descNote.className = "spot-ai-desc";
    descNote.textContent = spot.description;
    body.appendChild(descNote);
  }

  if (isUnconfirmedMark(spot)) {
    const warning = document.createElement("p");
    warning.className = "spot-warning";
    warning.textContent = UNCONFIRMED_MARK;
    body.appendChild(warning);
  }

  if (isLocked) {
    const lockedNote = document.createElement("p");
    lockedNote.className = "locked-note";
    lockedNote.textContent = `Severity: ${spot.severity_final ?? "Unset"} — included in a sent report and locked from edits.`;
    body.appendChild(lockedNote);
    card.appendChild(body);
    return card;
  }

  // 4. Severity selector (updates in-place with zero flicker)
  let selectedSeverity = spot.severity_final ?? spot.severity_ai ?? null;
  const sevField = document.createElement("div");
  sevField.className = "field";

  const sevLabelId = `sev-label-${spot.id}`;
  const sevLabel = document.createElement("span");
  sevLabel.id = sevLabelId;
  sevLabel.className = "field-label";
  sevLabel.textContent =
    spot.severity_ai == null && spot.severity_final == null
      ? "Severity (required)"
      : spot.severity_ai
        ? `Severity — AI estimate: ${spot.severity_ai}`
        : "Severity";

  const sevGroup = document.createElement("div");
  sevGroup.className = "sev-inline";
  sevGroup.setAttribute("role", "radiogroup");
  sevGroup.setAttribute("aria-labelledby", sevLabelId);

  function setActiveSeverityButton(level) {
    selectedSeverity = level;
    for (const sibling of sevGroup.querySelectorAll(".sev-btn")) {
      const active = sibling.dataset.level === level;
      sibling.classList.toggle("is-active", active);
      sibling.setAttribute("aria-checked", String(active));
    }
  }

  for (const level of ["minor", "moderate", "severe"]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.dataset.level = level;
    const isActive = selectedSeverity === level;
    btn.className = `sev-btn${isActive ? " is-active" : ""}`;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(isActive));
    btn.textContent = level[0].toUpperCase() + level.slice(1);
    btn.addEventListener("click", () => {
      if (selectedSeverity === level) return;
      const previous = selectedSeverity;
      setActiveSeverityButton(level);
      if (spot.status === "confirmed") {
        onSeverityChange?.(spot, level, {
          onRollback: () => setActiveSeverityButton(previous),
        });
      }
    });
    sevGroup.appendChild(btn);
  }
  sevField.append(sevLabel, sevGroup);
  body.appendChild(sevField);

  // 5. Location Pin Picker (shared across spots on the same photo)
  const isSecondaryOnPhoto = sharedPhotoFirstIndex != null;
  const pinPicker = createPinPicker({
    spot,
    registerMap,
    autoExpand: isSecondaryOnPhoto ? false : undefined,
    onSavePin: (lat, lon) =>
      (onSavePin ?? ((s, la, lo) => onPatch(s, { lat: la, lon: lo }, "Pin confirmed.")))(spot, lat, lon),
  });

  if (isSecondaryOnPhoto) {
    const sharedNote = document.createElement("p");
    sharedNote.className = "pin-shared-note";
    sharedNote.textContent = isLocationConfirmed(spot)
      ? `Location synced with Spot #${sharedPhotoFirstIndex}.`
      : `Same photo as Spot #${sharedPhotoFirstIndex} — confirm the pin on Spot #${sharedPhotoFirstIndex} once to confirm location here too.`;
    body.appendChild(sharedNote);
  }
  body.appendChild(pinPicker);

  // 6. Action row at the VERY BOTTOM: Confirm Spot (requires BOTH severity + confirmed location + popup)
  const actionRow = document.createElement("div");
  actionRow.className = "action-row spot-bottom-actions";

  if (spot.status !== "confirmed") {
    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-ok";
    confirmBtn.textContent = "Confirm Spot";
    confirmBtn.addEventListener("click", async () => {
      if (!selectedSeverity) {
        onWarn("Choose Minor, Moderate, or Severe before confirming this spot.");
        sevGroup.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
      if (!isLocationConfirmed(spot)) {
        onWarn(
          isSecondaryOnPhoto
            ? `Confirm the map pin location on Spot #${sharedPhotoFirstIndex} first (it applies to all spots on this photo).`
            : "Press Confirm Pin Location above before confirming this spot.",
        );
        pinPicker.scrollIntoView({ behavior: "smooth", block: "nearest" });
        return;
      }
      const sevTitle = selectedSeverity[0].toUpperCase() + selectedSeverity.slice(1);
      const roadTitle = spot.road_name || "Selected location";
      const authTitle = spot.authority?.name || "Local road authority";
      const ok = await confirmDialog({
        title: `Confirm Spot #${index + 1}?`,
        message: `Severity: ${sevTitle} · Road: ${roadTitle} · Authority: ${authTitle}. Confirm this pothole spot to include it in your official report?`,
        confirmLabel: "Confirm Spot",
        cancelLabel: "Cancel",
        tone: "ok",
      });
      if (!ok) return;
      onPatch(
        spot,
        { status: "confirmed", severity_final: selectedSeverity },
        `Spot #${index + 1} confirmed and ready for Official Reports.`,
      );
    });
    actionRow.appendChild(confirmBtn);
  }

  if (spot.status === "pending" && spot.source !== "user") {
    const rejectBtn = document.createElement("button");
    rejectBtn.type = "button";
    rejectBtn.className = "btn btn-ghost";
    rejectBtn.textContent = "Not a Pothole";
    rejectBtn.addEventListener("click", () =>
      onPatch(spot, { status: "rejected" }, `Spot #${index + 1} dismissed.`),
    );
    actionRow.appendChild(rejectBtn);
  } else {
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "btn btn-ghost";
    removeBtn.textContent = "Remove Spot";
    removeBtn.addEventListener("click", () => onRemove(spot, index));
    actionRow.appendChild(removeBtn);
  }

  if (spot.status === "rejected") {
    const restoreBtn = document.createElement("button");
    restoreBtn.type = "button";
    restoreBtn.className = "btn btn-secondary";
    restoreBtn.textContent = "Restore Spot";
    restoreBtn.addEventListener("click", () =>
      onPatch(spot, { status: "pending" }, `Spot #${index + 1} restored to Waiting confirmation.`),
    );
    actionRow.appendChild(restoreBtn);
  }

  body.appendChild(actionRow);
  card.appendChild(body);
  return card;
}
