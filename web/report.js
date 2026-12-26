// Report view controller: build one Indonesian report per road authority, share via Web Share
// (with Download Photo + Copy Text fallback), open official portal links, and mark as sent.

import { createReports, patchReport, photoUrl } from "./api.js";
import { setStatusStrip } from "./lib/dom.js";
import { loadCachedReports, saveCachedReports } from "./lib/storage.js";

const CERTAINTY_LABELS = {
  matched: "Matched official data",
  inferred: "Inferred (city road)",
  uncertain: "To be checked by the authority",
};

// Official public portal URLs explicitly listed in authority/channels.json & ARCHITECTURE.md.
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
      setFeedback("Could not access clipboard automatically. Select and copy the text box.", "warn");
    }
  }

  async function downloadReportPhotos(report) {
    try {
      const items = await fetchReportPhotoBlobs(report);
      if (items.length === 0) {
        setFeedback("No photos linked to this report.", "warn");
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
      setFeedback(`Downloaded ${items.length} photo(s) for attachment.`, "ok");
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
        setFeedback("Opened system share sheet with report text and photo(s).", "ok");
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
        "Web Share is not supported on this browser. Report text was copied and photo downloaded.",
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
      head.className = "card-row";

      const titleWrap = document.createElement("div");
      const title = document.createElement("h3");
      title.className = "card-title";
      title.textContent = report.authority.name ?? "Road Authority";
      const sub = document.createElement("p");
      sub.className = "card-desc";
      const certLabel = CERTAINTY_LABELS[report.authority.certainty] ?? report.authority.certainty;
      sub.textContent = `${report.spot_ids.length} spot(s) • Channel: ${report.channel_id} • ${certLabel}`;
      titleWrap.append(title, sub);

      const statusBadge = document.createElement("span");
      statusBadge.className = `pill ${report.status === "sent" ? "pill-ok" : "pill-warn"}`;
      statusBadge.textContent =
        report.status === "sent"
          ? report.ticket
            ? `Sent (#${report.ticket})`
            : "Sent"
          : "Draft";
      head.append(titleWrap, statusBadge);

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

      card.append(head, textBlock, actions);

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
        card.appendChild(guideWrap);
      }

      const sentForm = document.createElement("form");
      sentForm.className = "sent-form";

      const ticketInput = document.createElement("input");
      ticketInput.type = "text";
      ticketInput.className = "input";
      ticketInput.maxLength = 100;
      ticketInput.placeholder = "Optional ticket number (e.g. LAPOR-12345)";
      ticketInput.value = report.ticket ?? "";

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
          onReportsChanged?.();
        } catch (error) {
          setFeedback(`Could not save status: ${error.message}`, "err");
          markBtn.disabled = false;
        }
      });

      sentForm.append(ticketInput, markBtn);
      card.appendChild(sentForm);
      listEl.appendChild(card);
    }
  }

  async function syncReports(trip, { forceBuild = false } = {}) {
    currentTrip = trip;
    setFeedback("");

    if (!trip) {
      reports = [];
      emptyReasonEl.textContent = "Capture a photo and confirm at least one spot first.";
      renderCards();
      return;
    }

    const cached = loadCachedReports(trip.id);
    const sentReports = cached.filter((r) => r.status === "sent");
    const confirmedSpots = trip.spots.filter((s) => s.status === "confirmed");
    const unreadySpots = confirmedSpots.filter((s) => !(s.authority && s.authority.id));

    if (unreadySpots.length > 0) {
      reports = sentReports;
      emptyReasonEl.textContent = `${unreadySpots.length} confirmed spot(s) still need a map pin or road answer in Review.`;
      renderCards();
      return;
    }

    if (confirmedSpots.length === 0) {
      reports = sentReports;
      emptyReasonEl.textContent = "Confirm at least one spot in Review to build reports.";
      renderCards();
      return;
    }

    if (!forceBuild && cached.length > 0 && sentReports.length === cached.length) {
      reports = cached;
      renderCards();
      return;
    }

    btnRebuild.disabled = true;
    try {
      const freshDrafts = await createReports(trip.id);
      const merged = [...sentReports, ...freshDrafts];
      reports = merged;
      saveCachedReports(trip.id, merged);
      renderCards();
      onReportsChanged?.();
    } catch (error) {
      if (sentReports.length > 0) {
        reports = sentReports;
        setFeedback("All confirmed spots in this trip are already marked as sent.", "ok");
        renderCards();
      } else {
        reports = [];
        emptyReasonEl.textContent = error.message;
        renderCards();
      }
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
