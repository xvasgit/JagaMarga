// Reusable 960 px JPEG canvas compressor and image loading helpers.

export const TARGET_WIDTH = 960;
export const JPEG_QUALITY = 0.78;
export const MAX_BYTES = 3 * 1024 * 1024;

export function createJpegEncoder() {
  // Single reusable canvas prevents repeated mobile browser memory allocations.
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");

  return function encode(source, sourceWidth, sourceHeight) {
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
  };
}

export async function decodeImageBlob(blob) {
  const tempUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("Could not read image file"));
      img.src = tempUrl;
    });
    return img;
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

const REPORT_BOX_COLORS = {
  severe: "#dc2626",
  moderate: "#d97706",
  minor: "#2563eb",
};

// Draws confirmed pothole bounding boxes & numbered severity tags directly onto a photo
// so the JPEG saved or shared to a road authority clearly highlights every marked pothole.
export async function renderAnnotatedReportPhoto(imageUrl, spotsOnPhoto = []) {
  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error("Could not load photo for annotation"));
    img.src = imageUrl;
  });

  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  ctx.drawImage(img, 0, 0, w, h);

  const strokePx = Math.max(3, Math.round(Math.min(w, h) * 0.006));
  const fontSize = Math.max(14, Math.round(Math.min(w, h) * 0.028));
  ctx.font = `700 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textBaseline = "middle";

  for (const [idx, spot] of spotsOnPhoto.entries()) {
    const sev = spot.severity_final ?? spot.severity_ai ?? "moderate";
    const color = REPORT_BOX_COLORS[sev] ?? "#ea580c";
    const labelText = `#${idx + 1} ${sev[0].toUpperCase() + sev.slice(1)}`;

    for (const [boxIdx, item] of (spot.boxes ?? []).entries()) {
      const [bx, by, bw, bh] = item.box;
      const rx = bx * w;
      const ry = by * h;
      const rw = bw * w;
      const rh = bh * h;

      // White outer halo for legibility on dark asphalt & bright concrete
      ctx.lineWidth = strokePx + 3;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
      ctx.strokeRect(rx, ry, rw, rh);

      ctx.fillStyle = `${color}28`;
      ctx.fillRect(rx, ry, rw, rh);

      ctx.lineWidth = strokePx;
      ctx.strokeStyle = color;
      ctx.strokeRect(rx, ry, rw, rh);

      if (boxIdx === 0) {
        const padX = Math.round(fontSize * 0.45);
        const tagH = Math.round(fontSize * 1.45);
        const tagW = Math.ceil(ctx.measureText(labelText).width) + padX * 2;
        const tagX = Math.max(4, Math.min(w - tagW - 4, rx));
        const tagY = ry - tagH - 4 >= 4 ? ry - tagH - 4 : Math.min(h - tagH - 4, ry + 4);

        ctx.fillStyle = color;
        ctx.fillRect(tagX, tagY, tagW, tagH);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(labelText, tagX + padX, tagY + tagH / 2);
      }
    }
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("Failed to export marked report photo"));
        else resolve(blob);
      },
      "image/jpeg",
      0.9,
    );
  });
}
