// Capture view controller: Native phone camera & gallery for both Photo Mode and Record Trip
// (video clips sampled at 2 fps up to 90 s / 180 frames), delegating GPS/WakeLock to
// device-telemetry.js and video decoding to video-sampler.js.

import { analyze, createTrip, uploadPhotos, waitForAnalysis } from "./api.js";
import { createDeviceTelemetry } from "./lib/device-telemetry.js";
import { setStatusStrip } from "./lib/dom.js";
import { createJpegEncoder, decodeImageBlob } from "./lib/media.js";
import {
  loadVideoElement,
  sampleAndUploadVideoFrames,
  VIDEO_MAX_FRAMES,
  VIDEO_MAX_SECONDS,
  VIDEO_STEP_SECONDS,
} from "./lib/video-sampler.js";

// Where the sample photo was taken: Jalan Akses Tol Cimanggis (Gunung Putri), a national road.
// The app asks a road question here, so people abroad can try that step too.
const SAMPLE_PHOTO_PATH = "/sample/sample.jpg";
const SAMPLE_DEMO_FIX = { lat: -6.4047, lon: 106.9327, accuracy_m: 9 };
const DEFAULT_VIDEO_META_TEXT =
  "Samples 2 JPEG frames/sec (max 90 s / 180 frames) directly from your video and uploads in batches of 10.";

