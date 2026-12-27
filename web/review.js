// Review panel inside the unified My Reports workspace:
// - Compact scannable Spots Management Table (Spot, Severity, Location, Status, Detail)
// - Click any spot row to open its full SpotCard detail editor cleanly without endless scrolling
// - Multi-spot ManualMarker always accessible (even when AI made a wrong detection)
// - Shared-photo pin confirmation + zero-flicker background severity save

import {
  addSpot,
  analyze,
  deleteSpot,
  getTrip,
  patchSpot,
  photoUrl,
  waitForAnalysis,
} from "./api.js";
import { confirmDialog } from "./components/confirm-modal.js";
import { createManualMarker } from "./components/manual-marker.js";
import { getTablePageSize, onTablePageSizeChange } from "./components/pagination.js";
import {
  createSpotCard,
  isLocationConfirmed,
  isSpotFullyConfirmed,
  isUnconfirmedMark,
  UNCONFIRMED_MARK,
} from "./components/spot-card.js";
import { renderSpotTree, severityPillMeta, spotRowStatus } from "./components/spot-tree.js";
import { setScopeChip, setStatusStrip } from "./lib/dom.js";
import { getSentSpotIds, renderTripMetricsStrip } from "./lib/trip-helpers.js";

export function initReview({
  initialSpotId = null,
  initialPhotoId = null,
  openManualOnLoad = false,
  onTripUpdated,
  onTripDeleted,
  onOpenReportsTab,
}) {
  const emptyEl = document.getElementById("review-empty");
  const contentEl = document.getElementById("review-content");
  const btnOpenManual = document.getElementById("btn-open-manual");
  const btnProceedReports = document.getElementById("btn-proceed-reports");
  const btnRetryAnalysis = document.getElementById("btn-retry-analysis");
  const btnRefresh = document.getElementById("btn-refresh-trip");
  const btnNewTrip = document.getElementById("btn-new-trip");
  const summaryEl = document.getElementById("trip-summary");
  const ownerEl = document.getElementById("review-trip-owner");
  const feedbackEl = document.getElementById("review-feedback");
  const spotsListEl = document.getElementById("spots-list");
  const readinessEl = document.getElementById("review-readiness-summary");

  let currentTrip = null;
  let cachedTripId = null;
  let manualDismissedForTripId = null;
  let selectedSpotId = initialSpotId;
  let spotsPage = 1;
  let didApplyInitialManual = false;
  const photoUrlCache = new Map(); // photo_id -> objectURL (kept alive while on same trip)
  const spotMaps = new Map(); // spot_id -> Leaflet map instance
  const severityReqSeq = new Map(); // spot_id -> latest request sequence number

  const setFeedback = (msg, tone = "neutral", opts) => setStatusStrip(feedbackEl, msg, tone, opts);

  function cleanupMaps() {
    for (const map of spotMaps.values()) map.remove();
    spotMaps.clear();
  }

  function cleanupPhotos() {
    for (const url of photoUrlCache.values()) {
      if (url) URL.revokeObjectURL(url);
    }
    photoUrlCache.clear();
    cachedTripId = null;
  }

  async function ensurePhotoUrl(photoId) {
    if (photoUrlCache.has(photoId)) return photoUrlCache.get(photoId);
    try {
      const url = await photoUrl(photoId);
      photoUrlCache.set(photoId, url);
      return url;
    } catch {
      photoUrlCache.set(photoId, null);
      return null;
    }
  }

  function getUnlockedPhotos(trip) {
    if (!trip) return [];
    const sentSpotIds = getSentSpotIds(trip.id);
    const lockedPhotoIds = new Set(
      (trip.spots ?? []).filter((s) => sentSpotIds.has(s.id)).map((s) => s.photo_id),
    );
    return (trip.photos ?? []).filter((p) => !lockedPhotoIds.has(p.id));
  }

  function isPhotoLockedInTrip(trip, photoId) {
    if (!trip || !photoId) return false;
    const sentSpotIds = getSentSpotIds(trip.id);
    return (trip.spots ?? []).some((s) => s.photo_id === photoId && sentSpotIds.has(s.id));
  }
  function getFirstIndexByPhoto(spots) {
    const map = new Map();
    for (const [idx, s] of spots.entries()) {
      if (!map.has(s.photo_id)) map.set(s.photo_id, idx + 1);
    }
    return map;
  }

  function buildCardForSpot(spot, index, sentSpotIds, firstIndexByPhoto) {
    const firstIdx = firstIndexByPhoto?.get(spot.photo_id) ?? index + 1;
    const sharedPhotoFirstIndex = firstIdx < index + 1 ? firstIdx : null;
    return createSpotCard({
      spot,
      index,
      loadedPhotoUrl: photoUrlCache.get(spot.photo_id) ?? null,
      isLocked: sentSpotIds.has(spot.id),
      sharedPhotoFirstIndex,
      registerMap: (map) => {
        const old = spotMaps.get(spot.id);
        if (old && old !== map) old.remove();
        spotMaps.set(spot.id, map);
      },
      onPatch: applySpotPatch,
      onSavePin: applyPinForPhoto,
      onAnswerQuestion: applyQuestionAnswerForPhoto,
      onSeverityChange: applySeverityInPlace,
      onRemove: removeSpot,
      onWarn: (msg) => setFeedback(msg, "warn"),
    });
  }

  function manualOpenOptions(trip) {
    if (!trip || trip.spots.length === 0) {
      return {
        reasonTitle:
          trip?.status === "failed"
            ? "Automatic detection failed — please mark the pothole manually"
            : "No potholes were detected automatically",
        reasonDesc:
          "Small or distant potholes can be missed by the AI model. Tap or drag on the photo below to mark one or more potholes manually so you can still file a report.",
        tone: "warn",
      };
    }
    return {
      reasonTitle: "Manual pothole marking (fix AI misses or add spots)",
      reasonDesc:
        "Existing spots on this photo appear as green dashed outlines. Tap or drag to add any pothole the AI missed; saved locations on the same photo sync automatically.",
      tone: "info",
    };
  }

  async function deletePhotoFromTrip(photoId) {
    if (!currentTrip) return;
    const sentSpotIds = getSentSpotIds(currentTrip.id);
    const spotsOnPhoto = currentTrip.spots.filter((s) => s.photo_id === photoId);
    if (spotsOnPhoto.some((s) => sentSpotIds.has(s.id))) {
      setFeedback(
        "This photo belongs to a sent report. Delete the report in My Reports to remove its photo.",
        "warn",
      );
      return;
    }

    setFeedback("Deleting photo from server…", "neutral", { loading: true });
    let tripDeleted = false;

    if (spotsOnPhoto.length > 0) {
      for (const spot of spotsOnPhoto) {
        const res = await deleteSpot(spot.id);
        if (res.trip_deleted) {
          tripDeleted = true;
          break;
        }
      }
    } else {
      // Backend deletes a photo automatically when its last spot is deleted via erase_spots().
      const tempSpot = await addSpot(currentTrip.id, {
        photo_id: photoId,
        box: [0.45, 0.45, 0.1, 0.1],
        severity_final: "minor",
      });
      const res = await deleteSpot(tempSpot.id);
      tripDeleted = Boolean(res.trip_deleted);
    }

    if (tripDeleted) {
      manualMarker.close();
      await onTripDeleted(currentTrip);
      return;
    }

    const updated = await getTrip(currentTrip.id);
    if (selectedSpotId && !updated.spots.some((s) => s.id === selectedSpotId)) {
      selectedSpotId = null;
    }
    setFeedback("Photo deleted from server.", "ok");
    await render(updated);
    const remainingUnlocked = getUnlockedPhotos(updated);
    if (remainingUnlocked.length > 0 && manualMarker.isOpen()) {
      await manualMarker.open(remainingUnlocked, manualOpenOptions(updated));
    } else {
      manualMarker.close();
    }
    await onTripUpdated(updated, { invalidatedDrafts: true });
  }

  const manualMarker = createManualMarker({
    getExistingSpots: () => currentTrip?.spots ?? [],
    isPhotoLocked: (photoId) => {
      if (!currentTrip) return false;
      const sentSpotIds = getSentSpotIds(currentTrip.id);
      return currentTrip.spots.some((s) => s.photo_id === photoId && sentSpotIds.has(s.id));
    },
    onDeletePhoto: deletePhotoFromTrip,
    onManualClosed: () => {
      manualDismissedForTripId = currentTrip?.id ?? null;
    },
    onSubmitSpot: async (spotPayload) => {
      if (!currentTrip) return;
      setFeedback("Checking the marked area with AI…", "neutral", { loading: true });
      const created = await addSpot(currentTrip.id, spotPayload);

      const siblingWithConfirmedPin = currentTrip.spots.find(
        (s) => s.photo_id === created.photo_id && s.lat != null && s.lon != null && s.accuracy_m === 0,
      );

      const patchPayload = { status: "pending" };
      if (siblingWithConfirmedPin) {
        patchPayload.lat = siblingWithConfirmedPin.lat;
        patchPayload.lon = siblingWithConfirmedPin.lon;
      }

      let spot = created;
      try {
        spot = await patchSpot(created.id, patchPayload);
      } catch {
        // Fall back to created spot if patch fails.
      }
      currentTrip.spots.push(spot);
      selectedSpotId = spot.id;
      if (isUnconfirmedMark(spot)) setFeedback(UNCONFIRMED_MARK, "warn");
      else {
        setFeedback(
          `Spot #${currentTrip.spots.length} added — mark another pothole or close to review and confirm.`,
          "ok",
        );
      }
      await renderSpotsList(currentTrip);
      manualMarker.refreshSavedBoxes();
      await onTripUpdated(currentTrip, { invalidatedDrafts: true });
    },
    onError: (msg) => setFeedback(msg, "err"),
  });

  function updateTableRowInPlace(spot, sentSpotIds) {
    const row = spotsListEl.querySelector(`[data-spot-row-id="${CSS.escape(spot.id)}"]`);
    if (!row) return;
    const sevMeta = severityPillMeta(spot);
    const sevEl = row.querySelector("[data-cell-sev]");
    if (sevEl) {
      sevEl.className = `pill ${sevMeta.cls}`;
      sevEl.textContent = sevMeta.label;
    }
    const locOk = isLocationConfirmed(spot);
    const locEl = row.querySelector("[data-cell-loc]");
    if (locEl) {
      locEl.className = `pill ${locOk ? "pill-ok" : "pill-warn"}`;
      locEl.textContent = locOk ? "Pin confirmed" : "Needs pin";
    }
    const stMeta = spotRowStatus(spot, sentSpotIds.has(spot.id));
    const stEl = row.querySelector("[data-cell-status]");
    if (stEl) {
      stEl.className = `pill ${stMeta.cls}`;
      stEl.textContent = stMeta.label;
    }
    const subEl = row.querySelector("[data-cell-road]");
    if (subEl) {
      subEl.textContent = `${spot.source === "user" ? "Manual" : "AI"} · ${spot.road_name ?? "Location pending"}`;
    }
  }

  // Background-only severity save: keeps table row & active detail card steady with zero flicker.
  async function applySeverityInPlace(spot, level, { onRollback } = {}) {
    const seq = (severityReqSeq.get(spot.id) ?? 0) + 1;
    severityReqSeq.set(spot.id, seq);

    try {
      const updated = await patchSpot(spot.id, { severity_final: level });
      if (severityReqSeq.get(spot.id) !== seq || !currentTrip) return;
      const idx = currentTrip.spots.findIndex((s) => s.id === spot.id);
      if (idx !== -1) currentTrip.spots[idx] = updated;
      const sentSpotIds = getSentSpotIds(currentTrip.id);
      updateTableRowInPlace(updated, sentSpotIds);
      updateSummaryAndReadiness(currentTrip, sentSpotIds);
      setFeedback(`Severity updated to ${level}.`, "ok");
      await onTripUpdated(currentTrip, { invalidatedDrafts: true });
    } catch (error) {
      if (severityReqSeq.get(spot.id) !== seq) return;
      onRollback?.();
      setFeedback(`Could not save severity: ${error.message}`, "err");
    }
  }

  async function replaceActiveDetailCard(updatedSpot, sentSpotIds, firstIndexByPhoto) {
    const idx = currentTrip.spots.findIndex((s) => s.id === updatedSpot.id);
    if (idx === -1) return false;
    currentTrip.spots[idx] = updatedSpot;
    updateTableRowInPlace(updatedSpot, sentSpotIds);

    const existingCard = spotsListEl.querySelector(`[data-spot-id="${CSS.escape(updatedSpot.id)}"]`);
    if (!existingCard) return true;
    const oldMap = spotMaps.get(updatedSpot.id);
    if (oldMap) {
      oldMap.remove();
      spotMaps.delete(updatedSpot.id);
    }
    await ensurePhotoUrl(updatedSpot.photo_id);
    const freshCard = buildCardForSpot(updatedSpot, idx, sentSpotIds, firstIndexByPhoto);
    existingCard.replaceWith(freshCard);
    return true;
  }

  // Save pin location once and sync to all unlocked spots sharing the same photo.
  // Preserves any backend toll/main-road disambiguation question so the user chooses the right authority.
  async function applyPinForPhoto(spot, lat, lon) {
    setFeedback("Confirming location pin…", "neutral", { loading: true });
    try {
      const sentSpotIds = getSentSpotIds(currentTrip.id);
      const targets = currentTrip.spots.filter(
        (s) => s.photo_id === spot.photo_id && !sentSpotIds.has(s.id),
      );
      const updatedList = await Promise.all(
        targets.map((target) => patchSpot(target.id, { lat, lon })),
      );
      if (!currentTrip) return;

      const firstIndexByPhoto = getFirstIndexByPhoto(currentTrip.spots);
      for (const updated of updatedList) {
        await replaceActiveDetailCard(updated, sentSpotIds, firstIndexByPhoto);
      }
      updateSummaryAndReadiness(currentTrip, sentSpotIds);

      const hasQuestion = updatedList.some((u) => Boolean(u.authority?.question));
      if (hasQuestion) {
        setFeedback(
          "Location confirmed. Answer the Road Authority Check question below, then tap Correct.",
          "ok",
        );
      } else {
        setFeedback(
          updatedList.length > 1
            ? `Location confirmed for all ${updatedList.length} spots on this photo. Now tap Correct below.`
            : "Location confirmed. Now tap Correct below to confirm this pothole.",
          "ok",
        );
      }
      await onTripUpdated(currentTrip, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Could not save pin: ${error.message}`, "err");
    }
  }

  // Answer toll/main-road disambiguation question once and sync across spots on the same photo.
  async function applyQuestionAnswerForPhoto(spot, answer) {
    const questionType = spot.authority?.question?.type;
    setFeedback("Updating road authority…", "neutral", { loading: true });
    try {
      const sentSpotIds = getSentSpotIds(currentTrip.id);
      const targets = currentTrip.spots.filter(
        (s) =>
          s.photo_id === spot.photo_id &&
          !sentSpotIds.has(s.id) &&
          (s.id === spot.id || (questionType && s.authority?.question?.type === questionType)),
      );
      const updatedList = await Promise.all(
        targets.map((target) => patchSpot(target.id, { answer })),
      );
      if (!currentTrip) return;

      const firstIndexByPhoto = getFirstIndexByPhoto(currentTrip.spots);
      for (const updated of updatedList) {
        await replaceActiveDetailCard(updated, sentSpotIds, firstIndexByPhoto);
      }
      updateSummaryAndReadiness(currentTrip, sentSpotIds);

      const primaryUpdated = updatedList.find((u) => u.id === spot.id) ?? updatedList[0];
      if (primaryUpdated?.authority?.question) {
        setFeedback("One more Road Authority Check question below to pinpoint the road.", "ok");
      } else {
        const authName = primaryUpdated?.authority?.name || "road authority";
        setFeedback(
          `Authority matched: ${authName}. Now tap Correct below to confirm this pothole.`,
          "ok",
        );
      }
      await onTripUpdated(currentTrip, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Could not save answer: ${error.message}`, "err");
    }
  }

  async function applySpotPatch(spot, changes, successMsg) {
    setFeedback("Saving changes…", "neutral", { loading: true });
    try {
      const updated = await patchSpot(spot.id, changes);
      if (!currentTrip) return;
      const sentSpotIds = getSentSpotIds(currentTrip.id);
      const firstIndexByPhoto = getFirstIndexByPhoto(currentTrip.spots);
      await replaceActiveDetailCard(updated, sentSpotIds, firstIndexByPhoto);
      updateSummaryAndReadiness(currentTrip, sentSpotIds);
      setFeedback(successMsg, "ok");
      await onTripUpdated(currentTrip, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Update failed: ${error.message}`, "err");
    }
  }

  async function removeSpot(spot, index) {
    const ok = await confirmDialog({
      title: `Delete Spot #${index + 1}?`,
      message: `Delete spot #${index + 1}, its photo, and its draft report? This cannot be undone.`,
      confirmLabel: "Delete Spot",
      cancelLabel: "Cancel",
      tone: "danger",
    });
    if (!ok) return;
    setFeedback("Deleting spot…", "neutral", { loading: true });
    try {
      const { trip_deleted: tripDeleted } = await deleteSpot(spot.id);
      if (tripDeleted) {
        await onTripDeleted(currentTrip);
        return;
      }
      const updated = await getTrip(currentTrip.id);
      if (selectedSpotId === spot.id) selectedSpotId = null;
      setFeedback(`Spot #${index + 1} and its draft report were deleted.`, "ok");
      await render(updated);
      await onTripUpdated(updated, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Could not delete the spot: ${error.message}`, "err");
    }
  }

  async function retryFailedAnalysis() {
    if (!currentTrip || currentTrip.status !== "failed") return;
    btnRetryAnalysis.disabled = true;
    setFeedback("Retrying automatic pothole detection…", "neutral", { loading: true });
    try {
      await analyze(currentTrip.id, []);
      const refreshed = await waitForAnalysis(currentTrip.id, 1000);
      setFeedback(
        refreshed.status === "ready"
          ? `Retry complete: ${refreshed.spots.length} spot(s) detected.`
          : "Analysis failed again. You can still mark potholes manually.",
        refreshed.status === "ready" ? "ok" : "warn",
      );
      await render(refreshed);
      await onTripUpdated(refreshed, { invalidatedDrafts: true });
    } catch (error) {
      setFeedback(`Retry failed: ${error.message}`, "err");
    } finally {
      btnRetryAnalysis.disabled = false;
    }
  }

  function updateSummaryAndReadiness(trip, sentSpotIds) {
    const { waitingCount, confirmedCount, sentCount } = renderTripMetricsStrip(
      summaryEl,
      trip,
      sentSpotIds,
    );

    const hasReadyOrSent = confirmedCount > 0 || sentCount > 0;
    if (btnProceedReports) btnProceedReports.hidden = !hasReadyOrSent;

    if (confirmedCount === 0 && sentCount === 0) {
      readinessEl.textContent =
        "Select a spot below to confirm location pin, review AI severity, and tap Correct.";
    } else if (waitingCount > 0) {
      readinessEl.textContent = `${confirmedCount} spot(s) confirmed · ${waitingCount} still waiting confirmation.`;
    } else if (confirmedCount > 0) {
      readinessEl.textContent = `${confirmedCount} confirmed spot(s) ready for Official Reports.`;
    } else {
      readinessEl.textContent = "All confirmed spots have been marked as sent.";
    }
  }

  async function renderSpotsList(trip) {
    cleanupMaps();
    const sentSpotIds = getSentSpotIds(trip.id);
    updateSummaryAndReadiness(trip, sentSpotIds);
    spotsListEl.replaceChildren();

    if (trip.spots.length === 0) {
      const emptyCard = document.createElement("div");
      emptyCard.className = "card empty-state";
      const heading = document.createElement("p");
      heading.className = "empty-title";
      heading.textContent =
        trip.status === "failed"
          ? "Automatic analysis failed"
          : "No potholes detected automatically";
      const desc = document.createElement("p");
      desc.className = "card-desc";
      desc.textContent =
        "Small or distant potholes can be missed by the model. Tap below to mark potholes manually on your photo.";

      const btns = document.createElement("div");
      btns.className = "action-row";

      const markBtn = document.createElement("button");
      markBtn.type = "button";
      markBtn.className = "btn btn-accent";
      markBtn.textContent = "Mark Pothole Manually";
      markBtn.addEventListener("click", () => {
        manualDismissedForTripId = null;
        manualMarker.open(trip.photos, manualOpenOptions(trip));
      });
      btns.appendChild(markBtn);

      if (trip.status === "failed") {
        const retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "btn btn-secondary";
        retryBtn.textContent = "Retry Analysis";
        retryBtn.addEventListener("click", retryFailedAnalysis);
        btns.appendChild(retryBtn);
      }

      emptyCard.append(heading, desc, btns);
      spotsListEl.appendChild(emptyCard);

      if (
        !manualMarker.isOpen() &&
        trip.photos.length > 0 &&
        manualDismissedForTripId !== trip.id
      ) {
        await manualMarker.open(trip.photos, manualOpenOptions(trip));
      }
      return;
    }

    // Keep selected spot valid; auto-focus first unconfirmed spot (or Spot #1) on the Review page.
    if (selectedSpotId && !trip.spots.some((s) => s.id === selectedSpotId)) {
      selectedSpotId = null;
    }
    if (selectedSpotId === null && trip.spots.length > 0) {
      const firstWaiting = trip.spots.find(
        (s) => !sentSpotIds.has(s.id) && s.status !== "rejected" && !isSpotFullyConfirmed(s),
      );
      selectedSpotId = (firstWaiting ?? trip.spots[0]).id;
    }
    if (selectedSpotId) {
      const selPos = trip.spots.findIndex((s) => s.id === selectedSpotId);
      if (selPos !== -1) {
        const expectedPage = Math.floor(selPos / getTablePageSize()) + 1;
        if (spotsPage < 1 || spotsPage > Math.ceil(trip.spots.length / getTablePageSize())) {
          spotsPage = expectedPage;
        }
      }
    }

    // 1. Render text-only Photo -> Spot tree (5/page mobile, 10/page desktop)
    spotsListEl.appendChild(
      renderSpotTree({
        trip,
        sentSpotIds,
        mode: "select",
        selectedSpotId,
        page: spotsPage,
        onPageChange: (nextPage) => {
          spotsPage = nextPage;
          renderSpotsList(currentTrip);
        },
        onSelectSpot: (spotId) => {
          selectedSpotId = selectedSpotId === spotId ? null : spotId;
          renderSpotsList(currentTrip);
        },
        onMarkPhoto: (photoId) => {
          if (isPhotoLockedInTrip(trip, photoId)) {
            setFeedback(
              "This photo is locked in a sent report. Capture a new photo to mark more potholes.",
              "warn",
            );
            return;
          }
          const unlocked = getUnlockedPhotos(trip);
          if (unlocked.length === 0) return;
          manualDismissedForTripId = null;
          manualMarker.open(unlocked, { ...manualOpenOptions(trip), photoId });
        },
      }),
    );

    // 2. Render full interactive SpotCard detail ONLY for the selected spot
    if (selectedSpotId) {
      const selIdx = trip.spots.findIndex((s) => s.id === selectedSpotId);
      if (selIdx !== -1) {
        const selectedSpot = trip.spots[selIdx];
        await ensurePhotoUrl(selectedSpot.photo_id);
        const firstIndexByPhoto = getFirstIndexByPhoto(trip.spots);

        const stage = document.createElement("div");
        stage.className = "detail-stage";

        const bar = document.createElement("div");
        bar.className = "detail-stage-bar";
        const barTitle = document.createElement("span");
        barTitle.className = "detail-stage-title";
        barTitle.textContent = `Spot #${selIdx + 1} of ${trip.spots.length}`;

        const barBtns = document.createElement("div");
        barBtns.className = "detail-stage-actions";

        if (trip.spots.length > 1) {
          const prevBtn = document.createElement("button");
          prevBtn.type = "button";
          prevBtn.className = "btn btn-sm btn-ghost";
          prevBtn.textContent = "Previous";
          prevBtn.disabled = selIdx === 0;
          prevBtn.addEventListener("click", () => {
            const nextIdx = selIdx - 1;
            selectedSpotId = trip.spots[nextIdx].id;
            spotsPage = Math.floor(nextIdx / getTablePageSize()) + 1;
            renderSpotsList(currentTrip);
          });

          const nextBtn = document.createElement("button");
          nextBtn.type = "button";
          nextBtn.className = "btn btn-sm btn-ghost";
          nextBtn.textContent = "Next";
          nextBtn.disabled = selIdx === trip.spots.length - 1;
          nextBtn.addEventListener("click", () => {
            const nextIdx = selIdx + 1;
            selectedSpotId = trip.spots[nextIdx].id;
            spotsPage = Math.floor(nextIdx / getTablePageSize()) + 1;
            renderSpotsList(currentTrip);
          });
          barBtns.append(prevBtn, nextBtn);
        }

        const closeDetailBtn = document.createElement("button");
        closeDetailBtn.type = "button";
        closeDetailBtn.className = "btn btn-sm btn-secondary";
        closeDetailBtn.textContent = "Close Detail";
        closeDetailBtn.addEventListener("click", () => {
          selectedSpotId = null;
          renderSpotsList(currentTrip);
        });
        barBtns.appendChild(closeDetailBtn);

        bar.append(barTitle, barBtns);
        const card = buildCardForSpot(selectedSpot, selIdx, sentSpotIds, firstIndexByPhoto);
        stage.append(bar, card);
        spotsListEl.appendChild(stage);
      }
    }
  }

  async function render(trip) {
    cleanupMaps();
    const tripChanged = !trip || trip.id !== cachedTripId;
    if (tripChanged) {
      cleanupPhotos();
      cachedTripId = trip?.id ?? null;
      selectedSpotId = initialSpotId;
      spotsPage = 1;
      if (trip && selectedSpotId) {
        const idx = (trip.spots ?? []).findIndex((s) => s.id === selectedSpotId);
        if (idx !== -1) spotsPage = Math.floor(idx / getTablePageSize()) + 1;
      }
    }
    currentTrip = trip;

    if (!trip) {
      emptyEl.hidden = false;
      contentEl.hidden = true;
      summaryEl.hidden = true;
      setScopeChip(ownerEl, "No active trip on this device");
      btnOpenManual.hidden = true;
      if (btnProceedReports) btnProceedReports.hidden = true;
      btnRetryAnalysis.hidden = true;
      btnRefresh.hidden = true;
      if (btnNewTrip) btnNewTrip.hidden = true;
      manualMarker.close();
      return;
    }

    emptyEl.hidden = true;
    contentEl.hidden = false;
    summaryEl.hidden = false;
    const unlockedPhotos = getUnlockedPhotos(trip);
    const hasSpots = (trip.spots?.length ?? 0) > 0;
    setScopeChip(ownerEl, `Device trip #${trip.id.slice(0, 8)}`);
    // When 0 spots exist, the empty card displays its own Mark / Retry CTA so we hide header duplicates.
    btnOpenManual.hidden = !hasSpots || unlockedPhotos.length === 0;
    btnRetryAnalysis.hidden = !hasSpots || trip.status !== "failed";
    btnRefresh.hidden = false;
    if (btnNewTrip) btnNewTrip.hidden = false;

    if (unlockedPhotos.length === 0 && manualMarker.isOpen()) {
      manualMarker.close();
    }

    await renderSpotsList(trip);

    if (
      openManualOnLoad &&
      !didApplyInitialManual &&
      unlockedPhotos.length > 0 &&
      !manualMarker.isOpen()
    ) {
      didApplyInitialManual = true;
      const targetPhotoId = unlockedPhotos.some((p) => p.id === initialPhotoId)
        ? initialPhotoId
        : unlockedPhotos[0].id;
      await manualMarker.open(unlockedPhotos, {
        ...manualOpenOptions(trip),
        photoId: targetPhotoId,
      });
    }
  }

  const openManualStudio = () => {
    if (!currentTrip) return;
    const unlockedPhotos = getUnlockedPhotos(currentTrip);
    if (unlockedPhotos.length === 0) {
      setFeedback(
        "All photos in this trip are locked in sent reports. Start a new trip with a new photo to mark more potholes.",
        "warn",
      );
      return;
    }
    manualDismissedForTripId = null;
    manualMarker.open(unlockedPhotos, manualOpenOptions(currentTrip));
  };

  btnOpenManual.addEventListener("click", openManualStudio);
  if (btnProceedReports && btnProceedReports.tagName === "BUTTON") {
    btnProceedReports.addEventListener("click", () => onOpenReportsTab?.());
  }
  btnRetryAnalysis.addEventListener("click", retryFailedAnalysis);

  const unsubSpotResize = onTablePageSizeChange(() => {
    if (currentTrip) renderSpotsList(currentTrip);
  });

  return {
    render,
    setFeedback,
    invalidateMaps() {
      setTimeout(() => {
        for (const map of spotMaps.values()) map.invalidateSize();
      }, 100);
    },
    destroy() {
      unsubSpotResize();
      cleanupMaps();
      cleanupPhotos();
      manualMarker.destroy();
    },
  };
}
