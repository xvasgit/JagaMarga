// Reusable SpotCard component: photo + SVG bounding box with distinct visual and semantic states
// for Pending review, Confirmed (editable), Dismissed, and Sent (locked).

import { createBboxSvg, formatAuthority, formatCoords } from "../lib/dom.js";
import { createPinPicker } from "./pin-picker.js";

export const UNCONFIRMED_MARK =
  "The AI did not confirm road damage here. Check the box and photo. You can still report it: the public map then shows the spot, but not its photo.";

// The server never publishes the photo of these spots.
export const isUnconfirmedMark = (spot) => spot.source === "user" && !spot.severity_ai;

function getStatusBadgeMeta(status, isLocked) {
  if (isLocked) return { label: "Sent (locked)", cls: "pill-info" };
  if (status === "confirmed") return { label: "Confirmed (editable)", cls: "pill-ok" };
  if (status === "rejected") return { label: "Dismissed", cls: "pill-neutral" };
  return { label: "Pending review", cls: "pill-warn" };
}

export function createSpotCard({
  spot,
  index,
  loadedPhotoUrl,
  isLocked = false,
  registerMap,
  onPatch,
  onRemove,
  onWarn,
}) {
  const card = document.createElement("article");
  card.className = `spot-card ${isLocked ? "is-locked" : `is-${spot.status}`}`;

  // Media preview with normalized SVG bounding boxes
  const media = document.createElement("div");
  media.className = "spot-media";
  if (loadedPhotoUrl) {
    const img = document.createElement("img");
    img.src = loadedPhotoUrl;
    img.width = 960;
    img.height = 720;
    img.loading = "lazy";
    img.alt = `Road damage photo for spot ${index + 1}`;
    media.append(img, createBboxSvg(spot.boxes, spot.source === "user"));
  } else {
    const err = document.createElement("p");
    err.className = "card-desc";
    err.style.padding = "1rem";
    err.textContent = "Photo preview unavailable.";
    media.appendChild(err);
  }

  // Details & interactive controls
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
  sourceBadge.textContent = spot.source === "user" ? "Marked manually" : "AI detected";

  const statusMeta = getStatusBadgeMeta(spot.status, isLocked);
  const statusBadge = document.createElement("span");
  statusBadge.className = `pill ${statusMeta.cls}`;
  statusBadge.textContent = statusMeta.label;
  badges.append(sourceBadge, statusBadge);
  headerRow.append(title, badges);

  const ownerBar = document.createElement("div");
  const hasResolvedAuth = Boolean(spot.authority && spot.authority.id && !spot.authority.question);
  ownerBar.className = `spot-owner-bar${hasResolvedAuth ? "" : " is-pending"}`;
  const ownerText = document.createElement("span");
  ownerText.textContent = hasResolvedAuth
    ? `Target authority: ${spot.authority.name}`
    : spot.authority?.question
      ? "Authority needs road answer below"
      : "Authority pending — place map pin";
  ownerBar.appendChild(ownerText);

  const dl = document.createElement("dl");
  dl.className = "spot-dl";
  const rows = [
    ["Location", formatCoords(spot.lat, spot.lon, spot.accuracy_m)],
    ["Road", spot.road_name ?? "Unknown road"],
    ["Authority", formatAuthority(spot.authority)],
    ["Description", spot.description ?? "No AI description (standard Indonesian template will be used)"],
  ];
  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    dl.append(dt, dd);
  }

  body.append(headerRow, ownerBar, dl);

  if (isUnconfirmedMark(spot)) {
    const warning = document.createElement("p");
    warning.className = "spot-warning";
    warning.textContent = UNCONFIRMED_MARK;
    body.appendChild(warning);
  }


  if (isLocked) {
    const lockedNote = document.createElement("p");
    lockedNote.className = "locked-note";
    lockedNote.textContent = `Severity: ${spot.severity_final ?? "Unset"} — included in a sent report and locked from further edits.`;
    body.appendChild(lockedNote);
    card.append(media, body);
    return card;
  }

  // Road or toll authority disambiguation question (if open)
  if (spot.authority?.question) {
    const qBox = document.createElement("div");
    qBox.className = "question-box";
    const qText = document.createElement("p");
    qText.textContent = spot.authority.question.text;

    const qBtns = document.createElement("div");
    qBtns.className = "action-row";
    for (const [value, label] of [
      ["yes", "Yes"],
      ["no", "No"],
      ["unknown", "I don’t know"],
    ]) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-sm btn-ghost";
      btn.textContent = label;
      btn.addEventListener("click", () => onPatch(spot, { answer: value }, "Road answer saved."));
      qBtns.appendChild(btn);
    }
    qBox.append(qText, qBtns);
    body.appendChild(qBox);
  }

  // Severity selector (editable both in Pending and Confirmed states)
  let selectedSeverity = spot.severity_final ?? spot.severity_ai ?? null;
  const sevField = document.createElement("div");
  sevField.className = "field";

  const sevLabelId = `sev-label-${spot.id}`;
  const sevLabel = document.createElement("span");
  sevLabel.id = sevLabelId;
  sevLabel.className = "field-label";
  sevLabel.textContent =
    spot.severity_ai == null && spot.severity_final == null
      ? "Severity (required — no AI estimate available)"
      : spot.severity_ai
        ? `Severity — AI estimate: ${spot.severity_ai} (you decide)`
        : "Severity (you decide)";

  const sevGroup = document.createElement("div");
  sevGroup.className = "sev-inline";
  sevGroup.setAttribute("role", "radiogroup");
  sevGroup.setAttribute("aria-labelledby", sevLabelId);

  for (const level of ["minor", "moderate", "severe"]) {
    const btn = document.createElement("button");
    btn.type = "button";
    const isActive = selectedSeverity === level;
    btn.className = `sev-btn${isActive ? " is-active" : ""}`;
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", String(isActive));
    btn.textContent = level[0].toUpperCase() + level.slice(1);
    btn.addEventListener("click", () => {
      selectedSeverity = level;
      for (const sibling of sevGroup.querySelectorAll(".sev-btn")) {
        const active = sibling === btn;
        sibling.classList.toggle("is-active", active);
        sibling.setAttribute("aria-checked", String(active));
      }
      if (spot.status === "confirmed") {
        onPatch(spot, { severity_final: level }, `Severity updated to ${level}.`);
      }
    });
    sevGroup.appendChild(btn);
  }
  sevField.append(sevLabel, sevGroup);
  body.appendChild(sevField);

  // Dismissing an AI suggestion keeps the photo, so the user can still mark the right place on it.
  // Removing a spot deletes it for good.
  const actionRow = document.createElement("div");
  actionRow.className = "action-row";

  if (spot.status !== "confirmed") {
    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-ok";
    confirmBtn.textContent = "Confirm Spot";
    confirmBtn.addEventListener("click", () => {
      if (!selectedSeverity) {
        onWarn("Choose Minor, Moderate, or Severe before confirming this spot.");
        return;
      }
      onPatch(
        spot,
        { status: "confirmed", severity_final: selectedSeverity },
        `Spot #${index + 1} confirmed (editable until you mark the report as sent).`,
      );
    });
    actionRow.appendChild(confirmBtn);
  }

  if (spot.status === "pending") {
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
      onPatch(spot, { status: "pending" }, `Spot #${index + 1} restored to Pending review.`),
    );
    actionRow.appendChild(restoreBtn);
  }

  body.appendChild(actionRow);

  // Pin placement & coordinate adjustment widget
  const pinPicker = createPinPicker({
    spot,
    registerMap,
    onSavePin: (lat, lon) =>
      onPatch(spot, { lat, lon }, "Pin saved and road authority recalculated."),
  });
  body.appendChild(pinPicker);

  card.append(media, body);
  return card;
}
