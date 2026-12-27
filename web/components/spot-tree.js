// Reusable text-only Photo -> Spot tree view with responsive pagination
// (5 items/page on mobile, 10 items/page on desktop, with Prev/Next and editable page number).

import { createPaginationBar, paginateItems } from "./pagination.js";
import { isLocationConfirmed, isSpotFullyConfirmed } from "./spot-card.js";

export function spotRowStatus(spot, isLocked) {
  if (isLocked) return { label: "Sent (locked)", cls: "pill-info" };
  if (spot.status === "rejected") return { label: "Dismissed", cls: "pill-neutral" };
  if (isSpotFullyConfirmed(spot)) return { label: "Confirmed", cls: "pill-ok" };
  if (spot.authority?.question) return { label: "Authority check", cls: "pill-warn" };
  if (isLocationConfirmed(spot)) return { label: "Confirm spot", cls: "pill-warn" };
  return { label: "Waiting", cls: "pill-warn" };
}

export function severityPillMeta(spot) {
  const sev = spot.severity_final ?? spot.severity_ai;
  if (!sev) return { label: "Not set", cls: "pill-neutral" };
  const label = sev[0].toUpperCase() + sev.slice(1);
  const cls = sev === "severe" ? "pill-err" : sev === "moderate" ? "pill-warn" : "pill-info";
  return { label, cls };
}

function spotMatchesFilter(spot, sentSpotIds, filter) {
  if (filter === "all") return true;
  const isSent = sentSpotIds.has(spot.id);
  if (filter === "sent") return isSent;
  if (filter === "confirmed") return !isSent && isSpotFullyConfirmed(spot);
  if (filter === "waiting") {
    return !isSent && spot.status !== "rejected" && !isSpotFullyConfirmed(spot);
  }
  return true;
}

function collectVisibleEntries(trip, sentSpotIds, filter) {
  const photos = trip.photos ?? [];
  const includeEmptyPhotos = trip.mode === "photo" || photos.length <= 10;
  const photoOrder = new Map();
  const spotsByPhoto = new Map();

  for (const [idx, photo] of photos.entries()) {
    photoOrder.set(photo.id, idx + 1);
    spotsByPhoto.set(photo.id, []);
  }

  for (const [spotIdx, spot] of (trip.spots ?? []).entries()) {
    if (!spotsByPhoto.has(spot.photo_id)) {
      photoOrder.set(spot.photo_id, photoOrder.size + 1);
      spotsByPhoto.set(spot.photo_id, []);
    }
    spotsByPhoto.get(spot.photo_id).push({ spot, index: spotIdx });
  }

  const entries = [];
  for (const [photoId, spotList] of spotsByPhoto.entries()) {
    const photoNumber = photoOrder.get(photoId) ?? 1;
    if (spotList.length === 0) {
      if (includeEmptyPhotos && (filter === "all" || filter === "waiting")) {
        entries.push({ kind: "unmarked", photoId, photoNumber });
      }
      continue;
    }
    for (const item of spotList) {
      if (spotMatchesFilter(item.spot, sentSpotIds, filter)) {
        entries.push({ kind: "spot", photoId, photoNumber, spot: item.spot, index: item.index });
      }
    }
  }
  return entries;
}

function createUnmarkedPhotoRow({ photoId, photoNumber, mode, onMarkPhoto }) {
  const row = document.createElement(mode === "link" ? "a" : "button");
  if (mode === "link") {
    row.href = `/reports/review/?manual=1&photo=${encodeURIComponent(photoId)}`;
    row.className = "manage-row is-spots manage-row-link";
  } else {
    row.type = "button";
    row.className = "manage-row is-spots";
    row.addEventListener("click", () => onMarkPhoto?.(photoId));
  }

  const primary = document.createElement("div");
  primary.className = "manage-row-primary";
  const titleBox = document.createElement("div");
  titleBox.style.minWidth = "0";
  const title = document.createElement("span");
  title.className = "manage-row-title";
  title.textContent = `Photo #${photoNumber}`;
  const sub = document.createElement("span");
  sub.className = "manage-row-sub";
  sub.textContent = "Saved photo · No pothole marked yet";
  titleBox.append(title, sub);
  primary.appendChild(titleBox);

  const cells = document.createElement("div");
  cells.className = "manage-row-cells";

  const sevPill = document.createElement("span");
  sevPill.className = "pill pill-neutral";
  sevPill.textContent = "Not set";

  const locPill = document.createElement("span");
  locPill.className = "pill pill-neutral";
  locPill.textContent = "Pending mark";

  const statusPill = document.createElement("span");
  statusPill.className = "pill pill-warn";
  statusPill.textContent = "Unmarked";

  const actionLabel = document.createElement("span");
  actionLabel.className = "manage-row-action";
  actionLabel.textContent = "Mark →";

  cells.append(sevPill, locPill, statusPill, actionLabel);
  row.append(primary, cells);
  return row;
}

