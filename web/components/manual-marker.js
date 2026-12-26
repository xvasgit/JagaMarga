// Reusable manual pothole marking component: pointer tap/drag + full keyboard controls
// (WCAG 2.5.7 dragging alternative) producing a normalized [x, y, w, h] box.

import { photoUrl } from "../api.js";
import { clamp } from "../lib/dom.js";

const MIN_BOX_SIZE = 0.05;
const DEFAULT_TAP_W = 0.24;
const DEFAULT_TAP_H = 0.2;

export function createManualMarker({ onSubmitSpot, onError }) {
  const panelEl = document.getElementById("manual-panel");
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
  let activePhotoId = null;
  let activePhotoUrl = null;
  let box = null; // [x, y, w, h]
  let severity = "moderate";
  let dragStart = null;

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
    if (!box) {
      boxHintEl.textContent =
        "Tap directly on the pothole, drag to draw a box, or press Place Centered Box.";
      btnSave.disabled = true;
      return;
    }
    const [x, y, w, h] = box;
    const ns = "http://www.w3.org/2000/svg";
    const rect = document.createElementNS(ns, "rect");
    rect.setAttribute("class", "bbox-rect-manual");
    rect.setAttribute("x", String(x));
    rect.setAttribute("y", String(y));
    rect.setAttribute("width", String(w));
    rect.setAttribute("height", String(h));
    svgEl.appendChild(rect);

    boxHintEl.textContent =
      "Pothole marked. Tap, drag, or use arrow keys (+ / - to resize), then choose Add Pothole Spot.";
    btnSave.disabled = false;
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

  async function loadPhoto(photoId) {
    activePhotoId = photoId;
    box = null;
    renderBox();
    revokeActivePhotoUrl();
    try {
      activePhotoUrl = await photoUrl(photoId);
      imgEl.src = activePhotoUrl;
    } catch (error) {
      onError(`Could not load photo for manual marking: ${error.message}`);
    }
  }

  async function open(photos) {
    if (!photos || photos.length === 0) return;
    isOpen = true;
    panelEl.hidden = false;

    photoSelectEl.replaceChildren();
    for (const [idx, photo] of photos.entries()) {
      const option = document.createElement("option");
      option.value = photo.id;
      option.textContent = `Photo ${idx + 1} (${photo.id})`;
      photoSelectEl.appendChild(option);
    }
    photoSelectWrapEl.hidden = photos.length <= 1;

    const firstId = photos[0].id;
    photoSelectEl.value = firstId;
    await loadPhoto(firstId);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    panelEl.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
  }

  function close() {
    isOpen = false;
    panelEl.hidden = true;
    box = null;
    renderBox();
    revokeActivePhotoUrl();
  }

  photoSelectEl.addEventListener("change", () => loadPhoto(photoSelectEl.value));
  btnClose.addEventListener("click", close);
  btnClearBox.addEventListener("click", () => {
    box = null;
    renderBox();
  });

  btnSave.addEventListener("click", async () => {
    if (!activePhotoId || !box) return;
    btnSave.disabled = true;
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
      close();
    } catch (error) {
      onError(`Could not save spot: ${error.message}`);
      btnSave.disabled = false;
    }
  });

  return {
    open,
    close,
    isOpen: () => isOpen,
    destroy: revokeActivePhotoUrl,
  };
}
