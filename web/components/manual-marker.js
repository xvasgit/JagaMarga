// Reusable manual pothole marking component: supports adding multiple potholes per photo,
// shows already-saved boxes on the same photo, full-width image canvas with severity below,
// and centered confirmation dialog before closing.

import { photoUrl } from "../api.js";
import { clamp } from "../lib/dom.js";
import { confirmDialog } from "./confirm-modal.js";

const MIN_BOX_SIZE = 0.05;
const DEFAULT_TAP_W = 0.24;
const DEFAULT_TAP_H = 0.2;

export function createManualMarker({
  onSubmitSpot,
  onDeletePhoto,
  onError,
  getExistingSpots,
  isPhotoLocked,
  onManualClosed,
}) {
  const panelEl = document.getElementById("manual-panel");
  const reasonBannerEl = document.getElementById("manual-reason-banner");
  const reasonTitleEl = document.getElementById("manual-reason-title");
  const reasonDescEl = document.getElementById("manual-reason-desc");
  const btnDeletePhoto = document.getElementById("btn-delete-manual-photo");
  const deleteLockedNoteEl = document.getElementById("manual-delete-locked-note");
  const btnToggleCollapse = document.getElementById("btn-toggle-manual-collapse");
  const panelBodyEl = document.getElementById("manual-panel-body");
  const btnClose = document.getElementById("btn-close-manual");
  const photoSelectWrapEl = document.getElementById("manual-photo-select-wrap");
  const photoSelectEl = document.getElementById("manual-photo-select");
  const stageEl = document.getElementById("manual-stage");
  const imgEl = document.getElementById("manual-img");
  const svgEl = document.getElementById("manual-svg");
  const boxHintEl = document.getElementById("manual-box-hint");
  const btnCenterBox = document.getElementById("btn-center-manual-box");
  const severityGroupEl = document.getElementById("manual-severity-group");
  const btnClearBox = document.getElementById("btn-clear-manual-box");
  const btnSave = document.getElementById("btn-save-manual-spot");

  let isOpen = false;
  let isCollapsed = false;
  let activePhotoId = null;
  let activePhotoUrl = null;
  let box = null; // [x, y, w, h]
  let severity = "moderate";
  let dragStart = null;
  let isSaving = false;
  let addedInSession = 0;

  function revokeActivePhotoUrl() {
    if (activePhotoUrl) {
      URL.revokeObjectURL(activePhotoUrl);
      activePhotoUrl = null;
    }
  }

  function placeCenteredBox() {
    box = [
      Number(((1 - DEFAULT_TAP_W) / 2).toFixed(4)),
      Number(((1 - DEFAULT_TAP_H) / 2).toFixed(4)),
      DEFAULT_TAP_W,
      DEFAULT_TAP_H,
    ];
    renderBox();
  }

  function renderBox() {
    svgEl.replaceChildren();
    const ns = "http://www.w3.org/2000/svg";

    // Draw existing spots on this photo so the user sees what was already marked.
    const existing = (getExistingSpots?.() ?? []).filter(
      (s) => s.photo_id === activePhotoId && s.status !== "rejected",
    );
    for (const spot of existing) {
      for (const item of spot.boxes ?? []) {
        const [sx, sy, sw, sh] = item.box;
        const savedRect = document.createElementNS(ns, "rect");
        savedRect.setAttribute("class", "bbox-rect-saved");
        savedRect.setAttribute("x", String(sx));
        savedRect.setAttribute("y", String(sy));
        savedRect.setAttribute("width", String(sw));
        savedRect.setAttribute("height", String(sh));
        svgEl.appendChild(savedRect);
      }
    }

    if (!box) {
      boxHintEl.textContent =
        addedInSession > 0
          ? `${addedInSession} pothole${addedInSession === 1 ? "" : "s"} added. Tap or drag to mark another pothole, or choose Close Marking when finished.`
          : "Tap directly on a pothole, drag to draw a box, or press Place Centered Box.";
      btnSave.disabled = true;
      return;
    }

    const [x, y, w, h] = box;
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("class", "bbox-rect-manual");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", String(w));
    rect.setAttribute("height", String(h));
    svgEl.appendChild(rect);

    boxHintEl.textContent =
      "Pothole box ready. Choose a severity below and tap Add Pothole Spot (you can keep adding more after).";
    btnSave.disabled = isSaving;
  }

  function pointerToUnit(event) {
    const rect = stageEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: clamp((event.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((event.clientY - rect.top) / rect.height, 0, 1),
    };
  }

  stageEl.addEventListener("pointerdown", (event) => {
    const pt = pointerToUnit(event);
    if (!pt) return;
    stageEl.setPointerCapture(event.pointerId);
    dragStart = pt;
  });

  stageEl.addEventListener("pointermove", (event) => {
    if (!dragStart) return;
    const pt = pointerToUnit(event);
    if (!pt) return;
    const x = Math.min(dragStart.x, pt.x);
    const y = Math.min(dragStart.y, pt.y);
    const w = Math.abs(pt.x - dragStart.x);
    const h = Math.abs(pt.y - dragStart.y);
    if (w >= 0.02 || h >= 0.02) {
      const clampedW = clamp(Math.max(w, MIN_BOX_SIZE), MIN_BOX_SIZE, 1 - x);
      const clampedH = clamp(Math.max(h, MIN_BOX_SIZE), MIN_BOX_SIZE, 1 - y);
      box = [x, y, clampedW, clampedH];
      renderBox();
    }
  });

  stageEl.addEventListener("pointerup", (event) => {
    if (!dragStart) return;
    const pt = pointerToUnit(event);
    const start = dragStart;
    dragStart = null;
    if (!pt) return;

    const dx = Math.abs(pt.x - start.x);
    const dy = Math.abs(pt.y - start.y);
    if (dx < 0.02 && dy < 0.02) {
      const x = clamp(pt.x - DEFAULT_TAP_W / 2, 0, 1 - DEFAULT_TAP_W);
      const y = clamp(pt.y - DEFAULT_TAP_H / 2, 0, 1 - DEFAULT_TAP_H);
      box = [x, y, DEFAULT_TAP_W, DEFAULT_TAP_H];
      renderBox();
    }
  });

  stageEl.addEventListener("pointercancel", () => {
    dragStart = null;
  });

  // Keyboard alternative for placing, nudging, and resizing the manual box
  stageEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!box) placeCenteredBox();
      return;
    }
    if (!box) return;
    const step = event.shiftKey ? 0.08 : 0.03;
    let [x, y, w, h] = box;
    let changed = true;

    if (event.key === "ArrowLeft") {
      x = clamp(x - step, 0, 1 - w);
    } else if (event.key === "ArrowRight") {
      x = clamp(x + step, 0, 1 - w);
    } else if (event.key === "ArrowUp") {
      y = clamp(y - step, 0, 1 - h);
    } else if (event.key === "ArrowDown") {
      y = clamp(y + step, 0, 1 - h);
    } else if (event.key === "+" || event.key === "=") {
      w = clamp(w + 0.04, MIN_BOX_SIZE, 1 - x);
      h = clamp(h + 0.04, MIN_BOX_SIZE, 1 - y);
    } else if (event.key === "-" || event.key === "_") {
      w = clamp(w - 0.04, MIN_BOX_SIZE, 1 - x);
      h = clamp(h - 0.04, MIN_BOX_SIZE, 1 - y);
    } else {
      changed = false;
    }

    if (changed) {
      event.preventDefault();
      box = [x, y, w, h];
      renderBox();
    }
  });

  btnCenterBox?.addEventListener("click", () => {
    placeCenteredBox();
    stageEl.focus();
  });

  severityGroupEl.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-severity]");
    if (!chip) return;
    severity = chip.dataset.severity;
    for (const btn of severityGroupEl.querySelectorAll("[data-severity]")) {
      const selected = btn.dataset.severity === severity;
      btn.classList.toggle("is-selected", selected);
      btn.setAttribute("aria-checked", String(selected));
    }
  });

  function syncDeleteButtonState() {
    if (!btnDeletePhoto) return;
    const locked = Boolean(activePhotoId && isPhotoLocked?.(activePhotoId));
    btnDeletePhoto.disabled = isSaving || !activePhotoId || locked;
    btnDeletePhoto.hidden = locked;
    if (deleteLockedNoteEl) deleteLockedNoteEl.hidden = !locked;
  }

  async function loadPhoto(photoId) {
    activePhotoId = photoId;
    box = null;
    renderBox();
    syncDeleteButtonState();
    revokeActivePhotoUrl();
    try {
      activePhotoUrl = await photoUrl(photoId);
      imgEl.src = activePhotoUrl;
    } catch (error) {
      onError(`Could not load photo for manual marking: ${error.message}`);
    }
  }

  function setCollapsed(collapsed) {
    isCollapsed = collapsed;
    panelEl.classList.toggle("is-collapsed", collapsed);
    if (panelBodyEl) panelBodyEl.hidden = collapsed;
    if (reasonBannerEl && !collapsed && reasonTitleEl?.textContent) {
      reasonBannerEl.hidden = false;
    } else if (reasonBannerEl && collapsed) {
      reasonBannerEl.hidden = true;
    }
    if (btnToggleCollapse) {
      btnToggleCollapse.textContent = collapsed ? "Show" : "Hide";
      btnToggleCollapse.setAttribute("aria-expanded", String(!collapsed));
    }
  }

  async function open(photos, { photoId, reasonTitle, reasonDesc, tone = "warn" } = {}) {
    if (!photos || photos.length === 0) return;
    isOpen = true;
    panelEl.hidden = false;
    setCollapsed(false);
    addedInSession = 0;

    if (reasonBannerEl) {
      if (reasonTitle || reasonDesc) {
        reasonBannerEl.hidden = false;
        reasonBannerEl.classList.toggle("is-info", tone === "info");
        if (reasonTitleEl && reasonTitle) reasonTitleEl.textContent = reasonTitle;
        if (reasonDescEl && reasonDesc) reasonDescEl.textContent = reasonDesc;
      } else {
        reasonBannerEl.hidden = true;
      }
    }

    photoSelectEl.replaceChildren();
    for (const [idx, photo] of photos.entries()) {
      const option = document.createElement("option");
      option.value = photo.id;
      option.textContent = `Photo ${idx + 1} (${photo.id})`;
      photoSelectEl.appendChild(option);
    }
    photoSelectWrapEl.hidden = photos.length <= 1;

    const targetId =
      photoId && photos.some((p) => p.id === photoId) ? photoId : photos[0].id;
    photoSelectEl.value = targetId;
    await loadPhoto(targetId);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    panelEl.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
  }

  function close() {
    isOpen = false;
    setCollapsed(false);
    addedInSession = 0;
    panelEl.hidden = true;
    box = null;
    renderBox();
    revokeActivePhotoUrl();
  }

  async function requestClose() {
    if (isSaving) return;
    const hasUnsavedBox = Boolean(box);
    if (hasUnsavedBox) {
      const confirmed = await confirmDialog({
        title: "Discard Unsaved Box & Close?",
        message:
          "Your current pothole box has not been added yet and will be discarded permanently. Close manual marking?",
        confirmLabel: "Discard & Close",
        cancelLabel: "Keep Marking",
        tone: "danger",
      });
      if (!confirmed) return;
    }
    close();
    onManualClosed?.();
  }

  btnToggleCollapse?.addEventListener("click", () => setCollapsed(!isCollapsed));
  photoSelectEl.addEventListener("change", () => loadPhoto(photoSelectEl.value));
  btnClose.addEventListener("click", requestClose);
  btnDeletePhoto?.addEventListener("click", async () => {
    if (!activePhotoId || isSaving || !onDeletePhoto) return;
    if (isPhotoLocked?.(activePhotoId)) return;
    const spotsOnPhoto = (getExistingSpots?.() ?? []).filter(
      (s) => s.photo_id === activePhotoId,
    ).length;
    const ok = await confirmDialog({
      title: "Delete This Photo?",
      message:
        spotsOnPhoto > 0
          ? `Delete this photo and its ${spotsOnPhoto} unsent spot${spotsOnPhoto === 1 ? "" : "s"} permanently from the server? This cannot be undone.`
          : "Delete this unmarked photo permanently from the server? This cannot be undone.",
      confirmLabel: "Delete Photo",
      cancelLabel: "Cancel",
      tone: "danger",
    });
    if (!ok) return;

    isSaving = true;
    btnDeletePhoto.disabled = true;
    btnSave.disabled = true;
    try {
      await onDeletePhoto(activePhotoId);
    } catch (error) {
      onError(`Could not delete photo: ${error.message}`);
    } finally {
      isSaving = false;
      syncDeleteButtonState();
      renderBox();
    }
  });
  btnClearBox.addEventListener("click", () => {
    box = null;
    renderBox();
  });

  btnSave.addEventListener("click", async () => {
    if (!activePhotoId || !box || isSaving) return;
    isSaving = true;
    btnSave.disabled = true;
    btnSave.textContent = "Adding Spot…";
    try {
      const rawX = clamp(box[0], 0, 1 - MIN_BOX_SIZE);
      const rawY = clamp(box[1], 0, 1 - MIN_BOX_SIZE);
      const x = Number(rawX.toFixed(4));
      const y = Number(rawY.toFixed(4));
      const safeW = Number(clamp(box[2], MIN_BOX_SIZE, 1 - x).toFixed(4));
      const safeH = Number(clamp(box[3], MIN_BOX_SIZE, 1 - y).toFixed(4));
      await onSubmitSpot({
        photo_id: activePhotoId,
        box: [x, y, safeW, safeH],
        severity_final: severity,
      });
      // Stay open so the user can mark additional potholes on the same or other photos.
      addedInSession += 1;
      box = null;
      renderBox();
    } catch (error) {
      onError(`Could not save spot: ${error.message}`);
      btnSave.disabled = false;
    } finally {
      isSaving = false;
      btnSave.textContent = "Add Pothole Spot";
      renderBox();
    }
  });

  return {
    open,
    close,
    refreshSavedBoxes: renderBox,
    isOpen: () => isOpen,
    destroy: revokeActivePhotoUrl,
  };
}