function createSpotRow({
  spot,
  index,
  photoNumber,
  isChild,
  mode,
  selectedSpotId,
  sentSpotIds,
  onSelectSpot,
}) {
  const isSelected = mode === "select" && spot.id === selectedSpotId;
  const sevMeta = severityPillMeta(spot);
  const locOk = isLocationConfirmed(spot);
  const stMeta = spotRowStatus(spot, sentSpotIds.has(spot.id));

  const row = document.createElement(mode === "link" ? "a" : "button");
  if (mode === "link") {
    row.href = `/reports/review/?spot=${encodeURIComponent(spot.id)}`;
    row.className = `manage-row is-spots manage-row-link${isChild ? " is-tree-child" : ""}`;
  } else {
    row.type = "button";
    row.className = `manage-row is-spots${isChild ? " is-tree-child" : ""}${isSelected ? " is-selected" : ""}`;
    row.setAttribute("aria-expanded", String(isSelected));
    row.addEventListener("click", () => onSelectSpot?.(spot.id));
  }
  row.dataset.spotRowId = spot.id;

  const primary = document.createElement("div");
  primary.className = "manage-row-primary";
  const titleBox = document.createElement("div");
  titleBox.style.minWidth = "0";
  const title = document.createElement("span");
  title.className = "manage-row-title";
  title.textContent = isChild ? `Spot #${index + 1}` : `Photo #${photoNumber} · Spot #${index + 1}`;
  const sub = document.createElement("span");
  sub.className = "manage-row-sub";
  sub.dataset.cellRoad = "true";
  sub.textContent = `${spot.source === "user" ? "Manual" : "AI"} · ${spot.road_name ?? "Location pending"}`;
  titleBox.append(title, sub);
  primary.appendChild(titleBox);

  const cells = document.createElement("div");
  cells.className = "manage-row-cells";

  const sevPill = document.createElement("span");
  sevPill.className = `pill ${sevMeta.cls}`;
  sevPill.dataset.cellSev = "true";
  sevPill.textContent = sevMeta.label;

  const locPill = document.createElement("span");
  locPill.className = `pill ${locOk ? "pill-ok" : "pill-warn"}`;
  locPill.dataset.cellLoc = "true";
  locPill.textContent = locOk ? "Pin confirmed" : "Needs pin";

  const statusPill = document.createElement("span");
  statusPill.className = `pill ${stMeta.cls}`;
  statusPill.dataset.cellStatus = "true";
  statusPill.textContent = stMeta.label;

  const actionLabel = document.createElement("span");
  actionLabel.className = "manage-row-action";
  actionLabel.textContent = mode === "link" ? "Review →" : isSelected ? "Hide ▲" : "Open ▼";

  cells.append(sevPill, locPill, statusPill, actionLabel);
  row.append(primary, cells);
  return row;
}

