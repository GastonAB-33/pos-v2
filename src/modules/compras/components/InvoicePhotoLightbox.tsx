import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";

interface InvoicePhotoLightboxProps {
  photos: string[];
  initialIndex: number;
  onClose: () => void;
}

export const InvoicePhotoLightbox = ({
  photos,
  initialIndex,
  onClose,
}: InvoicePhotoLightboxProps) => {
  useBodyScrollLock(photos.length > 0);

  const [currentIndex, setCurrentIndex] = useState(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1))
  );
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  useEffect(() => {
    setScale(1);
    setRotation(0);
    setPosition({ x: 0, y: 0 });
  }, [currentIndex]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && photos.length > 1) {
        setCurrentIndex((prev) => (prev - 1 + photos.length) % photos.length);
      } else if (e.key === "ArrowRight" && photos.length > 1) {
        setCurrentIndex((prev) => (prev + 1) % photos.length);
      } else if (e.key === "+" || e.key === "=") {
        setScale((prev) => Math.min(4, Number((prev + 0.35).toFixed(2))));
      } else if (e.key === "-") {
        setScale((prev) => {
          const next = Math.max(0.5, Number((prev - 0.35).toFixed(2)));
          if (next <= 1) setPosition({ x: 0, y: 0 });
          return next;
        });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, photos.length]);

  if (!photos.length) return null;

  const activePhoto = photos[currentIndex] ?? photos[0];

  const handleZoomIn = () => {
    setScale((prev) => Math.min(4, Number((prev + 0.35).toFixed(2))));
  };

  const handleZoomOut = () => {
    setScale((prev) => {
      const next = Math.max(0.5, Number((prev - 0.35).toFixed(2)));
      if (next <= 1) setPosition({ x: 0, y: 0 });
      return next;
    });
  };

  const handleReset = () => {
    setScale(1);
    setRotation(0);
    setPosition({ x: 0, y: 0 });
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.deltaY < 0) {
      handleZoomIn();
    } else {
      handleZoomOut();
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (scale <= 1) return;
    e.preventDefault();
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || scale <= 1) return;
    setPosition({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-slate-950/95 backdrop-blur-sm select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Visor de fotografía de factura"
    >
      {/* Barra superior con controles de zoom y rotación */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-4 py-2.5 text-white">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <span>
            Foto {currentIndex + 1} de {photos.length}
          </span>
          <span className="hidden sm:inline text-slate-400 font-normal">
            • Rueda del mouse o botones para hacer zoom • Arrastrá para mover
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleZoomOut}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 transition cursor-pointer"
            title="Alejar (-)"
          >
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-8 px-2.5 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-xs font-mono font-bold text-slate-200 hover:bg-slate-700 transition cursor-pointer"
            title="Restablecer zoom (100%)"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 transition cursor-pointer"
            title="Acercar (+)"
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            onClick={() => setRotation((prev) => (prev + 90) % 360)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 transition cursor-pointer"
            title="Rotar 90°"
          >
            <RotateCw size={15} />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="ml-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-rose-600/90 text-white hover:bg-rose-500 transition cursor-pointer"
            title="Cerrar visor (Esc)"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Área central de imagen con zoom y paneo */}
      <div
        className={`relative flex-1 flex items-center justify-center overflow-hidden p-4 ${
          scale > 1 ? (isDragging ? "cursor-grabbing" : "cursor-grab") : "cursor-zoom-in"
        }`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onDoubleClick={() => {
          if (scale > 1) {
            handleReset();
          } else {
            setScale(2);
          }
        }}
      >
        {photos.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCurrentIndex((prev) => (prev - 1 + photos.length) % photos.length);
            }}
            className="absolute left-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/80 border border-slate-700 text-white hover:bg-slate-800 transition cursor-pointer"
            title="Foto anterior"
          >
            <ChevronLeft size={20} />
          </button>
        )}

        <img
          src={activePhoto}
          alt={`Factura adjunta ${currentIndex + 1}`}
          draggable={false}
          style={{
            transform: `translate(${position.x}px, ${position.y}px) scale(${scale}) rotate(${rotation}deg)`,
            transition: isDragging ? "none" : "transform 120ms ease-out",
          }}
          className="max-h-[82vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
        />

        {photos.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setCurrentIndex((prev) => (prev + 1) % photos.length);
            }}
            className="absolute right-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-slate-900/80 border border-slate-700 text-white hover:bg-slate-800 transition cursor-pointer"
            title="Siguiente foto"
          >
            <ChevronRight size={20} />
          </button>
        )}
      </div>
    </div>
  );
};
