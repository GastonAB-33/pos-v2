import { useRef, useState } from "react";
import { Camera, Loader2, Trash2, Upload, ZoomIn } from "lucide-react";
import { ModalCloseButton } from "@/components/ui/ModalCloseButton";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import type { Purchase, Supplier } from "@/types/entities";
import {
  optimizeAndUploadInvoicePhoto,
  parseInvoicePhotos,
  serializeInvoicePhotos,
} from "@/modules/compras/utils/invoice-photos";
import { r2StorageService, isR2MerchantAssetUrl } from "@/services/r2-storage.service";
import { InvoicePhotoLightbox } from "@/modules/compras/components/InvoicePhotoLightbox";

interface PurchasePhotosModalProps {
  open: boolean;
  purchase: Purchase | null;
  supplier: Supplier | null;
  canWrite: boolean;
  onClose: () => void;
  onUpdatePhotos: (purchaseId: string, nextPhotoUrl: string | null) => Promise<boolean>;
}

export const PurchasePhotosModal = ({
  open,
  purchase,
  supplier,
  canWrite,
  onClose,
  onUpdatePhotos,
}: PurchasePhotosModalProps) => {
  useBodyScrollLock(open);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  if (!open || !purchase) return null;

  const photos = parseInvoicePhotos(purchase.invoice_photo_url);

  const handleUploadFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    setIsProcessing(true);
    setError(null);
    try {
      const uploadedUrls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const url = await optimizeAndUploadInvoicePhoto(files[i]);
        uploadedUrls.push(url);
      }

      const combined = [...photos, ...uploadedUrls];
      const ok = await onUpdatePhotos(purchase.id, serializeInvoicePhotos(combined));
      if (!ok) {
        setError("No se pudieron guardar las fotos en la compra.");
      }
    } catch (err) {
      console.error("[PurchasePhotosModal] Error subiendo fotos:", err);
      setError("No se pudo procesar una o más imágenes. Intentá nuevamente.");
    } finally {
      setIsProcessing(false);
      event.target.value = "";
    }
  };

  const handleRemovePhoto = async (indexToRemove: number) => {
    const targetUrl = photos[indexToRemove];
    const updated = photos.filter((_, idx) => idx !== indexToRemove);
    setIsProcessing(true);
    setError(null);
    try {
      const ok = await onUpdatePhotos(purchase.id, serializeInvoicePhotos(updated));
      if (ok && targetUrl && isR2MerchantAssetUrl(targetUrl)) {
        void r2StorageService.deleteMerchantImage(targetUrl);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs animate-in fade-in duration-150"
        role="dialog"
        aria-modal="true"
      >
        <div className="w-full max-w-2xl rounded-2xl sm:rounded-3xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 overflow-hidden flex flex-col max-h-[90vh]">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 border border-blue-200 dark:bg-blue-950/60 dark:text-blue-400 dark:border-blue-800/70">
                <Camera size={20} />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Fotos de Factura ({photos.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {purchase.purchase_number}
                  {supplier ? ` • ${supplier.name}` : ""}
                  {purchase.document_number ? ` • Comp. ${purchase.document_number}` : ""}
                </p>
              </div>
            </div>
            <ModalCloseButton onClick={onClose} />
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {canWrite && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-blue-300 dark:border-blue-800/80 bg-blue-50/50 dark:bg-blue-950/20 p-3.5">
                <div className="text-xs text-slate-700 dark:text-slate-300">
                  <strong className="block text-slate-900 dark:text-slate-100">
                    Adjuntar o sacar foto del comprobante
                  </strong>
                  <span>Se optimiza automáticamente en WebP sin perder nitidez.</span>
                </div>

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleUploadFiles}
                  className="hidden"
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleUploadFiles}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={isProcessing}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition cursor-pointer disabled:opacity-50"
                  >
                    {isProcessing ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>Procesando...</span>
                      </>
                    ) : (
                      <>
                        <Camera size={14} />
                        <span>Sacar foto</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    disabled={isProcessing}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 shadow-2xs transition cursor-pointer disabled:opacity-50"
                  >
                    <Upload size={14} />
                    <span>Galería</span>
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
                {error}
              </div>
            )}

            {photos.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Camera className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                  Esta compra todavía no tiene fotos adjuntas
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Podés subir la foto del comprobante en cualquier momento, incluso después de confirmarla.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {photos.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="group relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 aspect-[3/4]"
                  >
                    <img
                      src={url}
                      alt={`Factura ${idx + 1}`}
                      onClick={() => setLightboxIndex(idx)}
                      className="h-full w-full object-cover cursor-zoom-in transition group-hover:scale-105"
                    />
                    <button
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-slate-900/80 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs hover:bg-slate-900 transition cursor-pointer"
                    >
                      <ZoomIn size={12} />
                      <span>Zoom</span>
                    </button>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => void handleRemovePhoto(idx)}
                        disabled={isProcessing}
                        className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-full bg-rose-600/90 text-white shadow-md hover:bg-rose-500 transition cursor-pointer"
                        title="Quitar foto"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex justify-end border-t border-slate-200/80 px-5 py-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>

      {lightboxIndex !== null && photos.length > 0 && (
        <InvoicePhotoLightbox
          photos={photos}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </>
  );
};
