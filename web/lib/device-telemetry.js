// Device GPS tracking & Screen Wake Lock controller for Capture Studio.

const GPS_THROTTLE_MS = 1000;
const MAX_TRACK_POINTS = 2000;

export function createDeviceTelemetry({
  gpsValueEl,
  gpsBadgeEl,
  gpsHintEl,
  wakeValueEl,
  wakeToggleBtn,
  wakeHintEl,
}) {
  let gpsWatchId = null;
  let latestFix = null;
  let track = [];
  let wakeLock = null;
  let wakeRequested = false;

  function updateGpsUi(fix, error) {
    if (error) {
      if (gpsValueEl) gpsValueEl.textContent = "Unavailable";
      if (gpsBadgeEl) {
        gpsBadgeEl.textContent = "Manual pin";
        gpsBadgeEl.className = "pill pill-err";
      }
      if (gpsHintEl) {
        gpsHintEl.textContent =
          error.code === error.PERMISSION_DENIED
            ? "Location denied. You can still capture photos or videos and place the pin in Review."
            : `GPS error: ${error.message}`;
      }
      return;
    }
    const acc = Math.round(fix.accuracy_m);
    if (gpsValueEl) gpsValueEl.textContent = `±${acc} m`;
    if (fix.accuracy_m <= 15) {
      if (gpsBadgeEl) {
        gpsBadgeEl.textContent = "Good";
        gpsBadgeEl.className = "pill pill-ok";
      }
      if (gpsHintEl) {
        gpsHintEl.textContent = `${fix.lat.toFixed(5)}, ${fix.lon.toFixed(5)} — ready to capture.`;
      }
    } else if (fix.accuracy_m <= 50) {
      if (gpsBadgeEl) {
        gpsBadgeEl.textContent = "Check pin";
        gpsBadgeEl.className = "pill pill-warn";
      }
      if (gpsHintEl) {
        gpsHintEl.textContent = "Moderate accuracy (15–50 m). Check the map pin in Review.";
      }
    } else {
      if (gpsBadgeEl) {
        gpsBadgeEl.textContent = "Pin required";
        gpsBadgeEl.className = "pill pill-err";
      }
      if (gpsHintEl) {
        gpsHintEl.textContent = "Accuracy worse than 50 m. Place the pin manually in Review.";
      }
    }
  }

  function startGps() {
    if (!("geolocation" in navigator)) {
      if (gpsValueEl) gpsValueEl.textContent = "Unsupported";
      if (gpsBadgeEl) {
        gpsBadgeEl.textContent = "Manual pin";
        gpsBadgeEl.className = "pill pill-err";
      }
      if (gpsHintEl) {
        gpsHintEl.textContent = "This browser does not expose GPS. Place the pin in Review.";
      }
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
      if (wakeValueEl) wakeValueEl.textContent = "Unsupported";
      if (wakeToggleBtn) wakeToggleBtn.disabled = true;
      if (wakeHintEl) {
        wakeHintEl.textContent = "Screen Wake Lock API is not available on this browser.";
      }
      return;
    }
    try {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeRequested = true;
      if (wakeValueEl) wakeValueEl.textContent = "Active";
      if (wakeToggleBtn) {
        wakeToggleBtn.textContent = "Release";
        wakeToggleBtn.setAttribute("aria-pressed", "true");
      }
      if (wakeHintEl) {
        wakeHintEl.textContent = "Screen will stay awake while processing or uploading frames.";
      }
      wakeLock.addEventListener("release", () => {
        wakeLock = null;
        if (!wakeRequested) {
          if (wakeValueEl) wakeValueEl.textContent = "Off";
          if (wakeToggleBtn) {
            wakeToggleBtn.textContent = "Test Lock";
            wakeToggleBtn.setAttribute("aria-pressed", "false");
          }
        } else {
          if (wakeValueEl) wakeValueEl.textContent = "Paused";
          if (wakeHintEl) {
            wakeHintEl.textContent = "Released in background; re-acquires when visible.";
          }
        }
      });
    } catch (error) {
      if (wakeValueEl) wakeValueEl.textContent = "Blocked";
      if (wakeHintEl) wakeHintEl.textContent = `Could not acquire Wake Lock: ${error.message}`;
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
    if (wakeValueEl) wakeValueEl.textContent = "Off";
    if (wakeToggleBtn) {
      wakeToggleBtn.textContent = "Test Lock";
      wakeToggleBtn.setAttribute("aria-pressed", "false");
    }
    if (wakeHintEl) {
      wakeHintEl.textContent =
        "Keeps the screen awake while extracting and uploading video frames.";
    }
  }

  function handleVisibilityChange() {
    if (document.visibilityState === "visible" && wakeRequested && !wakeLock) {
      requestWakeLock();
    }
  }

  function handleWakeToggle() {
    if (wakeLock || wakeRequested) releaseWakeLock();
    else requestWakeLock();
  }

  function buildGpsTrackSnapshot() {
    const gpsTrack = latestFix ? [...track] : [];
    if (latestFix && gpsTrack[gpsTrack.length - 1]?.t !== latestFix.t) {
      gpsTrack.push(latestFix);
    }
    return gpsTrack;
  }

  wakeToggleBtn?.addEventListener("click", handleWakeToggle);
  document.addEventListener("visibilitychange", handleVisibilityChange);

  if (!("wakeLock" in navigator)) {
    if (wakeValueEl) wakeValueEl.textContent = "Unsupported";
    if (wakeToggleBtn) wakeToggleBtn.disabled = true;
    if (wakeHintEl) {
      wakeHintEl.textContent = "Screen Wake Lock API is not supported on this browser.";
    }
  }

  startGps();

  return {
    getLatestFix: () => latestFix,
    buildGpsTrackSnapshot,
    requestWakeLock,
    releaseWakeLock,
    destroy() {
      stopGps();
      releaseWakeLock();
      wakeToggleBtn?.removeEventListener("click", handleWakeToggle);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    },
  };
}
