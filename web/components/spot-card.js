// Reusable SpotCard component: photo + SVG bounding box, severity selector,
// authority road question buttons, Confirm/Reject actions, and PinPicker.

import { createBboxSvg, formatAuthority, formatCoords } from "../lib/dom.js";
import { createPinPicker } from "./pin-picker.js";

export const UNCONFIRMED_MARK =
  "The AI did not confirm road damage here, so this spot stays off the public map. Check the box and photo. You can still report it.";

// The server keeps these off the public map.
export const isUnconfirmedMark = (spot) => spot.source === "user" && !spot.severity_ai;

export function createSpotCard({ spot, index, loadedPhotoUrl, registerMap, onPatch, onWarn }) {
  const card = document.createElement("article");
  card.className = `spot-card is-${spot.status}`;

  // Media side with normalized SVG bounding boxes
  const media = document.createElement("div");
  media.className = "spot-media";
  if (loadedPhotoUrl) {
    const img = document.createElement("img");
    img.src = loadedPhotoUrl;
    img.alt = `Road damage spot ${index + 1}`;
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

  const statusBadge = document.createElement("span");
  const statusClass =
    spot.status === "confirmed"
      ? "pill-ok"
      : spot.status === "rejected"
        ? "pill-neutral"
        : "pill-warn";
  statusBadge.className = `pill ${statusClass}`;
  statusBadge.textContent = spot.status;
  badges.append(sourceBadge, statusBadge);
  headerRow.append(title, badges);

  const dl = document.createElement("dl");
  dl.className = "spot-dl";
  const rows = [
    ["Location", formatCoords(spot.lat, spot.lon, spot.accuracy_m)],
    ["Road", spot.road_name ?? "Unknown road"],
    ["Authority", formatAuthority(spot.authority)],
    ["Description", spot.description ?? "No AI description (template will be used)"],
  ];
  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    dl.append(dt, dd);
  }

  body.append(headerRow, dl);

  if (isUnconfirmedMark(spot)) {
    const warning = document.createElement("p");
    warning.className = "spot-warning";
    warning.textContent = UNCONFIRMED_MARK;
    body.appendChild(warning);
  }

  // Road / toll authority question (if open)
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
      ["unknown", "I don't know"],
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

  // Severity selector
  let selectedSeverity = spot.severity_final ?? spot.severity_ai ?? null;
  const sevField = document.createElement("div");
  sevField.className = "field";
  const sevLabel = document.createElement("span");
  sevLabel.className = "field-label";
  sevLabel.textContent =
    spot.severity_ai == null && spot.severity_final == null
      ? "Severity (required — no AI estimate available)"
      : spot.severity_ai
        ? `Severity — AI estimate: ${spot.severity_ai} (you decide)`
        : "Severity (you decide)";

  const sevGroup = document.createElement("div");
  sevGroup.className = "sev-inline";

  for (const level of ["minor", "moderate", "severe"]) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `sev-btn${selectedSeverity === level ? " is-active" : ""}`;
    btn.textContent = level[0].toUpperCase() + level.slice(1);
    btn.addEventListener("click", () => {
      selectedSeverity = level;
      for (const sibling of sevGroup.querySelectorAll(".sev-btn")) {
        sibling.classList.toggle("is-active", sibling === btn);
      }
      if (spot.status === "confirmed") {
        onPatch(spot, { severity_final: level }, `Severity updated to ${level}.`);
      }
    });
    sevGroup.appendChild(btn);
  }
  sevField.append(sevLabel, sevGroup);
  body.appendChild(sevField);

  // Confirm / Dismiss / Restore buttons
  const actionRow = document.createElement("div");
  actionRow.className = "action-row";

  if (spot.status !== "confirmed") {
    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "btn btn-ok";
    confirmBtn.textContent = "Confirm Spot";
    confirmBtn.addEventListener("click", () => {
      if (!selectedSeverity) {
        onWarn("Choose a severity (Minor, Moderate, or Severe) before confirming.");
        return;
      }
      onPatch(
        spot,
        { status: "confirmed", severity_final: selectedSeverity },
        `Spot #${index + 1} confirmed.`,
      );
    });
    actionRow.appendChild(confirmBtn);
  }

  if (spot.status !== "rejected") {
    const rejectBtn = document.createElement("button");
    rejectBtn.type = "button";
    rejectBtn.className = "btn btn-ghost";
    rejectBtn.textContent = "Not a Pothole";
    rejectBtn.addEventListener("click", () =>
      onPatch(spot, { status: "rejected" }, `Spot #${index + 1} dismissed.`),
    );
    actionRow.appendChild(rejectBtn);
  } else {
    const restoreBtn = document.createElement("button");
    restoreBtn.type = "button";
    restoreBtn.className = "btn btn-secondary";
    restoreBtn.textContent = "Restore Spot";
    restoreBtn.addEventListener("click", () =>
      onPatch(spot, { status: "pending" }, `Spot #${index + 1} restored.`),
    );
    actionRow.appendChild(restoreBtn);
  }

  body.appendChild(actionRow);

  // Pin placement / adjustment widget
  const pinPicker = createPinPicker({
    spot,
    registerMap,
    onSavePin: (lat, lon) =>
      onPatch(spot, { lat, lon }, "Pin updated and road authority recalculated."),
  });
  body.appendChild(pinPicker);

  card.append(media, body);
  return card;
}