export function initCapture({ onTripAnalyzed }) {
  const videoEl = document.getElementById("camera-video");
  const previewImgEl = document.getElementById("photo-preview");
  const placeholderEl = document.getElementById("camera-placeholder");
  const cameraStatusTextEl = document.getElementById("camera-status-text");

  const modeButtons = document.querySelectorAll("[data-capture-mode]");
  const photoControlsEl = document.getElementById("photo-controls");
  const videoControlsEl = document.getElementById("video-controls");

  const cameraNativeEl = document.getElementById("camera-native-input");
  const btnNativeCamera = document.getElementById("btn-native-camera");
  const fileUploadEl = document.getElementById("file-upload");

  const videoNativeEl = document.getElementById("video-native-input");
  const btnNativeVideo = document.getElementById("btn-native-video");
  const videoFileUploadEl = document.getElementById("video-file-upload");
  const btnVideoUpload = document.getElementById("btn-video-upload");
  const videoUploadMetaEl = document.getElementById("video-upload-meta");

  const previewBarEl = document.getElementById("preview-bar");
  const previewMetaEl = document.getElementById("preview-meta");
  const galleryGpsWrapEl = document.getElementById("gallery-gps-wrap");
  const galleryUseGpsEl = document.getElementById("gallery-use-gps");
  const galleryGpsLabelEl = document.getElementById("gallery-gps-label");
  const btnRetake = document.getElementById("btn-retake");
  const btnSendPhoto = document.getElementById("btn-send-photo");
  const btnTrySample = document.getElementById("btn-try-sample");
  const feedbackEl = document.getElementById("capture-feedback");

  const telemetry = createDeviceTelemetry({
    gpsValueEl: document.getElementById("gps-value"),
    gpsBadgeEl: document.getElementById("gps-badge"),
    gpsHintEl: document.getElementById("gps-hint"),
    wakeValueEl: document.getElementById("wakelock-value"),
    wakeToggleBtn: document.getElementById("wakelock-toggle"),
    wakeHintEl: document.getElementById("wakelock-hint"),
  });

  const encodeToJpeg960 = createJpegEncoder();

  let mode = "photo";
  let pendingMedia = null; // { kind: "photo", blob, ... } | { kind: "video", file, duration, ... }
  let isSubmitting = false;
  let destroyed = false;

  const setFeedback = (msg, tone = "neutral", opts) => setStatusStrip(feedbackEl, msg, tone, opts);

  function setLabelDisabled(labelEl, inputEl, disabled) {
    if (inputEl) inputEl.disabled = disabled;
    if (labelEl) {
      labelEl.classList.toggle("is-disabled", disabled);
      labelEl.setAttribute("aria-disabled", String(disabled));
    }
  }

  function syncControlsState() {
    setLabelDisabled(btnNativeCamera, cameraNativeEl, isSubmitting);
    setLabelDisabled(btnNativeVideo, videoNativeEl, isSubmitting);
    setLabelDisabled(btnVideoUpload, videoFileUploadEl, isSubmitting);
    if (fileUploadEl) fileUploadEl.disabled = isSubmitting;
    btnSendPhoto.disabled = isSubmitting || !pendingMedia;
    btnRetake.disabled = isSubmitting;
    btnTrySample.disabled = isSubmitting;
  }

  function placeholderCopyForMode(activeMode) {
    return activeMode === "video"
      ? "Tap Open Video Camera to record with your phone’s camera, or upload a road video from your gallery."
      : "Tap Open Camera to use your phone’s camera directly, or upload a photo from your gallery.";
  }

  function clearPendingMedia() {
    if (pendingMedia?.previewUrl) URL.revokeObjectURL(pendingMedia.previewUrl);
    pendingMedia = null;
    previewImgEl.hidden = true;
    previewImgEl.removeAttribute("src");
    videoEl.pause();
    videoEl.hidden = true;
    videoEl.removeAttribute("src");
    videoEl.load();
    placeholderEl.hidden = false;
    previewBarEl.hidden = true;
    galleryGpsWrapEl.hidden = true;
    galleryUseGpsEl.checked = false;
    if (cameraNativeEl) cameraNativeEl.value = "";
    if (fileUploadEl) fileUploadEl.value = "";
    if (videoNativeEl) videoNativeEl.value = "";
    if (videoFileUploadEl) videoFileUploadEl.value = "";
    videoUploadMetaEl.textContent = DEFAULT_VIDEO_META_TEXT;
    syncControlsState();
  }

  function setMode(nextMode) {
    if (isSubmitting || nextMode === mode) return;
    mode = nextMode;
    clearPendingMedia();
    setFeedback("");
    cameraStatusTextEl.textContent = placeholderCopyForMode(mode);
    for (const btn of modeButtons) {
      const active = btn.dataset.captureMode === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    }
    photoControlsEl.hidden = mode !== "photo";
    videoControlsEl.hidden = mode !== "video";
    syncControlsState();
  }

  function showPendingPhoto({ blob, takenAt, width, height, source }) {
    clearPendingMedia();
    const previewUrl = URL.createObjectURL(blob);
    pendingMedia = { kind: "photo", blob, takenAt, previewUrl, width, height, source };
    videoEl.hidden = true;
    placeholderEl.hidden = true;
    previewImgEl.src = previewUrl;
    previewImgEl.hidden = false;
    previewBarEl.hidden = false;
    btnSendPhoto.textContent = "Analyze Photo";

    galleryGpsWrapEl.hidden = source !== "gallery";
    galleryUseGpsEl.checked = false;
    if (galleryGpsLabelEl) {
      galleryGpsLabelEl.textContent =
        "Use my current GPS location (leave unchecked if this photo was taken elsewhere so you can place the map pin accurately in Review)";
    }

    const kb = Math.round(blob.size / 1024);
    const fix = telemetry.getLatestFix();
    const gpsSummary =
      source === "gallery"
        ? "Gallery photo (place pin in Review)"
        : fix
          ? `GPS ±${Math.round(fix.accuracy_m)} m`
          : "No GPS fix (place pin in Review)";
    previewMetaEl.textContent = `JPEG ${width}×${height} (${kb} KB) — ${gpsSummary}`;
    setFeedback("");
    syncControlsState();
  }

  function showPendingVideo({ file, previewUrl, duration, width, height, source }) {
    pendingMedia = { kind: "video", file, previewUrl, duration, width, height, source };
    previewImgEl.hidden = true;
    placeholderEl.hidden = true;
    videoEl.hidden = false;
    previewBarEl.hidden = false;
    btnSendPhoto.textContent = "Analyze Video";

    const hasFiniteDuration = Number.isFinite(duration) && duration > 0;
    const clippedSec = hasFiniteDuration ? Math.min(duration, VIDEO_MAX_SECONDS) : null;
    const estFrames =
      clippedSec != null
        ? Math.min(VIDEO_MAX_FRAMES, Math.max(1, Math.floor(clippedSec / VIDEO_STEP_SECONDS) + 1))
        : null;

    const fix = telemetry.getLatestFix();
    galleryGpsWrapEl.hidden = !fix;
    galleryUseGpsEl.checked = source === "camera" && Boolean(fix);
    if (galleryGpsLabelEl) {
      galleryGpsLabelEl.textContent =
        source === "camera"
          ? "Use my current GPS location (uncheck if you drove along a longer road while recording so you can place exact pins in Review)"
          : "Use my current GPS location (leave unchecked if this video was taken elsewhere so you can place exact pins in Review)";
    }

    const mb = (file.size / (1024 * 1024)).toFixed(1);
    const durLabel = hasFiniteDuration ? `${duration.toFixed(1)} s` : "unknown length";
    const frameLabel = estFrames
      ? `${estFrames} frame${estFrames === 1 ? "" : "s"} at 2 fps${duration > VIDEO_MAX_SECONDS ? " (first 90 s)" : ""}`
      : "up to 180 frames at 2 fps";
    previewMetaEl.textContent = `Video ${width}×${height}, ${durLabel} (${mb} MB) — ${frameLabel}`;
    setFeedback("");
    syncControlsState();
  }

  async function handleImageInput(inputEl, source) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      setFeedback("Please select an image file (it will be converted to 960 px JPEG).", "err");
      inputEl.value = "";
      return;
    }
    try {
      const img = await decodeImageBlob(file);
      const takenAt = Date.now();
      const encoded = await encodeToJpeg960(img, img.naturalWidth, img.naturalHeight);
      showPendingPhoto({ ...encoded, takenAt, source });
    } catch (error) {
      setFeedback(error.message, "err");
    }
  }

  async function handleVideoInput(inputEl, source) {
    const file = inputEl?.files?.[0];
    if (!file) return;
    if (file.type && !file.type.startsWith("video/")) {
      setFeedback("Please select a video file (MP4, MOV, or WebM).", "err");
      inputEl.value = "";
      return;
    }
    clearPendingMedia();
    setFeedback("Loading video preview…", "neutral", { loading: true });
    const previewUrl = URL.createObjectURL(file);
    try {
      const meta = await loadVideoElement(videoEl, previewUrl);
      if (destroyed) {
        URL.revokeObjectURL(previewUrl);
        return;
      }
      if (!meta.width || !meta.height) {
        throw new Error("Could not read video frames from this file.");
      }
      showPendingVideo({ file, previewUrl, ...meta, source });
    } catch (error) {
      URL.revokeObjectURL(previewUrl);
      clearPendingMedia();
      setFeedback(error.message, "err");
    }
  }

  async function runPhotoTrip(blob, takenAt, gpsTrack) {
    isSubmitting = true;
    syncControlsState();
    try {
      setFeedback("Creating photo trip…", "neutral", { loading: true });
      const { trip_id: tripId } = await createTrip("photo");
      setFeedback("Uploading photo…", "neutral", { loading: true });
      await uploadPhotos(tripId, [{ blob, takenAt }]);
      setFeedback("Running YOLO detection & severity analysis…", "neutral", { loading: true });
      await analyze(tripId, gpsTrack);
      const analyzedTrip = await waitForAnalysis(tripId, 1000);
      if (destroyed) return;
      isSubmitting = false;
      setFeedback(
        analyzedTrip.status === "failed"
          ? "Analysis failed. Opening Review so you can retry or mark potholes manually…"
          : `Done: ${analyzedTrip.spots.length} damage spot(s) found. Opening Review…`,
        analyzedTrip.status === "failed" ? "warn" : "ok",
      );
      clearPendingMedia();
      await onTripAnalyzed(analyzedTrip);
    } catch (error) {
      if (!destroyed) setFeedback(`Upload failed: ${error.message}`, "err");
    } finally {
      isSubmitting = false;
      if (!destroyed) syncControlsState();
    }
  }

  async function runVideoTrip(media, attachGps) {
    isSubmitting = true;
    syncControlsState();
    try {
      await telemetry.requestWakeLock();
      setFeedback("Preparing video frames…", "neutral", { loading: true });
      const { trip_id: tripId } = await createTrip("video");
      const startEpochMs = Date.now();

      const uploaded = await sampleAndUploadVideoFrames({
        file: media.file,
        tripId,
        startEpochMs,
        encodeToJpeg960,
        uploadBatch: uploadPhotos,
        isCancelled: () => destroyed,
        onProgress: ({ extracted, uploaded: doneCount, totalTarget }) => {
          const label =
            totalTarget != null
              ? `Extracting & uploading frame ${extracted} of ${totalTarget}…`
              : `Extracting & uploading frame ${extracted}…`;
          setFeedback(label, "neutral", { loading: true });
          videoUploadMetaEl.textContent = `${doneCount} uploaded, ${extracted} sampled at 2 fps…`;
        },
      });
      if (destroyed) return;

      if (uploaded === 0) {
        setFeedback("No frames could be extracted from this video. Try a shorter MP4 clip.", "warn");
        return;
      }

      const fix = telemetry.getLatestFix();
      const gpsTrack = attachGps && fix ? [{ ...fix, t: startEpochMs }] : [];

      setFeedback(`Analyzing ${uploaded} video frames for potholes…`, "neutral", { loading: true });
      await analyze(tripId, gpsTrack);
      const analyzedTrip = await waitForAnalysis(tripId, 1200);
      if (destroyed) return;

      isSubmitting = false;
      setFeedback(
        analyzedTrip.status === "failed"
          ? "Analysis failed. Opening Review so you can retry or mark potholes manually…"
          : `Video analyzed: ${analyzedTrip.spots.length} damage spot(s) grouped. Opening Review…`,
        analyzedTrip.status === "failed" ? "warn" : "ok",
      );
      clearPendingMedia();
      await onTripAnalyzed(analyzedTrip);
    } catch (error) {
      if (!destroyed) setFeedback(`Video analysis failed: ${error.message}`, "err");
    } finally {
      await telemetry.releaseWakeLock();
      isSubmitting = false;
      if (!destroyed) {
        videoUploadMetaEl.textContent = DEFAULT_VIDEO_META_TEXT;
        syncControlsState();
      }
    }
  }

  async function trySamplePhoto() {
    if (isSubmitting) return;
    setFeedback("Loading sample road photo…", "neutral", { loading: true });
    try {
      const response = await fetch(SAMPLE_PHOTO_PATH);
      if (!response.ok) {
        setFeedback(
          "No sample photo found at web/sample/sample.jpg yet. Add one (see web/sample/README.md) or use Open Camera above.",
          "warn",
        );
        return;
      }
      const rawBlob = await response.blob();
      const img = await decodeImageBlob(rawBlob);
      const { blob } = await encodeToJpeg960(img, img.naturalWidth, img.naturalHeight);
      const takenAt = Date.now();
      await runPhotoTrip(blob, takenAt, [{ t: takenAt, ...SAMPLE_DEMO_FIX }]);
    } catch (error) {
      setFeedback(`Sample run failed: ${error.message}`, "err");
    }
  }

  for (const btn of modeButtons) {
    btn.addEventListener("click", () => setMode(btn.dataset.captureMode));
  }
  cameraNativeEl?.addEventListener("change", () => handleImageInput(cameraNativeEl, "camera"));
  fileUploadEl?.addEventListener("change", () => handleImageInput(fileUploadEl, "gallery"));
  videoNativeEl?.addEventListener("change", () => handleVideoInput(videoNativeEl, "camera"));
  videoFileUploadEl?.addEventListener("change", () => handleVideoInput(videoFileUploadEl, "gallery"));
  btnRetake.addEventListener("click", clearPendingMedia);

  btnSendPhoto.addEventListener("click", () => {
    if (!pendingMedia || isSubmitting) return;
    if (pendingMedia.kind === "photo") {
      const attachGps = pendingMedia.source !== "gallery" || galleryUseGpsEl.checked;
      runPhotoTrip(
        pendingMedia.blob,
        pendingMedia.takenAt,
        attachGps ? telemetry.buildGpsTrackSnapshot() : [],
      );
    } else if (pendingMedia.kind === "video") {
      runVideoTrip(pendingMedia, galleryUseGpsEl.checked);
    }
  });

  btnTrySample.addEventListener("click", trySamplePhoto);
  syncControlsState();

  return {
    isBusy: () => isSubmitting,
    destroy() {
      destroyed = true;
      telemetry.destroy();
      clearPendingMedia();
    },
  };
}
