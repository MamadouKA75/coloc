/**
 * Traitement de la photo preuve, 100 % côté client :
 *  1. vérifie que la photo vient d'être prise (anti-galerie) ;
 *  2. redimensionne (max 1600 px) en respectant l'orientation EXIF ;
 *  3. incruste un filigrane : tâche, colocataire, date et heure exactes ;
 *  4. compresse en JPEG (< ~600 Ko).
 */

export interface WatermarkInfo {
  memberName: string;
  taskTitle: string;
  takenAt: Date;
  /** 'contest' = photo de contestation (bandeau rouge, croix). */
  kind?: "proof" | "contest";
}

export interface ProcessedPhoto {
  blob: Blob;
  dataUrl: string;
  width: number;
  height: number;
  takenAt: Date;
}

const MAX_SIDE = 1600;
const TARGET_BYTES = 600 * 1024;
/** Une photo dont le fichier a plus de 3 minutes est considérée comme venant de la galerie. */
export const MAX_PHOTO_AGE_MS = 3 * 60 * 1000;

export class StalePhotoError extends Error {
  constructor() {
    super("Cette photo n'a pas été prise à l'instant. Utilise l'appareil photo.");
    this.name = "StalePhotoError";
  }
}

/**
 * Vérification anti-triche complémentaire à `capture="environment"` :
 * certains navigateurs (desktop, quelques Android) proposent quand même la galerie.
 * `lastModified` d'une photo prise en direct ≈ maintenant.
 */
export function assertFreshPhoto(file: File, now = Date.now()) {
  if (!file.type.startsWith("image/")) throw new Error("Le fichier n'est pas une image.");
  if (file.lastModified && now - file.lastModified > MAX_PHOTO_AGE_MS) throw new StalePhotoError();
}

async function loadImage(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* fallback ci-dessous (ex : HEIC non supporté par createImageBitmap) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Compression impossible"))), "image/jpeg", quality),
  );
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function formatStamp(d: Date) {
  const date = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(d);
  return { date, time };
}

export async function watermarkPhoto(file: Blob, info: WatermarkInfo): Promise<ProcessedPhoto> {
  const img = await loadImage(file);
  const srcW = "naturalWidth" in img ? img.naturalWidth : img.width;
  const srcH = "naturalHeight" in img ? img.naturalHeight : img.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(srcW, srcH));
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas non supporté");
  ctx.drawImage(img, 0, 0, w, h);
  if ("close" in img) img.close();

  // --- Bandeau du filigrane ---
  const unit = Math.max(w, h) / 100; // taille relative à l'image
  const pad = unit * 2.2;
  const titleSize = Math.round(unit * 3.2);
  const subSize = Math.round(unit * 2.4);
  const bandH = pad * 2 + titleSize + subSize * 1.5;

  const grad = ctx.createLinearGradient(0, h - bandH * 1.6, 0, h);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(0.35, "rgba(0,0,0,0.55)");
  grad.addColorStop(1, "rgba(0,0,0,0.8)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, h - bandH * 1.6, w, bandH * 1.6);

  const { date, time } = formatStamp(info.takenAt);
  ctx.textBaseline = "alphabetic";
  ctx.shadowColor = "rgba(0,0,0,0.6)";
  ctx.shadowBlur = unit * 0.6;

  ctx.fillStyle = "#ffffff";
  ctx.font = `700 ${titleSize}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
  const contest = info.kind === "contest";
  ctx.fillText(`${contest ? "✗ Contesté :" : "✓"} ${info.taskTitle} — ${info.memberName}`, pad, h - pad - subSize * 1.5, w - pad * 2);

  ctx.fillStyle = "#f6efe2";
  ctx.font = `500 ${subSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillText(`${date} · ${time}`, pad, h - pad, w - pad * 2);

  // Sceau en haut à droite (difficile à recadrer sans perdre le contexte)
  ctx.shadowBlur = 0;
  const badge = `${contest ? "CONTESTATION" : "COLOC"} • ${time}`;
  ctx.font = `700 ${subSize}px system-ui, sans-serif`;
  const bw = ctx.measureText(badge).width + pad;
  ctx.fillStyle = contest ? "rgba(207,58,43,0.92)" : "rgba(255,79,26,0.92)";
  ctx.beginPath();
  ctx.roundRect(w - bw - pad, pad, bw, subSize * 1.8, subSize * 0.9);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.fillText(badge, w - bw - pad + pad / 2, pad + subSize * 1.3);

  // --- Compression progressive ---
  let quality = 0.85;
  let blob = await canvasToBlob(canvas, quality);
  while (blob.size > TARGET_BYTES && quality > 0.45) {
    quality -= 0.1;
    blob = await canvasToBlob(canvas, quality);
  }

  return { blob, dataUrl: await blobToDataUrl(blob), width: w, height: h, takenAt: info.takenAt };
}
