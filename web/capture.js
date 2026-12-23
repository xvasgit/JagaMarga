// Stage 1 capture module: rear camera, GPS accuracy tracking, Wake Lock check,
// 960 px JPEG compression via a single reusable canvas, and photo submission via ./api.js.

import { analyze, createTrip, uploadPhotos, waitForAnalysis } from "./api.js";

const TARGET_WIDTH = 960;
const JPEG_QUALITY = 0.78;
const MAX_BYTES = 3 * 1024 * 1024;
const GPS_THROTTLE_MS = 1000;
const MAX_TRACK_POINTS = 2000;

export function initCapture({ onTripAnalyzed }) {
  const videoEl = document.getElementById("camera-video");
  const previewImgEl = document.getElementById("photo-preview");
  const placeholderEl = document.getElementById("camera-placeholder");
  const cameraStatusTextEl = document.getElementById("camera-status-text");
  const btnStartCamera = document.getElementById("btn-start-camera");
  const btnTakePhoto = document.getElementById("btn-take-photo");
  const fileUploadEl = document.getElementById("file-upload");
  const previewBarEl = document.getElementById("preview-bar");
  const previewMetaEl = document.getElementById("preview-meta");
  const btnRetake = document.getElementById("btn-retake");
  const btnSendPhoto = document.getElementById("btn-send-photo");
  const feedbackEl = document.getElementById("capture-feedback");

  const gpsValueEl = document.getElementById("gps-value");
  const gpsBadgeEl = document.getElementById("gps-badge");
  const gpsHintEl = document.getElementById("gps-hint");

  const wakeValueEl = document.getElementById("wakelock-value");
  const wakeToggleBtn = document.getElementById("wakelock-toggle");
  const wakeHintEl = document.getElementById("wakelock-hint");

  // Single reusable canvas avoids repeated memory allocations on mobile browsers.
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  let stream = null;
  let wakeLock = null;
  let wakeRequested = false;
  let gpsWatchId = null;
  let latestFix = null;
  let track = [];
  let pendingPhoto = null; // { blob, takenAt, previewUrl, width, height }
  let isSubmitting = false;

  function setFeedback(message, tone = "neutral") {
    if (!message) {
      feedbackEl.hidden = true;
      feedbackEl.textContent = "";
      feedbackEl.className = "status-strip";
      return;
    }
    feedbackEl.hidden = false;
    feedbackEl.textContent = message;
    feedbackEl.className = `status-strip${tone !== "neutral" ? ` is-${tone}` : ""}`;
  }

  function clearPendingPhoto() {
    if (pendingPhoto?.previewUrl) {
      URL.revokeObjectURL(pendingPhoto.previewUrl);
    }
    pendingPhoto = null;
    previewImgEl.hidden = true;
    previewImgEl.removeAttribute("src");
    previewBarEl.hidden = true;
    fileUploadEl.value = "";
    if (stream) {
      videoEl.hidden = false;
      placeholderEl.hidden = true;
      btnTakePhoto.disabled = false;
    } else {
      placeholderEl.hidden = false;
    }
  }

  function updateGpsUi(fix, error) {
    if (error) {
      gpsValueEl.textContent = "Unavailable";
      gpsBadgeEl.textContent = "Manual pin";
      gpsBadgeEl.className = "pill pill-err";
      gpsHintEl.textContent =
        error.code === error.PERMISSION_DENIED
          ? "Location denied. You can still take a photo and place a pin in Review."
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
      gpsHintEl.textContent = "Moderate accuracy (15–50 m). Confirm the map pin in Review.";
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
      gpsHintEl.textContent = "This browser does not expose GPS. Place a pin in Review.";
      return;
    }
    if (gpsWatchId !== null) return;

    gpsWatchId = navigator.geolocation.watchPosition(
      (position) => {
        const now = Date.now();
        const fix = {
          t: position.timestamp || now,
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          accuracy_m: Math.max(0, position.coords.accuracy ?? 0),
        };
        latestFix = fix;
        const last = track[track.length - 1];
        if (!last || fix.t - last.t >= GPS_THROTTLE_MS) {
          track.push(fix);
          if (track.length > MAX_TRACK_POINTS) {
            track = track.slice(-MAX_TRACK_POINTS);
          }
        }
        updateGpsUi(fix, null);
      },
      (error) => {
        updateGpsUi(null, error);
      },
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
          wakeToggleBtn.textContent = "Test lock";
          wakeToggleBtn.setAttribute("aria-pressed", "false");
        } else {
          wakeValueEl.textContent = "Paused";
          wakeHintEl.textContent = "Released in background; will re-acquire when visible.";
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
        // Ignore release errors when document is already hidden.
      }
      wakeLock = null;
    }
    wakeValueEl.textContent = "Off";
    wakeToggleBtn.textContent = "Test lock";
    wakeToggleBtn.setAttribute("aria-pressed", "false");
    wakeHintEl.textContent = "Hardware check for Stage 3 trip recording.";
  }

  function handleVisibilityChange() {
    if (document.visibilityState === "visible" && wakeRequested && !wakeLock) {
      requestWakeLock();
    }
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraStatusTextEl.textContent =
        "Live camera is unavailable here. Use Upload JPEG below instead.";
      setFeedback("Camera API unavailable (check HTTPS). Use Upload JPEG as fallback.", "warn");
      return;
    }
    stopCamera();
    clearPendingPhoto();
    setFeedback("");
    btnStartCamera.disabled = true;
    cameraStatusTextEl.textContent = "Starting rear camera...";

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
      btnTakePhoto.disabled = false;
      btnStartCamera.textContent = "Stop Camera";
    } catch (error) {
      cameraStatusTextEl.textContent = "Could not open camera. Use Upload JPEG below instead.";
      setFeedback(`Camera error: ${error.message}`, "err");
    } finally {
      btnStartCamera.disabled = false;
    }
  }

  function stopCamera() {
    if (stream) {
      for (const mediaTrack of stream.getTracks()) {
        mediaTrack.stop();
      }
      stream = null;
    }
    videoEl.srcObject = null;
    videoEl.hidden = true;
    btnTakePhoto.disabled = true;
    btnStartCamera.textContent = "Start Camera";
    if (!pendingPhoto) {
      placeholderEl.hidden = false;
    }
  }

  function encodeToJpeg960(source, sourceWidth, sourceHeight) {
    const scale = sourceWidth > TARGET_WIDTH ? TARGET_WIDTH / sourceWidth : 1;
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));
    canvas.width = width;
    canvas.height = height;
    ctx.drawImage(source, 0, 0, width, height);

    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Failed to encode JPEG image"));
            return;
          }
          if (blob.size > MAX_BYTES) {
            reject(new Error("Photo exceeds 3 MB limit after compression"));
            return;
          }
          resolve({ blob, width, height });
        },
        "image/jpeg",
        JPEG_QUALITY,
      );
    });
  }

  function showPendingPhoto({ blob, takenAt, width, height }) {
    clearPendingPhoto();
    const previewUrl = URL.createObjectURL(blob);
    pendingPhoto = { blob, takenAt, previewUrl, width, height };
    videoEl.hidden = true;
    placeholderEl.hidden = true;
    previewImgEl.src = previewUrl;
    previewImgEl.hidden = false;
    btnTakePhoto.disabled = true;
    previewBarEl.hidden = false;

    const kb = Math.round(blob.size / 1024);
    const gpsSummary = latestFix
      ? `GPS ±${Math.round(latestFix.accuracy_m)} m`
      : "No GPS fix (pin later)";
    previewMetaEl.textContent = `JPEG ${width}×${height} (${kb} KB) • ${gpsSummary}`;
    setFeedback("");
  }

  async function takePhotoFromCamera() {
    if (!stream || !videoEl.videoWidth) return;
    try {
      const takenAt = Date.now();
      const encoded = await encodeToJpeg960(videoEl, videoEl.videoWidth, videoEl.videoHeight);
      showPendingPhoto({ ...encoded, takenAt });
    } catch (error) {
      setFeedback(error.message, "err");
    }
  }

  async function handleFileSelection(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.type && file.type !== "image/jpeg") {
      setFeedback("Only JPEG photos are accepted by the API.", "err");
      fileUploadEl.value = "";
      return;
    }

    const tempUrl = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error("Could not read selected JPEG file"));
        img.src = tempUrl;
      });
      const takenAt = Date.now();
      const encoded = await encodeToJpeg960(img, img.naturalWidth, img.naturalHeight);
      showPendingPhoto({ ...encoded, takenAt });
    } catch (error) {
      setFeedback(error.message, "err");
    } finally {
      URL.revokeObjectURL(tempUrl);
    }
  }

  async function submitPendingPhoto() {
    if (!pendingPhoto || isSubmitting) return;
    isSubmitting = true;
    btnSendPhoto.disabled = true;
    btnRetake.disabled = true;

    try {
      setFeedback("Creating trip...");
      const { trip_id: tripId } = await createTrip("photo");

      setFeedback("Uploading photo...");
      await uploadPhotos(tripId, [{ blob: pendingPhoto.blob, takenAt: pendingPhoto.takenAt }]);

      // Include the latest GPS fix near capture time if available; otherwise send [].
      const gpsTrack = latestFix ? [...track] : [];
      if (latestFix && gpsTrack[gpsTrack.length - 1]?.t !== latestFix.t) {
        gpsTrack.push(latestFix);
      }

      setFeedback("Analyzing photo for potholes...");
      await analyze(tripId, gpsTrack);

      const analyzedTrip = await waitForAnalysis(tripId, 1000);
      if (analyzedTrip.status === "failed") {
        setFeedback("Analysis failed. You can mark potholes manually in Review.", "warn");
      } else {
        setFeedback(
          `Analysis finished: ${analyzedTrip.spots.length} damage spot(s) found.`,
          "ok",
        );
      }

      stopCamera();
      clearPendingPhoto();
      await onTripAnalyzed(analyzedTrip);
    } catch (error) {
      setFeedback(`Upload failed: ${error.message}`, "err");
    } finally {
      isSubmitting = false;
      btnSendPhoto.disabled = false;
      btnRetake.disabled = false;
    }
  }

  btnStartCamera.addEventListener("click", () => {
    if (stream) {
      stopCamera();
    } else {
      startCamera();
    }
  });
  btnTakePhoto.addEventListener("click", takePhotoFromCamera);
  fileUploadEl.addEventListener("change", handleFileSelection);
  btnRetake.addEventListener("click", clearPendingPhoto);
  btnSendPhoto.addEventListener("click", submitPendingPhoto);
  wakeToggleBtn.addEventListener("click", () => {
    if (wakeLock || wakeRequested) {
      releaseWakeLock();
    } else {
      requestWakeLock();
    }
  });
  document.addEventListener("visibilitychange", handleVisibilityChange);

  if (!("wakeLock" in navigator)) {
    wakeValueEl.textContent = "Unsupported";
    wakeToggleBtn.disabled = true;
    wakeHintEl.textContent = "Screen Wake Lock API is not supported on this browser.";
  }

  startGps();

  return {
    stopCamera,
    destroy() {
      stopCamera();
      stopGps();
      releaseWakeLock();
      clearPendingPhoto();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    },
  };
}
