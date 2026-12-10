/**
 * Loads any browser-supported image file (JPG, PNG, WEBP, SVG) into an HTMLImageElement.
 * Unlike createImageBitmap(), this works reliably for SVG files and mobile photos.
 */
export function loadFileAsImage(file: File | Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file.'));
    };
    img.src = url;
  });
}

/**
 * Draws a File/Blob onto an HTML5 Canvas with a solid white background and optional
 * quiet-zone padding so transparent PNGs and SVGs never render black-on-black.
 */
export async function drawFileToWhiteCanvas(
  file: File | Blob,
  opts?: { minWidth?: number; maxWidth?: number; padding?: number }
): Promise<HTMLCanvasElement> {
  const img = await loadFileAsImage(file);
  const rawW = img.naturalWidth || img.width || 1000;
  const rawH = img.naturalHeight || img.height || 400;
  const minWidth = opts?.minWidth ?? 1000;
  const maxWidth = opts?.maxWidth ?? 2000;
  const padding = opts?.padding ?? 0;

  const scale =
    rawW < minWidth
      ? Math.min(3, minWidth / Math.max(1, rawW))
      : rawW > maxWidth
        ? maxWidth / rawW
        : 1;

  const drawW = Math.max(1, Math.round(rawW * scale));
  const drawH = Math.max(1, Math.round(rawH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = drawW + padding * 2;
  canvas.height = drawH + padding * 2;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, padding, padding, drawW, drawH);

  return canvas;
}

/**
 * Rotates an uploaded image File/Blob 90 degrees clockwise and returns a PNG File.
 */
export async function rotateImageFile90(file: File | Blob): Promise<File> {
  const img = await loadFileAsImage(file);
  const w = img.naturalWidth || img.width || 1000;
  const h = img.naturalHeight || img.height || 1000;
  const canvas = document.createElement('canvas');
  canvas.width = h;
  canvas.height = w;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Rotate failed'))), 'image/png')
  );
  return new File([blob], 'rotated-label.png', { type: 'image/png' });
}
