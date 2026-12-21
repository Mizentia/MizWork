import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  AlertTriangle,
  Camera,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  SwitchCamera,
  X,
} from 'lucide-react';
import { useT } from '../i18n/translations';

interface QRScannerModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  onScan: (decodedText: string) => void;
  onClose: () => void;
}

export function QRScannerModal({
  open,
  title,
  subtitle,
  onScan,
  onClose,
}: QRScannerModalProps) {
  const { language } = useT();
  const isBn = language === 'bn';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const detectedRef = useRef(false);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecoded = useCallback(
    (value: string) => {
      if (detectedRef.current) return;
      const trimmed = value.trim();
      if (!trimmed) return;
      detectedRef.current = true;
      stopCamera();
      onScan(trimmed);
    },
    [onScan, stopCamera]
  );

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopCamera();
      detectedRef.current = false;
      setStatus('starting');
      setErrorMsg(null);
      setImageError(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setStatus('error');
        setErrorMsg(
          isBn
            ? 'এই ব্রাউজারে ক্যামেরা অ্যাক্সেস পাওয়া যায়নি (HTTPS বা localhost প্রয়োজন)। নিচে থেকে QR ছবি আপলোড করে স্ক্যান করতে পারেন।'
            : 'Camera access is unavailable in this browser context (requires HTTPS or localhost). You can still scan a QR image below.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          // Fallback to any available camera if requested facingMode fails
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) {
          stopCamera();
          return;
        }
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play();
        setStatus('scanning');

        let lastTick = 0;
        const scanLoop = (ts: number) => {
          if (detectedRef.current || !streamRef.current) return;
          if (ts - lastTick >= 130) {
            lastTick = ts;
            const v = videoRef.current;
            const c = canvasRef.current;
            if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
              const targetW = Math.min(v.videoWidth, 720);
              const scale = targetW / v.videoWidth;
              const targetH = Math.round(v.videoHeight * scale);
              if (c.width !== targetW || c.height !== targetH) {
                c.width = targetW;
                c.height = targetH;
              }
              const ctx = c.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, targetW, targetH);
                const imgData = ctx.getImageData(0, 0, targetW, targetH);
                const result = jsQR(imgData.data, targetW, targetH, {
                  inversionAttempts: 'attemptBoth',
                });
                if (result?.data) {
                  handleDecoded(result.data);
                  return;
                }
              }
            }
          }
          rafRef.current = requestAnimationFrame(scanLoop);
        };

        rafRef.current = requestAnimationFrame(scanLoop);
      } catch (err) {
        stopCamera();
        setStatus('error');
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setErrorMsg(
            isBn
              ? 'ক্যামেরার অনুমতি দেওয়া হয়নি। ব্রাউজার সেটিংস থেকে ক্যামেরা Allow করুন অথবা নিচে থেকে QR ছবি নির্বাচন করুন।'
              : 'Camera permission was denied. Allow camera access in your browser or upload a QR image below.'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setErrorMsg(
            isBn
              ? 'এই ডিভাইসে কোনো ক্যামেরা পাওয়া যায়নি। অন্য ডিভাইসের ক্যামেরা দিয়ে স্ক্যান করুন অথবা QR ছবি আপলোড করুন।'
              : 'No camera was found on this device. Scan from your other device or upload a QR image below.'
          );
        } else {
          setErrorMsg(
            isBn
              ? 'ক্যামেরা চালু করা যায়নি। আবার চেষ্টা করুন অথবা QR ছবি আপলোড করুন।'
              : 'Could not start camera. Try again or upload a QR image below.'
          );
        }
      }
    },
    [handleDecoded, isBn, stopCamera]
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    void startCamera(facingMode);
    return () => {
      stopCamera();
    };
  }, [open, facingMode, startCamera, stopCamera]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        stopCamera();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [open, onClose, stopCamera]);

  const handleImageUpload = async (file: File | null) => {
    if (!file) return;
    setImageError(null);
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load image'));
        img.src = url;
      });
      URL.revokeObjectURL(url);

      const canvas = document.createElement('canvas');
      const maxDim = 1400;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const result = jsQR(imgData.data, canvas.width, canvas.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (result?.data) {
        handleDecoded(result.data);
      } else {
        setImageError(
          isBn
            ? 'এই ছবিতে কোনো স্পষ্ট QR কোড পাওয়া যায়নি। আরেকটি পরিষ্কার ছবি দিন।'
            : 'No readable QR code found in this image. Please try a clearer image.'
        );
      }
    } catch {
      setImageError(
        isBn ? 'ছবিটি পড়া যায়নি।' : 'Failed to decode the selected image.'
      );
    }
  };

  if (!open) return null;

  return (
    <div
      onClick={() => {
        stopCamera();
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Scan QR Code'}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-xs sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Camera className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h4 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                {title || (isBn ? 'QR কোড স্ক্যান করুন' : 'Scan QR Code')}
              </h4>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {subtitle ||
                  (isBn
                    ? 'অন্য ডিভাইসের স্ক্রিনে দেখানো QR কোডের দিকে ক্যামেরা ধরুন'
                    : 'Point your camera at the QR code shown on your other device')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close scanner"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Camera Viewport */}
        <div className="relative aspect-square w-full overflow-hidden bg-slate-950">
          <video
            ref={videoRef}
            muted
            playsInline
            className={`h-full w-full object-cover ${status === 'scanning' ? 'opacity-100' : 'opacity-0'}`}
          />
          <canvas ref={canvasRef} className="hidden" />

          {status === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-300">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
              <span>{isBn ? 'ক্যামেরা চালু হচ্ছে...' : 'Starting camera...'}</span>
            </div>
          )}

          {status === 'scanning' && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="relative h-56 w-56 rounded-2xl border-2 border-white/35 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]">
                <span className="absolute -top-0.5 -left-0.5 h-6 w-6 rounded-tl-xl border-t-4 border-l-4 border-indigo-400" />
                <span className="absolute -top-0.5 -right-0.5 h-6 w-6 rounded-tr-xl border-t-4 border-r-4 border-indigo-400" />
                <span className="absolute -bottom-0.5 -left-0.5 h-6 w-6 rounded-bl-xl border-b-4 border-l-4 border-indigo-400" />
                <span className="absolute -bottom-0.5 -right-0.5 h-6 w-6 rounded-br-xl border-b-4 border-r-4 border-indigo-400" />
                <div className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 animate-pulse bg-indigo-400/90 shadow-[0_0_10px_#818cf8]" />
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <p className="text-xs leading-relaxed text-slate-200">{errorMsg}</p>
              <button
                type="button"
                onClick={() => void startCamera(facingMode)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {isBn ? 'আবার চেষ্টা করুন' : 'Retry Camera'}
              </button>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="space-y-2 border-t border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/90">
          {imageError && (
            <p className="text-xs font-semibold text-rose-600 dark:text-rose-400">{imageError}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <SwitchCamera className="h-3.5 w-3.5" />
              {isBn ? 'ক্যামেরা বদলান' : 'Flip Camera'}
            </button>

            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  void handleImageUpload(file);
                  e.currentTarget.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {isBn ? 'ছবি থেকে QR স্ক্যান' : 'Scan QR Image'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
