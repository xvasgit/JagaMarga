// Reusable accessible dropdown/drop-up filter menu controller with outside-click
// dismissal, Escape key handling, aria-expanded sync, and focus restoration.

export function createFilterDropdown({
  triggerBtn,
  menuEl,
  closeBtn,
  applyBtn,
  focusOnOpen,
  onBeforeOpen,
}) {
  let open = false;

  function setOpen(nextOpen, { restoreFocus = false } = {}) {
    if (!menuEl || !triggerBtn) return;
    if (nextOpen && !open) onBeforeOpen?.();
    open = nextOpen;
    menuEl.hidden = !open;
    triggerBtn.setAttribute("aria-expanded", String(open));
    if (open) {
      focusOnOpen?.focus();
    } else if (restoreFocus) {
      triggerBtn.focus();
    }
  }

  function handleTriggerClick() {
    setOpen(!open);
  }

  function handleCloseClick() {
    setOpen(false, { restoreFocus: true });
  }

  function handleDocClick(event) {
    if (!open) return;
    if (!menuEl?.contains(event.target) && !triggerBtn?.contains(event.target)) {
      setOpen(false);
    }
  }

  function handleDocKeydown(event) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false, { restoreFocus: true });
    }
  }

  triggerBtn?.addEventListener("click", handleTriggerClick);
  closeBtn?.addEventListener("click", handleCloseClick);
  applyBtn?.addEventListener("click", handleCloseClick);
  document.addEventListener("click", handleDocClick);
  document.addEventListener("keydown", handleDocKeydown);

  return {
    open: () => setOpen(true),
    close: (opts) => setOpen(false, opts),
    toggle: () => setOpen(!open),
    isOpen: () => open,
    destroy() {
      triggerBtn?.removeEventListener("click", handleTriggerClick);
      closeBtn?.removeEventListener("click", handleCloseClick);
      applyBtn?.removeEventListener("click", handleCloseClick);
      document.removeEventListener("click", handleDocClick);
      document.removeEventListener("keydown", handleDocKeydown);
    },
  };
}
