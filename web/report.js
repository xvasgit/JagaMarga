// Report panel inside the unified My Reports workspace: builds one Indonesian report per
// road authority, shares text + photo via Web Share API (with Copy/Download fallback),
// opens verified official portal links, and marks reports as sent (locking their spots).

import { createReports, patchReport, photoUrl } from "./api.js";
import { setStatusStrip } from "./lib/dom.js";
import { loadCachedReports, saveCachedReports } from "./lib/storage.js";

const CERTAINTY_LABELS = {
  matched: "Matched official data",
  inferred: "Inferred (city road)",
  uncertain: "To be checked by the authority",
};

const OFFICIAL_CHANNEL_PORTALS = {
  sp4n_lapor: { label: "Open SP4N-LAPOR", url: "https://www.lapor.go.id" },
  teman_jabar: { label: "Open Teman Jabar", url: "https://temanjabar.jabarprov.go.id" },
};

export function initReport({ onReportsChanged, onStartNewTrip }) {
  const feedbackEl = document.getElementById("report-feedback");
  const emptyEl = document.getElementById("report-empty");
  const emptyReasonEl = document.getElementById("report-empty-reason");
  const listEl = document.getElementById("reports-list");
  const btnRebuild = document.getElementById("btn-rebuild-reports");
  const btnNewTrip = document.getElementById("btn-new-trip");

  let currentTrip = null;
  let reports = [];

  const setFeedback = (msg, tone = "neutral") => setStatusStrip(feedbackEl, msg, tone);

  async function fetchReportPhotoBlobs(report) {
    if (!currentTrip) return [];
    const spotMap = new Map(currentTrip.spots.map((s) => [s.id, s]));
    const uniquePhotoIds = [
      ...new Set(report.spot_ids.map((id) => spotMap.get(id)?.photo_id).filter(Boolean)),
    ];
    const files = [];
    for (const [idx, pid] of uniquePhotoIds.entries()) {
      const url = await photoUrl(pid);
      try {
        const blob = await (await fetch(url)).blob();
        const filename = `jagamarga-spot-${idx + 1}.jpg`;
        files.push({
          file: new File([blob], filename, { type: "image/jpeg" }),
          blob,
          filename,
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
      setFeedback("Clipboard access was blocked. Select and copy the report text box manually.", "warn");
    }
  }

  async function downloadReportPhotos(report) {
    try {
      const items = await fetchReportPhotoBlobs(report);
      if (items.length === 0) {
        setFeedback("No photos are linked to this report.", "warn");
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

  async function shareReport(report) {
    try {
      const items = await fetchReportPhotoBlobs(report);
      const files = items.map((x) => x.file);

      if (navigator.canShare && files.length > 0 && navigator.canShare({ files })) {
        await navigator.share({
          title: `JagaMarga — ${report.authority.name}`,
          text: report.text,
          files,
        });
        setFeedback("Opened share sheet with report text and photo attachment.", "ok");
        return;
      }

      if (navigator.share) {
        await navigator.share({
          title: `JagaMarga — ${report.authority.name}`,
          text: report.text,
        });
        setFeedback("Shared report text. Use Download Photo to attach the image manually.", "warn");
        return;
      }

      await copyReportText(report.text);
      await downloadReportPhotos(report);
      setFeedback(
        "Web Share is unavailable on this browser. Report text was copied and photo downloaded.",
        "warn",
      );
    } catch (error) {
      if (error.name === "AbortError") return;
      setFeedback(`Share failed: ${error.message}`, "err");
    }
  }

  function renderCards() {
    listEl.replaceChildren();
    if (reports.length === 0) {
      emptyEl.hidden = false;
      return;
    }
    emptyEl.hidden = true;

    for (const report of reports) {
      const card = document.createElement("article");
      card.className = `report-card${report.status === "sent" ? " is-sent" : ""}`;

      const head = document.createElement("div");
      head.className = "report-card-head";

      const titleWrap = document.createElement("div");
      titleWrap.style.minWidth = "0";
      const title = document.createElement("h3");
      title.className = "card-title";
      title.textContent = report.authority.name ?? "Road Authority";

      const sub = document.createElement("p");
      sub.className = "card-desc";
      const certLabel = CERTAINTY_LABELS[report.authority.certainty] ?? report.authority.certainty;
      const spotCount = report.spot_ids.length;
      sub.textContent = `${spotCount} spot${spotCount === 1 ? "" : "s"}, channel ${report.channel_id} (${certLabel})`;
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

      const actions = document.createElement("div");
      actions.className = "action-row";

      const btnShare = document.createElement("button");
      btnShare.type = "button";
      btnShare.className = "btn btn-accent";
      btnShare.textContent = "Share (Text + Photo)";
      btnShare.addEventListener("click", () => shareReport(report));

      const btnCopy = document.createElement("button");
      btnCopy.type = "button";
      btnCopy.className = "btn btn-secondary";
      btnCopy.textContent = "Copy Text";
      btnCopy.addEventListener("click", () => copyReportText(report.text));

      const btnDownload = document.createElement("button");
      btnDownload.type = "button";
      btnDownload.className = "btn btn-ghost";
      btnDownload.textContent = "Download Photo";
      btnDownload.addEventListener("click", () => downloadReportPhotos(report));

      actions.append(btnShare, btnCopy, btnDownload);

      const portal = OFFICIAL_CHANNEL_PORTALS[report.channel_id];
      if (portal) {
        const portalLink = document.createElement("a");
        portalLink.className = "btn btn-ghost";
        portalLink.href = portal.url;
        portalLink.target = "_blank";
        portalLink.rel = "noopener noreferrer";
        portalLink.textContent = portal.label;
        actions.appendChild(portalLink);
      }

      cardBody.append(textBlock, actions);

      if (report.guide && report.guide.length > 0) {
        const guideWrap = document.createElement("div");
        const guideTitle = document.createElement("span");
        guideTitle.className = "field-label";
        guideTitle.textContent = "How to submit through this channel";
        const ol = document.createElement("ol");
        ol.className = "guide-list";
        for (const step of report.guide) {
          const li = document.createElement("li");
          li.textContent = step;
          ol.appendChild(li);
        }
        guideWrap.append(guideTitle, ol);
        cardBody.appendChild(guideWrap);
      }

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
          const idx = reports.findIndex((r) => r.id === report.id);
          if (idx !== -1) reports[idx] = updated;
          if (currentTrip) saveCachedReports(currentTrip.id, reports);
          setFeedback(`Marked report for ${report.authority.name} as sent.`, "ok");
          renderCards();
          await onReportsChanged?.({ markedSent: true, reports });
        } catch (error) {
          setFeedback(`Could not save status: ${error.message}`, "err");
          markBtn.disabled = false;
        }
      });

      sentForm.append(ticketField, markBtn);
      cardBody.appendChild(sentForm);
      card.append(head, cardBody);
      listEl.appendChild(card);
    }
  }

  async function syncReports(trip, { forceBuild = false } = {}) {
    currentTrip = trip;
    if (!forceBuild) setFeedback("");

    if (!trip) {
      reports = [];
      emptyReasonEl.textContent = "Capture a photo and confirm at least one spot in Review first.";
      renderCards();
      return reports;
    }

    const cached = loadCachedReports(trip.id);
    const sentReports = cached.filter((r) => r.status === "sent");
    const sentSpotIds = new Set(sentReports.flatMap((r) => r.spot_ids ?? []));
    const confirmedEditable = trip.spots.filter(
      (s) => s.status === "confirmed" && !sentSpotIds.has(s.id),
    );
    const unreadySpots = confirmedEditable.filter((s) => !(s.authority && s.authority.id));

    if (unreadySpots.length > 0) {
      reports = sentReports;
      emptyReasonEl.textContent = `${unreadySpots.length} confirmed spot${unreadySpots.length === 1 ? "" : "s"} still need a map pin or road answer in Review.`;
      renderCards();
      return reports;
    }

    if (confirmedEditable.length === 0) {
      reports = sentReports;
      if (sentReports.length > 0 && forceBuild) {
        setFeedback("All confirmed spots in this trip are already marked as sent.", "ok");
      } else if (sentReports.length === 0) {
        emptyReasonEl.textContent = "Confirm at least one spot in Review to generate ready-to-send reports.";
      }
      renderCards();
      return reports;
    }

    btnRebuild.disabled = true;
    try {
      const freshDrafts = await createReports(trip.id);
      const merged = [...sentReports, ...freshDrafts];
      reports = merged;
      saveCachedReports(trip.id, merged);
      renderCards();
      await onReportsChanged?.({ markedSent: false, reports });
      return reports;
    } catch (error) {
      if (sentReports.length > 0) {
        reports = sentReports;
        if (forceBuild) {
          setFeedback("All confirmed spots in this trip are already marked as sent.", "ok");
        }
        renderCards();
      } else {
        reports = [];
        emptyReasonEl.textContent = error.message;
        renderCards();
      }
      return reports;
    } finally {
      btnRebuild.disabled = false;
    }
  }

  btnRebuild.addEventListener("click", () => {
    if (currentTrip) syncReports(currentTrip, { forceBuild: true });
  });

  btnNewTrip.addEventListener("click", () => {
    onStartNewTrip?.();
  });

  return { syncReports };
}
