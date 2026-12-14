import type { MessageImage } from '../shared/types';

/** Long edge cap: covers the common vision-model limits without wasting tokens. */
const MAX_EDGE = 1568;
const QUALITY = 0.82;
const MIN_QUALITY = 0.55;
/** A bit over 400 KB of base64 keeps storage and messaging cheap. */
const MAX_DATA_URL = 560_000;
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

interface LoadedBitmap {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function loadBitmap(file: File): Promise<LoadedBitmap> {
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
  } catch {
    // Formats createImageBitmap refuses (some SVGs) still decode through <img>.
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.src = url;
    await image.decode();
    return {
      source: image,
      width: image.naturalWidth || image.width,
      height: image.naturalHeight || image.height,
      release: () => URL.revokeObjectURL(url),
    };
  }
}

/**
 * Turns a picked/pasted/dropped file into a small JPEG data URL.
 * Images are re-encoded instead of stored as-is: a 4 MB screenshot would
 * otherwise blow the storage quota in two messages.
 */
export async function prepareImage(file: File): Promise<MessageImage> {
  if (!file.type.startsWith('image/')) throw new Error('只能添加图片文件');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('这张图片太大了（超过 20MB）');

  const { source, width: sourceWidth, height: sourceHeight, release } = await loadBitmap(file);

  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * scale));
    const height = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法处理这张图片');

    // JPEG has no alpha; white is the least surprising backdrop.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(source, 0, 0, width, height);

    let quality = QUALITY;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > MAX_DATA_URL && quality > MIN_QUALITY) {
      quality = Math.round((quality - 0.08) * 100) / 100;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    return {
      id: crypto.randomUUID(),
      dataUrl,
      name: file.name || undefined,
      width,
      height,
      size: dataUrl.length,
    };
  } finally {
    release();
  }
}

export function formatImageSize(size: number): string {
  return size > 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.round(size / 1024)} KB`;
}