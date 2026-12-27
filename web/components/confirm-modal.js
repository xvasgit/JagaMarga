// Reusable centered confirmation modal dialog (WCAG 2.1 AA alertdialog).
// Replaces browser window.confirm() for destructive delete actions and leaving during AI analysis.

const MODAL_ICONS = {
  danger:
    "M9 3h6l1 2h4v2H4V5h4l1-2Zm1 6h2v9h-2V9Zm4 0h2v9h-2V9ZM6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Z",
  warn: "M12 3 2 20h20L12 3Zm0 4.2 6.5 10.8h-13L12 7.2Zm-1 3.8v4h2v-4h-2Zm0 5v2h2v-2h-2Z",
  ok: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.2-3.5-3.5 1.4-1.4 2.1 2.1 4.5-4.5 1.4 1.4-5.9 5.9Z",
};

let activeModalCleanup = null;

export function confirmDialog({
  title = "Please confirm",
  message = "",
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "danger",
} = {}) {
  if (activeModalCleanup) {
    activeModalCleanup(false);
  }

  return new Promise((resolve) => {
    const previouslyFocused = document.activeElement;
    const toneKey = tone === "warn" ? "warn" : tone === "ok" ? "ok" : "danger";
    const confirmBtnTone =
      toneKey === "warn" ? "btn-accent" : toneKey === "ok" ? "btn-ok" : "btn-danger";

    const backdrop = document.createElement("div");
    backdrop.className = "confirm-backdrop";
    backdrop.dataset.confirmModal = "true";

    const dialog = document.createElement("div");
    dialog.className = "confirm-dialog";
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "confirm-modal-title");
    dialog.setAttribute("aria-describedby", "confirm-modal-desc");

    const head = document.createElement("div");
    head.className = "confirm-head";

    const iconWrap = document.createElement("span");
    iconWrap.className = `confirm-icon is-${toneKey}`;
    iconWrap.setAttribute("aria-hidden", "true");
    iconWrap.innerHTML = `<svg class="icon" viewBox="0 0 24 24"><path d="${MODAL_ICONS[toneKey]}" fill="currentColor"/></svg>`;

    const titleEl = document.createElement("h2");
    titleEl.id = "confirm-modal-title";
    titleEl.className = "confirm-title";
    titleEl.textContent = title;
    head.append(iconWrap, titleEl);

    const descEl = document.createElement("p");
    descEl.id = "confirm-modal-desc";
    descEl.className = "confirm-desc";
    descEl.textContent = message;

    const actions = document.createElement("div");
    actions.className = "confirm-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-ghost";
    cancelBtn.textContent = cancelLabel;

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = `btn ${confirmBtnTone}`;
    confirmBtn.textContent = confirmLabel;

    actions.append(cancelBtn, confirmBtn);
    dialog.append(head, descEl, actions);
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);

    function finish(result) {
      document.removeEventListener("keydown", handleKeydown);
      backdrop.remove();
      activeModalCleanup = null;
      if (previouslyFocused instanceof HTMLElement) {
        previouslyFocused.focus();
      }
      resolve(result);
    }

    function handleKeydown(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
        return;
      }
      if (event.key === "Tab") {
        const focusables = [cancelBtn, confirmBtn];
        const idx = focusables.indexOf(document.activeElement);
        if (event.shiftKey && idx <= 0) {
          event.preventDefault();
          confirmBtn.focus();
        } else if (!event.shiftKey && idx === focusables.length - 1) {
          event.preventDefault();
          cancelBtn.focus();
        }
      }
    }

    activeModalCleanup = finish;
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) finish(false);
    });
    cancelBtn.addEventListener("click", () => finish(false));
    confirmBtn.addEventListener("click", () => finish(true));
    document.addEventListener("keydown", handleKeydown);

    requestAnimationFrame(() => cancelBtn.focus());
  });
}
