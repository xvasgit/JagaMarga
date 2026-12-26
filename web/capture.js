// Capture view controller: Photo Mode (default), Record Trip (2 fps, max 90 s),
// GPS accuracy tracking, Wake Lock check, and Try with a Sample flow.

import { analyze, createTrip, uploadPhotos, waitForAnalysis } from "./api.js";
import { setStatusStrip } from "./lib/dom.js";
import { createJpegEncoder, decodeImageBlob } from "./lib/media.js";

const GPS_THROTTLE_MS = 1000;
const MAX_TRACK_POINTS = 2000;
const VIDEO_INTERVAL_MS = 500;
const VIDEO_MAX_SECONDS = 90;
const VIDEO_MAX_FRAMES = 180;
const UPLOAD_BATCH_SIZE = 10;

// Demo coordinate along Jalan Ir. H. Juanda (Depok) so judges can test road questions too.
const SAMPLE_PHOTO_PATH = "/sample/sample.jpg";
const SAMPLE_DEMO_FIX = { lat: -6.37935, lon: 106.84923, accuracy_m: 9 };

export function initCapture({ onTripAnalyzed }) {
  const videoEl = document.getElementById("camera-video");
  const previewImgEl = document.getElementById("photo-preview");
  const placeholderEl = document.getElementById("camera-placeholder");
  const cameraStatusTextEl = document.getElementById("camera-status-text");

  const modeButtons = document.querySelectorAll("[data-capture-mode]");
  const photoControlsEl = document.getElementById("photo-controls");
  const videoControlsEl = document.getElementById("video-controls");

  const btnStartCamera = document.getElementById("btn-start-camera");
  const btnTakePhoto = document.getElementById("btn-take-photo");
  const fileUploadEl = document.getElementById("file-upload");
  const previewBarEl = document.getElementById("preview-bar");
  const previewMetaEl = document.getElementById("preview-meta");
  const galleryGpsWrapEl = document.getElementById("gallery-gps-wrap");
  const galleryUseGpsEl = document.getElementById("gallery-use-gps");
  const btnRetake = document.getElementById("btn-retake");
  const btnSendPhoto = document.getElementById("btn-send-photo");
  const btnTrySample = document.getElementById("btn-try-sample");

  const btnVideoCamera = document.getElementById("btn-video-camera");
  const btnRecordToggle = document.getElementById("btn-record-toggle");
  const recordingPillEl = document.getElementById("recording-pill");
  const recTimerEl = document.getElementById("rec-timer");
  const recFramesEl = document.getElementById("rec-frames");
  const videoUploadMetaEl = document.getElementById("video-upload-meta");

  const feedbackEl = document.getElementById("capture-feedback");
  const gpsValueEl = document.getElementById("gps-value");
  const gpsBadgeEl = document.getElementById("gps-badge");
  const gpsHintEl = document.getElementById("gps-hint");

  const wakeValueEl = document.getElementById("wakelock-value");
  const wakeToggleBtn = document.getElementById("wakelock-toggle");
  const wakeHintEl = document.getElementById("wakelock-hint");

  const encodeToJpeg960 = createJpegEncoder();

  let mode = "photo";
  let stream = null;
  let wakeLock = null;
  let wakeRequested = false;
  let gpsWatchId = null;
  let latestFix = null;
  let track = [];
  let pendingPhoto = null;
  let isSubmitting = false;

  // Video recording state
  let isRecording = false;
  let recTripId = null;
  let recStartMs = 0;
  let recFrameCount = 0;
  let recUploadedCount = 0;
  let recIntervalId = null;
  let recTimerId = null;
  let recFrameQueue = [];
  let recUploadChain = Promise.resolve();
  let recUploadError = null;
  let recCapturingFrame = false;

  const setFeedback = (msg, tone = "neutral", opts) => setStatusStrip(feedbackEl, msg, tone, opts);

  function formatDuration(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  function syncCameraButtons() {
    const running = Boolean(stream);
    btnStartCamera.textContent = running ? "Stop Camera" : "Start Camera";
    btnVideoCamera.textContent = running ? "Stop Camera" : "Start Camera";
    btnTakePhoto.disabled = !running || Boolean(pendingPhoto) || isSubmitting;
    btnRecordToggle.disabled = (!running && !isRecording) || isSubmitting;
    btnTrySample.disabled = isRecording || isSubmitting;
  }

  function setMode(nextMode) {
    if (isRecording || isSubmitting || nextMode === mode) return;
    mode = nextMode;
    clearPendingPhoto();
    setFeedback("");
    for (const btn of modeButtons) {
      const active = btn.dataset.captureMode === mode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    }
    photoControlsEl.hidden = mode !== "photo";
    videoControlsEl.hidden = mode !== "video";
    syncCameraButtons();
  }

  function clearPendingPhoto() {
    if (pendingPhoto?.previewUrl) URL.revokeObjectURL(pendingPhoto.previewUrl);
    pendingPhoto = null;
    previewImgEl.hidden = true;
    previewImgEl.removeAttribute("src");
    previewBarEl.hidden = true;
    galleryGpsWrapEl.hidden = true;
    galleryUseGpsEl.checked = false;
    fileUploadEl.value = "";
    if (stream) {
      videoEl.hidden = false;
      placeholderEl.hidden = true;
    } else {
      placeholderEl.hidden = false;
    }
    syncCameraButtons();
  }

  function updateGpsUi(fix, error) {
    if (error) {
      gpsValueEl.textContent = "Unavailable";
      gpsBadgeEl.textContent = "Manual pin";
      gpsBadgeEl.className = "pill pill-err";
      gpsHintEl.textContent =
        error.code === error.PERMISSION_DENIED
          ? "Location denied. You can still capture photos and place the pin in Review."
          : `GPS error: ${error.message}`;
      return;
    }
    const acc = Math.round(fix.accuracy_m);
    gpsValueEl.textContent = `±${acc} m`;
    if (fix.accuracy_m <= 15) {
      gpsBadgeEl.textContent = "Good";
      gpsBadgeEl.className = "pill pill-ok";
      gpsHintEl.textContent = `${fix.lat.toFixed(5)}, ${fix.lon.toFixed(5)} — ready to capture.`;
    } else if (fix.accuracy_m <= 50) {
      gpsBadgeEl.textContent = "Check pin";
      gpsBadgeEl.className = "pill pill-warn";
      gpsHintEl.textContent = "Moderate accuracy (15–50 m). Check the map pin in Review.";
    } else {
      gpsBadgeEl.textContent = "Pin required";
      gpsBadgeEl.className = "pill pill-err";
      gpsHintEl.textContent = "Accuracy worse than 50 m. Place the pin manually in Review.";
    }
  }

  function startGps() {
    if (!("geolocation" in navigator)) {
      gpsValueEl.textContent = "Unsupported";
      gpsBadgeEl.textContent = "Manual pin";
      gpsBadgeEl.className = "pill pill-err";
      gpsHintEl.textContent = "This browser does not expose GPS. Place the pin in Review.";
      return;
    }
    if (gpsWatchId !== null) return;
    gpsWatchId = navigator.geolocation.watchPosition(
      (position) => {
        const fix = {
          t: position.timestamp || Date.now(),
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          accuracy_m: Math.max(0, position.coords.accuracy ?? 0),
        };
        latestFix = fix;
        const last = track[track.length - 1];
        if (!last || fix.t - last.t >= GPS_THROTTLE_MS) {
          track.push(fix);
          if (track.length > MAX_TRACK_POINTS) track = track.slice(-MAX_TRACK_POINTS);
        }
        updateGpsUi(fix, null);
      },
      (error) => updateGpsUi(null, error),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
  }

  function stopGps() {
    if (gpsWatchId !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(gpsWatchId);
      gpsWatchId = null;
    }
  }

  async function requestWakeLock() {
    if (!("wakeLock" in navigator)) {
      wakeValueEl.textContent = "Unsupported";
      wakeToggleBtn.disabled = true;
      wakeHintEl.textContent = "Screen Wake Lock API is not available on this browser.";
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeRequested = true;
      wakeValueEl.textContent = "Active";
      wakeToggleBtn.textContent = "Release";
      wakeToggleBtn.setAttribute("aria-pressed", "true");
      wakeHintEl.textContent = "Screen will stay awake while this tab is visible.";
      wakeLock.addEventListener("release", () => {
        wakeLock = null;
        if (!wakeRequested) {
          wakeValueEl.textContent = "Off";
          wakeToggleBtn.textContent = "Test Lock";
          wakeToggleBtn.setAttribute("aria-pressed", "false");
        } else {
          wakeValueEl.textContent = "Paused";
          wakeHintEl.textContent = "Released in background; re-acquires when visible.";
        }
      });
    } catch (error) {
      wakeValueEl.textContent = "Blocked";
      wakeHintEl.textContent = `Could not acquire Wake Lock: ${error.message}`;
    }
  }

  async function releaseWakeLock() {
    wakeRequested = false;
    if (wakeLock) {
      try {
        await wakeLock.release();
      } catch {
        // Ignore release error if document is hidden.
      }
      wakeLock = null;
    }
    wakeValueEl.textContent = "Off";
    wakeToggleBtn.textContent = "Test Lock";
    wakeToggleBtn.setAttribute("aria-pressed", "false");
    wakeHintEl.textContent = "Keeps the screen awake during Record Trip mode.";
  }

  async function handleVisibilityChange() {
    if (document.visibilityState === "hidden" && isRecording) {
      await stopRecordingAndAnalyze("Screen locked — finishing with frames already captured…");
      return;
    }
    if (document.visibilityState === "visible" && wakeRequested && !wakeLock) {
      requestWakeLock();
    }
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraStatusTextEl.textContent =
        "Live camera is unavailable here. Use Upload Photo below instead.";
      setFeedback("Camera API unavailable (check HTTPS). Use Upload Photo instead.", "warn");
      return;
    }
    stopCamera();
    clearPendingPhoto();
    setFeedback("");
    btnStartCamera.disabled = true;
    btnVideoCamera.disabled = true;
    cameraStatusTextEl.textContent = "Starting rear camera…";
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      videoEl.srcObject = stream;
      await videoEl.play();
      videoEl.hidden = false;
      placeholderEl.hidden = true;
    } catch (error) {
      cameraStatusTextEl.textContent = "Could not open camera. Use Upload Photo below instead.";
      setFeedback(`Camera error: ${error.message}`, "err");
    } finally {
      btnStartCamera.disabled = false;
      btnVideoCamera.disabled = false;
      syncCameraButtons();
    }
  }

  function stopCamera() {
    if (isRecording) return;
    if (stream) {
      for (const mediaTrack of stream.getTracks()) mediaTrack.stop();
      stream = null;
    }
    videoEl.srcObject = null;
    videoEl.hidden = true;
    if (!pendingPhoto) placeholderEl.hidden = false;
    syncCameraButtons();
  }

  function buildGpsTrackSnapshot() {
    const gpsTrack = latestFix ? [...track] : [];
    if (latestFix && gpsTrack[gpsTrack.length - 1]?.t !== latestFix.t) {
      gpsTrack.push(latestFix);
    }
    return gpsTrack;
  }

  function showPendingPhoto({ blob, takenAt, width, height, source }) {
    clearPendingPhoto();
    const previewUrl = URL.createObjectURL(blob);
    pendingPhoto = { blob, takenAt, previewUrl, width, height, source };
    videoEl.hidden = true;
    placeholderEl.hidden = true;
    previewImgEl.src = previewUrl;
    previewImgEl.hidden = false;
    previewBarEl.hidden = false;
    galleryGpsWrapEl.hidden = source !== "gallery";
    galleryUseGpsEl.checked = false;

    const kb = Math.round(blob.size / 1024);
    const gpsSummary =
      source === "gallery"
        ? "Gallery photo (place pin in Review)"
        : latestFix
          ? `GPS ±${Math.round(latestFix.accuracy_m)} m`
          : "No GPS fix (place pin in Review)";
    previewMetaEl.textContent = `JPEG ${width}×${height} (${kb} KB) — ${gpsSummary}`;
    setFeedback("");
    syncCameraButtons();
  }

  async function takePhotoFromCamera() {
    if (!stream || !videoEl.videoWidth) return;
    try {
      const takenAt = Date.now();
      const encoded = await encodeToJpeg960(videoEl, videoEl.videoWidth, videoEl.videoHeight);
      showPendingPhoto({ ...encoded, takenAt, source: "camera" });
    } catch (error) {
      setFeedback(error.message, "err");
    }
  }

  async function handleFileSelection(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      setFeedback("Please select an image file (it will be converted to 960 px JPEG).", "err");
      fileUploadEl.value = "";
      return;
    }
    try {
      const img = await decodeImageBlob(file);
      const takenAt = Date.now();
      const encoded = await encodeToJpeg960(img, img.naturalWidth, img.naturalHeight);
      showPendingPhoto({ ...encoded, takenAt, source: "gallery" });
    } catch (error) {
      setFeedback(error.message, "err");
    }
  }

  async function runPhotoTrip(blob, takenAt, gpsTrack) {
    isSubmitting = true;
    btnSendPhoto.disabled = true;
    btnRetake.disabled = true;
    syncCameraButtons();
    try {
      setFeedback("Creating photo trip…", "neutral", { loading: true });
      const { trip_id: tripId } = await createTrip("photo");
      setFeedback("Uploading photo…", "neutral", { loading: true });
      await uploadPhotos(tripId, [{ blob, takenAt }]);
      setFeedback("Running YOLO detection & severity analysis…", "neutral", { loading: true });
      await analyze(tripId, gpsTrack);
      const analyzedTrip = await waitForAnalysis(tripId, 1000);
      setFeedback(
        analyzedTrip.status === "failed"
          ? "Analysis failed. Opening Review so you can retry or mark potholes manually…"
          : `Done: ${analyzedTrip.spots.length} damage spot(s) found. Opening Review…`,
        analyzedTrip.status === "failed" ? "warn" : "ok",
      );
      clearPendingPhoto();
      stopCamera();
      await onTripAnalyzed(analyzedTrip);
    } catch (error) {
      setFeedback(`Upload failed: ${error.message}`, "err");
    } finally {
      isSubmitting = false;
      btnSendPhoto.disabled = false;
      btnRetake.disabled = false;
      syncCameraButtons();
    }
  }

  async function trySamplePhoto() {
    if (isRecording || isSubmitting) return;
    setFeedback("Loading sample road photo…", "neutral", { loading: true });
    try {
      const response = await fetch(SAMPLE_PHOTO_PATH);
      if (!response.ok) {
        setFeedback(
          "No sample photo found at web/sample/sample.jpg yet. Add one (see web/sample/README.md) or use Upload Photo above.",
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

  // --- Record Trip mode (2 fps, max 90 s / 180 frames, rolling batches of 10) ---

  function flushFrameBatch(tripId) {
    if (recFrameQueue.length === 0) return;
    const batch = recFrameQueue.splice(0, UPLOAD_BATCH_SIZE);
    recUploadChain = recUploadChain
      .then(async () => {
        if (recUploadError) return;
        await uploadPhotos(tripId, batch);
        recUploadedCount += batch.length;
        videoUploadMetaEl.textContent = `Uploaded ${recUploadedCount} of ${recFrameCount} captured frames…`;
      })
      .catch((error) => {
        recUploadError = error;
        setFeedback(`Batch upload error: ${error.message}`, "err");
      });
  }

  async function captureVideoFrame() {
    if (!isRecording || recCapturingFrame || !stream || !videoEl.videoWidth) return;
    if (recFrameCount >= VIDEO_MAX_FRAMES) {
      await stopRecordingAndAnalyze("Reached 90-second limit (180 frames). Analyzing…");
      return;
    }
    recCapturingFrame = true;
    try {
      const takenAt = Date.now();
      const { blob } = await encodeToJpeg960(videoEl, videoEl.videoWidth, videoEl.videoHeight);
      if (!isRecording) return;
      recFrameCount += 1;
      recFrameQueue.push({ blob, takenAt });
      recFramesEl.textContent = `${recFrameCount} frame${recFrameCount === 1 ? "" : "s"}`;
      if (recFrameQueue.length >= UPLOAD_BATCH_SIZE) flushFrameBatch(recTripId);
      if (recFrameCount >= VIDEO_MAX_FRAMES) {
        await stopRecordingAndAnalyze("Reached 90-second limit (180 frames). Analyzing…");
      }
    } catch (error) {
      setFeedback(`Frame capture warning: ${error.message}`, "warn");
    } finally {
      recCapturingFrame = false;
    }
  }

  async function startRecording() {
    if (!stream || isRecording || isSubmitting) return;
    isSubmitting = true;
    setFeedback("Starting video trip…");
    try {
      const { trip_id: tripId } = await createTrip("video");
      recTripId = tripId;
      recStartMs = Date.now();
      recFrameCount = 0;
      recUploadedCount = 0;
      recFrameQueue = [];
      recUploadChain = Promise.resolve();
      recUploadError = null;
      track = latestFix ? [latestFix] : [];
      isRecording = true;
      isSubmitting = false;

      await requestWakeLock();
      recordingPillEl.hidden = false;
      recTimerEl.textContent = "00:00 / 01:30";
      recFramesEl.textContent = "0 frames";
      btnRecordToggle.textContent = "Stop & Analyze";
      btnVideoCamera.disabled = true;
      syncCameraButtons();
      setFeedback("Recording at 2 frames/sec. Keep your phone mounted until you stop.", "warn");

      captureVideoFrame();
      recIntervalId = setInterval(captureVideoFrame, VIDEO_INTERVAL_MS);
      recTimerId = setInterval(() => {
        const elapsed = Math.min(VIDEO_MAX_SECONDS, (Date.now() - recStartMs) / 1000);
        recTimerEl.textContent = `${formatDuration(elapsed)} / 01:30`;
        if (elapsed >= VIDEO_MAX_SECONDS && isRecording) {
          stopRecordingAndAnalyze("Reached 90-second limit. Analyzing frames…");
        }
      }, 250);
    } catch (error) {
      isSubmitting = false;
      setFeedback(`Could not start recording: ${error.message}`, "err");
      syncCameraButtons();
    }
  }

  async function stopRecordingAndAnalyze(reasonMessage = "Finishing uploads & analyzing trip…") {
    if (!isRecording) return;
    isRecording = false;
    isSubmitting = true;
    clearInterval(recIntervalId);
    clearInterval(recTimerId);
    recIntervalId = null;
    recTimerId = null;

    recordingPillEl.hidden = true;
    btnRecordToggle.textContent = "Start Recording";
    btnRecordToggle.disabled = true;
    btnVideoCamera.disabled = false;
    setFeedback(reasonMessage);

    const tripId = recTripId;
    recTripId = null;
    try {
      await releaseWakeLock();
      while (recFrameQueue.length > 0) flushFrameBatch(tripId);
      await recUploadChain;
      if (recUploadError && recUploadedCount === 0) throw recUploadError;
      if (recUploadedCount === 0) {
        setFeedback("No frames were captured. Try recording for at least 1 second.", "warn");
        return;
      }
      setFeedback(`Analyzing ${recUploadedCount} frames for potholes…`, "neutral", {
        loading: true,
      });
      await analyze(tripId, buildGpsTrackSnapshot());
      const analyzedTrip = await waitForAnalysis(tripId, 1200);
      setFeedback(
        `Recording analyzed: ${analyzedTrip.spots.length} damage spot(s) grouped.`,
        analyzedTrip.status === "ready" ? "ok" : "warn",
      );
      stopCamera();
      await onTripAnalyzed(analyzedTrip);
    } catch (error) {
      setFeedback(`Recording failed: ${error.message}`, "err");
    } finally {
      isSubmitting = false;
      videoUploadMetaEl.textContent =
        "Captures 2 JPEG frames/sec (max 90 s / 180 frames) and uploads in batches of 10.";
      syncCameraButtons();
    }
  }

  for (const btn of modeButtons) {
    btn.addEventListener("click", () => setMode(btn.dataset.captureMode));
  }
  const toggleCamera = () => (stream ? stopCamera() : startCamera());
  btnStartCamera.addEventListener("click", toggleCamera);
  btnVideoCamera.addEventListener("click", toggleCamera);
  btnTakePhoto.addEventListener("click", takePhotoFromCamera);
  fileUploadEl.addEventListener("change", handleFileSelection);
  btnRetake.addEventListener("click", clearPendingPhoto);
  btnSendPhoto.addEventListener("click", () => {
    if (pendingPhoto) {
      const attachGps = pendingPhoto.source !== "gallery" || galleryUseGpsEl.checked;
      runPhotoTrip(
        pendingPhoto.blob,
        pendingPhoto.takenAt,
        attachGps ? buildGpsTrackSnapshot() : [],
      );
    }
  });
  btnTrySample.addEventListener("click", trySamplePhoto);
  btnRecordToggle.addEventListener("click", () =>
    isRecording ? stopRecordingAndAnalyze() : startRecording(),
  );
  wakeToggleBtn.addEventListener("click", () =>
    wakeLock || wakeRequested ? releaseWakeLock() : requestWakeLock(),
  );
  document.addEventListener("visibilitychange", handleVisibilityChange);

  if (!("wakeLock" in navigator)) {
    wakeValueEl.textContent = "Unsupported";
    wakeToggleBtn.disabled = true;
    wakeHintEl.textContent = "Screen Wake Lock API is not supported on this browser.";
  }

  startGps();

  return {
    stopCamera,
    isRecording: () => isRecording,
    destroy() {
      if (isRecording) {
        clearInterval(recIntervalId);
        clearInterval(recTimerId);
        isRecording = false;
      }
      stopCamera();
      stopGps();
      releaseWakeLock();
      clearPendingPhoto();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    },
  };
}