export function renderSpotTree({
  trip,
  sentSpotIds,
  mode = "link",
  selectedSpotId = null,
  defaultOpenGroups = true,
  filter = "all",
  page = 1,
  onPageChange,
  onSelectSpot,
  onMarkPhoto,
}) {
  const wrap = document.createElement("div");
  wrap.className = "manage-table-wrap spot-tree";

  const head = document.createElement("div");
  head.className = "manage-table-head is-spots";
  head.innerHTML =
    "<span>Photo &amp; Spot</span><span>Severity</span><span>Location</span><span>Status</span><span style='text-align:right'>Action</span>";

  const body = document.createElement("div");
  body.className = "manage-table-rows";

  const allEntries = collectVisibleEntries(trip, sentSpotIds, filter);
  const paged = paginateItems(allEntries, page);

  if (paged.totalItems === 0) {
    const emptyRow = document.createElement("div");
    emptyRow.className = "empty-state";
    emptyRow.style.padding = "1.25rem";
    const p = document.createElement("p");
    p.className = "card-desc";
    p.style.margin = "0";
    p.textContent = "No spots match this filter.";
    emptyRow.appendChild(p);
    body.appendChild(emptyRow);
    wrap.append(head, body);
    return wrap;
  }

  // Group ONLY the current page's entries by photoId so mobile renders <=5 & desktop <=10 items
  const pageGroups = new Map();
  for (const entry of paged.slice) {
    if (!pageGroups.has(entry.photoId)) {
      pageGroups.set(entry.photoId, {
        photoId: entry.photoId,
        photoNumber: entry.photoNumber,
        unmarked: entry.kind === "unmarked",
        items: [],
      });
    }
    if (entry.kind === "spot") {
      pageGroups.get(entry.photoId).items.push({ spot: entry.spot, index: entry.index });
    }
  }

  for (const group of pageGroups.values()) {
    if (group.unmarked || group.items.length === 0) {
      body.appendChild(
        createUnmarkedPhotoRow({
          photoId: group.photoId,
          photoNumber: group.photoNumber,
          mode,
          onMarkPhoto,
        }),
      );
      continue;
    }

    if (group.items.length === 1) {
      const { spot, index } = group.items[0];
      body.appendChild(
        createSpotRow({
          spot,
          index,
          photoNumber: group.photoNumber,
          isChild: false,
          mode,
          selectedSpotId,
          sentSpotIds,
          onSelectSpot,
        }),
      );
      continue;
    }

    const details = document.createElement("details");
    details.className = "spot-tree-group";
    details.open =
      defaultOpenGroups ||
      group.items.some(({ spot }) => mode === "select" && spot.id === selectedSpotId);

    const firstSpot = group.items[0].spot;
    const confirmedCount = group.items.filter(
      ({ spot }) => sentSpotIds.has(spot.id) || isSpotFullyConfirmed(spot),
    ).length;
    const allLocConfirmed = group.items.every(({ spot }) => isLocationConfirmed(spot));

    const summary = document.createElement("summary");
    summary.className = "spot-tree-parent";

    const parentLeft = document.createElement("div");
    parentLeft.className = "spot-tree-parent-copy";
    const parentTitle = document.createElement("strong");
    parentTitle.textContent = `Photo #${group.photoNumber} (${group.items.length} spots)`;
    const parentRoad = document.createElement("span");
    parentRoad.className = "manage-row-sub";
    parentRoad.textContent = firstSpot.road_name ?? "Shared photo location";
    parentLeft.append(parentTitle, parentRoad);

    const parentRight = document.createElement("div");
    parentRight.className = "spot-tree-parent-badges";

    const locBadge = document.createElement("span");
    locBadge.className = `pill ${allLocConfirmed ? "pill-ok" : "pill-warn"}`;
    locBadge.textContent = allLocConfirmed ? "Pin confirmed" : "Needs pin";

    const countBadge = document.createElement("span");
    countBadge.className = `pill ${confirmedCount === group.items.length ? "pill-ok" : "pill-neutral"}`;
    countBadge.textContent = `${confirmedCount}/${group.items.length} confirmed`;

    parentRight.append(locBadge, countBadge);
    summary.append(parentLeft, parentRight);

    const childrenWrap = document.createElement("div");
    childrenWrap.className = "spot-tree-children";

    for (const { spot, index } of group.items) {
      childrenWrap.appendChild(
        createSpotRow({
          spot,
          index,
          photoNumber: group.photoNumber,
          isChild: true,
          mode,
          selectedSpotId,
          sentSpotIds,
          onSelectSpot,
        }),
      );
    }

    details.append(summary, childrenWrap);
    body.appendChild(details);
  }

  wrap.append(head, body);

  if (onPageChange) {
    const pager = createPaginationBar({
      ...paged,
      label: "spots",
      onPageChange,
    });
    if (pager) wrap.appendChild(pager);
  }

  return wrap;
}
