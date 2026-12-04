import { compressImageFile } from "@/utils/image-compression";
import { r2StorageService } from "@/services/r2-storage.service";

/**
 * Utilidades para serializar, deserializar y optimizar múltiples fotos de factura en compras.
 * Permite almacenar 1 o más fotografías en el campo invoice_photo_url manteniendo
 * 100% de compatibilidad hacia atrás con registros que contengan una sola URL.
 */

export const parseInvoicePhotos = (raw?: string | null): string[] => {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.filter(
          (item): item is string => typeof item === "string" && Boolean(item.trim())
        );
      }
    } catch {
      // Si falla JSON.parse, tratar como string único
    }
  }
  return [trimmed];
};

export const serializeInvoicePhotos = (photos: string[]): string | null => {
  const clean = photos.filter((p) => Boolean(p && p.trim()));
  if (clean.length === 0) return null;
  if (clean.length === 1) return clean[0];
  return JSON.stringify(clean);
};

const dataUrlToBlob = (dataUrl: string): Blob | null => {
  try {
    const [header, base64] = dataUrl.split(",");
    if (!header || !base64) return null;
    const mimeMatch = header.match(/data:([^;]+);base64/i);
    const mimeType = mimeMatch?.[1] || "image/webp";
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
};

/**
 * Optimiza una foto de factura en WebP (1800px máx, calidad 0.78 para conservar nitidez
 * de números y renglones con ~90-180 KB de peso) y la sube a Cloudflare R2 ("comprobantes").
 * Si R2 no está disponible o falla la red, devuelve la dataUrl comprimida como respaldo.
 */
export const optimizeAndUploadInvoicePhoto = async (file: File): Promise<string> => {
  const compressedDataUrl = await compressImageFile(file, {
    maxDimension: 1800,
    quality: 0.78,
    mimeType: "image/webp",
  });

  const blob = dataUrlToBlob(compressedDataUrl);
  if (blob) {
    const r2Url = await r2StorageService.uploadImage(
      "comprobantes",
      blob,
      blob.type || "image/webp"
    );
    if (r2Url) {
      return r2Url;
    }
  }

  return compressedDataUrl;
};
