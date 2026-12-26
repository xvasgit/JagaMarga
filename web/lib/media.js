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
