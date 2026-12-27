// Reusable responsive table pagination helper:
// - Mobile (< 820px): 5 items per page
// - Desktop (>= 820px): 10 items per page
// Includes Prev/Next buttons and an editable page number input clamped to [1..totalPages].

const DESKTOP_MQ = "(min-width: 820px)";

export function getTablePageSize() {
  return window.matchMedia?.(DESKTOP_MQ).matches ? 10 : 5;
}

export function onTablePageSizeChange(callback) {
  const mql = window.matchMedia?.(DESKTOP_MQ);
  if (!mql) return () => {};
  const handler = () => callback(getTablePageSize());
  mql.addEventListener("change", handler);
  return () => mql.removeEventListener("change", handler);
}

export function paginateItems(items, requestedPage = 1, pageSize = getTablePageSize()) {
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const page = Math.min(totalPages, Math.max(1, Math.floor(Number(requestedPage) || 1)));
  const startIndex = (page - 1) * pageSize;
  const endIndex = Math.min(totalItems, startIndex + pageSize);
  return {
    page,
    pageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    slice: items.slice(startIndex, endIndex),
  };
}

export function createPaginationBar({
  page,
  totalItems,
  totalPages,
  startIndex,
  endIndex,
  label = "items",
  onPageChange,
}) {
  if (totalPages <= 1) return null;

  const nav = document.createElement("nav");
  nav.className = "table-pagination";
  nav.setAttribute("aria-label", `${label} pagination`);

  const rangeText = document.createElement("span");
  rangeText.className = "pagination-range";
  rangeText.textContent = `Showing ${startIndex + 1}–${endIndex} of ${totalItems} ${label}`;

  const controls = document.createElement("div");
  controls.className = "pagination-controls";

  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "btn btn-sm btn-ghost";
  prevBtn.textContent = "Prev";
  prevBtn.disabled = page <= 1;
  prevBtn.addEventListener("click", () => onPageChange(page - 1));

  const pageForm = document.createElement("form");
  pageForm.className = "pagination-jump";

  const pageLabel = document.createElement("label");
  pageLabel.className = "pagination-jump-label";
  const inputId = `page-jump-${label.replace(/\s+/g, "-")}-${Math.random().toString(36).slice(2, 6)}`;
  pageLabel.htmlFor = inputId;
  pageLabel.textContent = "Page";

  const pageInput = document.createElement("input");
  pageInput.id = inputId;
  pageInput.type = "number";
  pageInput.inputMode = "numeric";
  pageInput.min = "1";
  pageInput.max = String(totalPages);
  pageInput.value = String(page);
  pageInput.className = "input input-sm pagination-input";
  pageInput.setAttribute("aria-label", `Jump to page (1 to ${totalPages})`);

  const totalSpan = document.createElement("span");
  totalSpan.className = "pagination-total";
  totalSpan.textContent = `of ${totalPages}`;

  function commitJump() {
    const parsed = Math.floor(Number.parseInt(pageInput.value, 10));
    if (!Number.isFinite(parsed)) {
      pageInput.value = String(page);
      return;
    }
    const clamped = Math.min(totalPages, Math.max(1, parsed));
    pageInput.value = String(clamped);
    if (clamped !== page) onPageChange(clamped);
  }

  pageForm.addEventListener("submit", (event) => {
    event.preventDefault();
    commitJump();
  });
  pageInput.addEventListener("change", commitJump);

  pageForm.append(pageLabel, pageInput, totalSpan);

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "btn btn-sm btn-ghost";
  nextBtn.textContent = "Next";
  nextBtn.disabled = page >= totalPages;
  nextBtn.addEventListener("click", () => onPageChange(page + 1));

  controls.append(prevBtn, pageForm, nextBtn);
  nav.append(rangeText, controls);
  return nav;
}
