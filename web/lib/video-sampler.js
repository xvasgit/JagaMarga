// Client-side video metadata loader & 2 fps JPEG frame sampler (max 90 s / 180 frames)
// with batched upload for Record Trip mode.

export const VIDEO_STEP_SECONDS = 0.5; // 2 fps
export const VIDEO_MAX_SECONDS = 90;
export const VIDEO_MAX_FRAMES = 180;
const UPLOAD_BATCH_SIZE = 10;

export function loadVideoElement(videoEl, url) {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      videoEl.removeEventListener("loadeddata", onLoaded);
      videoEl.removeEventListener("error", onError);
    };
    const onLoaded = () => {
      cleanup();
      resolve({
        duration: videoEl.duration,
        width: videoEl.videoWidth,
        height: videoEl.videoHeight,
      });
    };
    const onError = () => {
      cleanup();
      reject(new Error("Could not read this video file. Try MP4 or WebM."));
    };
    videoEl.addEventListener("loadeddata", onLoaded);
    videoEl.addEventListener("error", onError);
    videoEl.src = url;
    videoEl.load();
  });
}

function seekVideo(videoEl, timeSec) {
  return new Promise((resolve) => {
    if (Math.abs(videoEl.currentTime - timeSec) < 0.01 && videoEl.readyState >= 2) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      videoEl.removeEventListener("seeked", finish);
      videoEl.removeEventListener("error", finish);
      resolve();
    };
    const timer = setTimeout(finish, 2500);
    videoEl.addEventListener("seeked", finish, { once: true });
    videoEl.addEventListener("error", finish, { once: true });
    try {
      videoEl.currentTime = timeSec;
    } catch {
      finish();
    }
  });
}

export async function sampleAndUploadVideoFrames({
  file,
  tripId,
  startEpochMs,
  encodeToJpeg960,
  uploadBatch,
  isCancelled,
  onProgress,
}) {
  const decoder = document.createElement("video");
  decoder.muted = true;
  decoder.playsInline = true;
  decoder.preload = "auto";

  const decoderUrl = URL.createObjectURL(file);
  try {
    const meta = await loadVideoElement(decoder, decoderUrl);
    if (isCancelled?.()) return 0;

    const hasFinite = Number.isFinite(meta.duration) && meta.duration > 0;
    const safeDuration = hasFinite ? Math.min(meta.duration, VIDEO_MAX_SECONDS) : null;
    const totalTarget =
      safeDuration != null
        ? Math.min(
            VIDEO_MAX_FRAMES,
            Math.max(1, Math.floor(safeDuration / VIDEO_STEP_SECONDS) + 1),
          )
        : VIDEO_MAX_FRAMES;

    let batch = [];
    let extracted = 0;
    let uploaded = 0;
    let prevActualTime = -1;

    for (let i = 0; i < totalTarget; i += 1) {
      if (isCancelled?.()) return uploaded;
      const targetSec =
        safeDuration != null
          ? Math.max(0, Math.min(safeDuration - 0.04, i * VIDEO_STEP_SECONDS))
          : i * VIDEO_STEP_SECONDS;

      await seekVideo(decoder, targetSec);
      if (isCancelled?.()) return uploaded;

      if (
        safeDuration == null &&
        i > 0 &&
        (decoder.ended || decoder.currentTime < prevActualTime + 0.05)
      ) {
        break;
      }
      prevActualTime = decoder.currentTime;

      const { blob } = await encodeToJpeg960(decoder, decoder.videoWidth, decoder.videoHeight);
      extracted += 1;
      batch.push({ blob, takenAt: startEpochMs + Math.round(targetSec * 1000) });

      onProgress?.({ extracted, uploaded, totalTarget: safeDuration != null ? totalTarget : null });

      if (batch.length >= UPLOAD_BATCH_SIZE) {
        await uploadBatch(tripId, batch);
        uploaded += batch.length;
        batch = [];
      }
    }

    if (batch.length > 0 && !isCancelled?.()) {
      await uploadBatch(tripId, batch);
      uploaded += batch.length;
    }

    return uploaded;
  } finally {
    URL.revokeObjectURL(decoderUrl);
    decoder.removeAttribute("src");
    decoder.load();
  }
}
