// Route controller for "/reports/detail/" — dedicated Official Report Detail page
// supporting both current-trip reports (?id=<reportId>) and past-trip sent reports
// (?id=<reportId>&trip=<tripId>).

import {
  createReports,
  currentTrip,
  deleteReport,
  deleteSpot,
  getTrip,
  patchReport,
  photoUrl,
} from "../api.js";
import { createChannelMenu } from "../components/channel-menu.js";
import { confirmDialog } from "../components/confirm-modal.js";
import { CERTAINTY_LABELS, DELETE_REPORT_QUESTION, setScopeChip, setStatusStrip } from "../lib/dom.js";
import { renderAnnotatedReportPhoto } from "../lib/media.js";
import { renderReportCardsSkeleton } from "../lib/skeletons.js";
import {
  clearSavedTripSession,
  countActionNeeded,
  forgetTrip,
  loadCachedReports,
  rememberedTrips,
  saveCachedReports,
} from "../lib/storage.js";

export function mount(shell) {
  const headingEl = document.getElementById("report-detail-heading");
  const subtitleEl = document.getElementById("report-detail-subtitle");
  const scopeEl = document.getElementById("report-detail-scope");
  const editSpotsBtn = document.getElementById("btn-detail-edit-spots");
  const newTripBtn = document.getElementById("btn-detail-new-trip");
  const feedbackEl = document.getElementById("report-detail-feedback");
  const containerEl = document.getElementById("report-detail-container");

  const params = new URLSearchParams(window.location.search);
  const reportId = params.get("id");
  const queryTripId = params.get("trip");

  let destroyed = false;
  let activeTrip = null;
  let isPastTrip = false;
  let pastTripRecord = null;
  let allTripReports = [];
  let report = null;
  let evidenceUrls = [];
  let renderSeq = 0;

  const setFeedback = (msg, tone = "neutral") => setStatusStrip(feedbackEl, msg, tone);

  function activeTripToken() {
    return isPastTrip ? pastTripRecord?.token : undefined;
  }

  function revokeEvidenceUrls() {
    for (const url of evidenceUrls) URL.revokeObjectURL(url);
    evidenceUrls = [];
  }

  function showNotFound(message) {
    containerEl.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "card empty-state";
    const title = document.createElement("p");
    title.className = "empty-title";
    title.textContent = "Report not found";
    const desc = document.createElement("p");
    desc.className = "card-desc";
    desc.textContent = message;
    const back = document.createElement("a");
    back.href = "/reports/";
    back.className = "btn btn-primary btn-sm";
    back.textContent = "Back to My Reports";
    empty.append(title, desc, back);
    containerEl.appendChild(empty);
  }

  function spotsGroupedByPhoto(targetReport) {
    const reportSpotSet = new Set(targetReport.spot_ids ?? []);
    const groups = new Map();
    for (const spot of activeTrip?.spots ?? []) {
      if (!reportSpotSet.has(spot.id) || !spot.photo_id) continue;
      if (!groups.has(spot.photo_id)) groups.set(spot.photo_id, []);
      groups.get(spot.photo_id).push(spot);
    }
    return [...groups.entries()];
  }

  async function fetchReportPhotoBlobs(targetReport) {
    const files = [];
    const grouped = spotsGroupedByPhoto(targetReport);
    const token = activeTripToken();
    for (const [idx, [pid, spotsOnPhoto]] of grouped.entries()) {
      const url = await photoUrl(pid, token);
      try {
        // Export the marked version showing only confirmed potholes belonging to this authority report.
        const annotatedBlob = await renderAnnotatedReportPhoto(url, spotsOnPhoto);
        const filename = `jagamarga-marked-photo-${idx + 1}.jpg`;
        files.push({
          file: new File([annotatedBlob], filename, { type: "image/jpeg" }),
          blob: annotatedBlob,
          filename,
          spotsCount: spotsOnPhoto.length,
        });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    return files;
  }

  async function copyReportText(text) {
    try {
      await navigator.clipboard.writeText(text);
      setFeedback("Report text copied to clipboard.", "ok");
    } catch {
      setFeedback("Clipboard access was blocked. Select and copy the report text manually.", "warn");
    }
  }

  async function downloadReportPhotos(targetReport) {
    try {
      const items = await fetchReportPhotoBlobs(targetReport);
      if (items.length === 0) {
        setFeedback("No photos are available on the server for this report.", "warn");
        return;
      }
      for (const item of items) {
        const url = URL.createObjectURL(item.blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = item.filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setFeedback(`Downloaded ${items.length} photo${items.length === 1 ? "" : "s"} for attachment.`, "ok");
    } catch (error) {
      setFeedback(`Could not download photo: ${error.message}`, "err");
    }
  }

  async function shareReport(targetReport) {
    try {
      const hasPhotos = spotsGroupedByPhoto(targetReport).length > 0;
      const items = hasPhotos ? await fetchReportPhotoBlobs(targetReport) : [];
      const files = items.map((x) => x.file);

      if (navigator.canShare && files.length > 0 && navigator.canShare({ files })) {
        await navigator.share({
          title: `JagaMarga — ${targetReport.authority.name}`,
          text: targetReport.text,
          files,
        });
        setFeedback("Opened share sheet with report text and photo attachment.", "ok");
        return;
      }

      if (navigator.share) {
        await navigator.share({
          title: `JagaMarga — ${targetReport.authority.name}`,
          text: targetReport.text,
        });
        setFeedback(
          hasPhotos
            ? "Shared report text. Use Save Photo to attach the image manually."
            : "Shared report text.",
          hasPhotos ? "warn" : "ok",
        );
        return;
      }

      await copyReportText(targetReport.text);
      if (hasPhotos) await downloadReportPhotos(targetReport);
      setFeedback(
        hasPhotos
          ? "Web Share unavailable. Report text was copied and photo downloaded."
          : "Web Share unavailable. Report text was copied to clipboard.",
        "warn",
      );
    } catch (error) {
      if (error.name === "AbortError") return;
      setFeedback(`Share failed: ${error.message}`, "err");
    }
  }

  async function hydrateEvidencePhotos(targetReport, galleryEl, seq) {
    try {
      const items = await fetchReportPhotoBlobs(targetReport);
      if (destroyed || seq !== renderSeq) return;
      galleryEl.replaceChildren();
      if (items.length === 0) {
        galleryEl.closest(".report-evidence-section")?.remove();
        return;
      }
      for (const [idx, item] of items.entries()) {
        const previewUrl = URL.createObjectURL(item.blob);
        evidenceUrls.push(previewUrl);

        const fig = document.createElement("figure");
        fig.className = "report-evidence-card";

        const img = document.createElement("img");
        img.className = "report-evidence-img";
        img.src = previewUrl;
        img.loading = "lazy";
        img.alt = `Marked pothole evidence photo ${idx + 1} for ${targetReport.authority?.name ?? "road authority"}`;

        const cap = document.createElement("figcaption");
        cap.className = "report-evidence-caption";
        cap.textContent = `Marked Photo #${idx + 1} · ${item.spotsCount} confirmed spot${item.spotsCount === 1 ? "" : "s"}`;

        fig.append(img, cap);
        galleryEl.appendChild(fig);
      }
    } catch {
      if (destroyed || seq !== renderSeq) return;
      galleryEl.replaceChildren();
      const note = document.createElement("p");
      note.className = "helper-text";
      note.style.margin = "0";
      note.textContent = "Could not load photo preview from server.";
      galleryEl.appendChild(note);
    }
  }

  function renderDetail() {
    if (!report) return;
    const seq = ++renderSeq;
    revokeEvidenceUrls();
    containerEl.replaceChildren();

    const authName = report.authority?.name ?? "Road Authority";
    const spotCount = report.spot_ids?.length ?? 0;
    const certLabel = CERTAINTY_LABELS[report.authority?.certainty] ?? report.authority?.certainty ?? "";

    headingEl.textContent = authName;
    subtitleEl.textContent = `${spotCount} confirmed spot${spotCount === 1 ? "" : "s"}${certLabel ? ` · ${certLabel}` : ""}`;
    setScopeChip(
      scopeEl,
      isPastTrip
        ? `Past trip #${pastTripRecord.trip_id.slice(0, 8)}`
        : report.status === "sent"
          ? "Sent Report (Locked)"
          : "Draft Report (Editable)",
    );
    if (editSpotsBtn) editSpotsBtn.hidden = isPastTrip || report.status === "sent";

    const card = document.createElement("article");
    card.className = `report-card${report.status === "sent" ? " is-sent" : ""}`;

    const head = document.createElement("div");
    head.className = "report-card-head";

    const titleWrap = document.createElement("div");
    titleWrap.style.minWidth = "0";
    const title = document.createElement("h2");
    title.className = "card-title";
    title.textContent = authName;
    const sub = document.createElement("p");
    sub.className = "card-desc";
    sub.textContent = `${spotCount} spot${spotCount === 1 ? "" : "s"}${certLabel ? ` (${certLabel})` : ""}`;
    titleWrap.append(title, sub);

    const statusBadge = document.createElement("span");
    statusBadge.className = `pill ${report.status === "sent" ? "pill-ok" : "pill-warn"}`;
    statusBadge.textContent =
      report.status === "sent"
        ? report.ticket
          ? `Sent (#${report.ticket})`
          : "Sent (locked)"
        : "Draft (editable)";
    head.append(titleWrap, statusBadge);

    const cardBody = document.createElement("div");
    cardBody.className = "report-card-body";

    const textBlock = document.createElement("pre");
    textBlock.className = "report-text";
    textBlock.textContent = report.text;
    cardBody.appendChild(textBlock);

    const photoCount = spotsGroupedByPhoto(report).length;
    if (photoCount > 0) {
      const evidenceSection = document.createElement("section");
      evidenceSection.className = "report-evidence-section";

      const evidenceHead = document.createElement("div");
      evidenceHead.className = "card-inline";
      const evidenceTitle = document.createElement("h3");
      evidenceTitle.className = "channel-heading";
      evidenceTitle.textContent = `Marked Spot Photo${photoCount === 1 ? "" : "s"} (${photoCount})`;
      evidenceHead.appendChild(evidenceTitle);

      const evidenceGrid = document.createElement("div");
      evidenceGrid.className = "report-evidence-grid";
      const loadingNote = document.createElement("p");
      loadingNote.className = "helper-text";
      loadingNote.style.margin = "0";
      loadingNote.textContent = "Loading marked spot photo…";
      evidenceGrid.appendChild(loadingNote);

      const markedNote = document.createElement("p");
      markedNote.className = "pin-shared-note";
      markedNote.textContent =
        "Saved and shared photos automatically include labeled bounding boxes for every confirmed pothole in this authority report.";

      evidenceSection.append(evidenceHead, evidenceGrid, markedNote);
      cardBody.appendChild(evidenceSection);
      hydrateEvidencePhotos(report, evidenceGrid, seq);
    }

    const menu = createChannelMenu({
      report,
      photoCount,
      onSavePhotos: () => downloadReportPhotos(report),
      onShare: () => shareReport(report),
    });
    cardBody.appendChild(menu);

    if (!isPastTrip) {
      const sentForm = document.createElement("form");
      sentForm.className = "sent-form";

      const ticketField = document.createElement("div");
      ticketField.className = "field";

      const ticketId = `ticket-${report.id}`;
      const ticketLabel = document.createElement("label");
      ticketLabel.className = "field-label";
      ticketLabel.htmlFor = ticketId;
      ticketLabel.textContent = "Ticket or reference number (optional)";

      const ticketInput = document.createElement("input");
      ticketInput.id = ticketId;
      ticketInput.name = "ticket";
      ticketInput.type = "text";
      ticketInput.autocomplete = "off";
      ticketInput.spellcheck = false;
      ticketInput.className = "input";
      ticketInput.maxLength = 100;
      ticketInput.placeholder = "LAPOR-12345…";
      ticketInput.value = report.ticket ?? "";
      ticketField.append(ticketLabel, ticketInput);

      const markBtn = document.createElement("button");
      markBtn.type = "submit";
      markBtn.className = report.status === "sent" ? "btn btn-secondary" : "btn btn-ok";
      markBtn.textContent = report.status === "sent" ? "Update Ticket" : "Mark as Sent";

      sentForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        markBtn.disabled = true;
        try {
          const ticket = ticketInput.value.trim() || undefined;
          const updated = await patchReport(report.id, { status: "sent", ticket });
          report = updated;
          const idx = allTripReports.findIndex((r) => r.id === report.id);
          if (idx !== -1) allTripReports[idx] = updated;
          if (activeTrip) {
            saveCachedReports(activeTrip.id, allTripReports);
            shell.updateTripBadges(countActionNeeded(activeTrip, allTripReports));
          }
          setFeedback(`Marked report for ${authName} as sent.`, "ok");
          shell.refreshApiHealth();
          renderDetail();
        } catch (error) {
          setFeedback(`Could not save status: ${error.message}`, "err");
          markBtn.disabled = false;
        }
      });

      sentForm.append(ticketField, markBtn);
      cardBody.appendChild(sentForm);
    } else if (report.ticket) {
      const ticketNote = document.createElement("p");
      ticketNote.className = "locked-note";
      ticketNote.textContent = `Recorded ticket / reference number: #${report.ticket}`;
      cardBody.appendChild(ticketNote);
    }

    const isDraft = report.status !== "sent";
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger btn-delete-report";
    const delLabel = isDraft ? "Delete Draft Report" : "Delete Report";
    delBtn.innerHTML =
      '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm1 6h2v9h-2V9Zm4 0h2v9h-2V9ZM6 7h12l-1 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 7Z" fill="currentColor"/>' +
      `</svg><span>${delLabel}</span>`;

    delBtn.addEventListener("click", async () => {
      const ok = await confirmDialog({
        title: isDraft
          ? "Delete Draft Report?"
          : isPastTrip
            ? "Delete Past Report?"
            : "Delete Report?",
        message: isDraft
          ? "Delete this draft report along with its spot(s) and photo(s)? They will also leave the public map. This cannot be undone."
          : DELETE_REPORT_QUESTION,
        confirmLabel: delLabel,
        cancelLabel: "Cancel",
        tone: "danger",
      });
      if (!ok) return;
      delBtn.disabled = true;
      try {
        if (isDraft) {
          // Backend deletes draft reports automatically when their spots are deleted via DELETE /api/spots/{id}.
          let tripDeleted = false;
          const spotIds = [...(report.spot_ids ?? [])];
          for (const spotId of spotIds) {
            try {
              const res = await deleteSpot(spotId);
              if (res?.trip_deleted) {
                tripDeleted = true;
                break;
              }
            } catch (error) {
              if (error.status !== 404) throw error;
            }
          }
          if (tripDeleted) {
            forgetTrip(activeTrip.id);
            clearSavedTripSession();
            shell.updateTripBadges(0);
          } else {
            const remaining = loadCachedReports(activeTrip.id).filter((r) => r.id !== report.id);
            saveCachedReports(activeTrip.id, remaining);
            const deletedSpotSet = new Set(spotIds);
            const freshTrip = await getTrip(activeTrip.id).catch(() => ({
              ...activeTrip,
              spots: (activeTrip.spots ?? []).filter((s) => !deletedSpotSet.has(s.id)),
            }));
            shell.updateTripBadges(countActionNeeded(freshTrip, remaining));
          }
        } else if (isPastTrip) {
          try {
            await deleteReport(report.id, pastTripRecord.token);
          } catch (error) {
            if (error.status !== 404) throw error;
          }
          const kept = loadCachedReports(pastTripRecord.trip_id).filter((r) => r.id !== report.id);
          if (kept.some((r) => r.status === "sent")) saveCachedReports(pastTripRecord.trip_id, kept);
          else forgetTrip(pastTripRecord.trip_id);
        } else {
          const { trip_deleted: tripDeleted } = await deleteReport(report.id);
          if (tripDeleted) {
            forgetTrip(activeTrip.id);
            clearSavedTripSession();
            shell.updateTripBadges(0);
          } else {
            const remaining = loadCachedReports(activeTrip.id).filter((r) => r.id !== report.id);
            saveCachedReports(activeTrip.id, remaining);
            const deletedSpotSet = new Set(report.spot_ids ?? []);
            const freshTrip = await getTrip(activeTrip.id).catch(() => ({
              ...activeTrip,
              spots: (activeTrip.spots ?? []).filter((s) => !deletedSpotSet.has(s.id)),
            }));
            shell.updateTripBadges(countActionNeeded(freshTrip, remaining));
          }
        }
        shell.refreshApiHealth();
        shell.navigate("/reports/");
      } catch (error) {
        setFeedback(`Could not delete the report: ${error.message}`, "err");
        delBtn.disabled = false;
      }
    });
    cardBody.appendChild(delBtn);

    card.append(head, cardBody);
    containerEl.appendChild(card);
  }

  async function load() {
    if (!reportId) {
      showNotFound("No report ID was specified in the URL.");
      return;
    }

    renderReportCardsSkeleton(containerEl, 1);

    const saved = currentTrip();

    // Case 1: Past trip report (?trip=<earlierTripId>)
    if (queryTripId && queryTripId !== saved?.trip_id) {
      const remembered = rememberedTrips().find((t) => t.trip_id === queryTripId);
      const cached = loadCachedReports(queryTripId);
      const found = cached.find((r) => r.id === reportId);
      if (!remembered || !found) {
        showNotFound("This past report is no longer saved on this device.");
        return;
      }
      isPastTrip = true;
      pastTripRecord = remembered;
      allTripReports = cached;
      report = found;
      // Fetch the past trip from server using its saved trip token so marked spot photos remain viewable & downloadable.
      activeTrip = await getTrip(remembered.trip_id, remembered.token).catch(() => null);
      if (destroyed) return;
      renderDetail();
      return;
    }

    // Case 2: Current active trip report
    if (!saved?.trip_id) {
      showNotFound("There is no active trip on this device.");
      return;
    }

    try {
      activeTrip = await getTrip(saved.trip_id);
      if (destroyed) return;
      const cached = loadCachedReports(activeTrip.id);
      allTripReports = cached;
      report = cached.find((r) => r.id === reportId) ?? null;

      // If not cached yet (e.g. direct deep link), try rebuilding drafts once.
      if (!report) {
        const sent = cached.filter((r) => r.status === "sent");
        try {
          const fresh = await createReports(activeTrip.id);
          allTripReports = [...sent, ...fresh];
          saveCachedReports(activeTrip.id, allTripReports);
          report = allTripReports.find((r) => r.id === reportId) ?? null;
        } catch {
          report = null;
        }
      }

      if (destroyed) return;
      if (!report) {
        showNotFound("This report could not be found. It may have been rebuilt or deleted.");
        return;
      }
      renderDetail();
    } catch (error) {
      if (!destroyed) showNotFound(`Could not load report: ${error.message}`);
    }
  }

  newTripBtn?.addEventListener("click", () => {
    clearSavedTripSession();
    shell.navigate("/capture/");
  });

  load();

  return {
    destroy() {
      destroyed = true;
      revokeEvidenceUrls();
    },
  };
}
