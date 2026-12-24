import { useEffect, useRef, useState } from 'react';
import { Alert, Modal } from './ui';

interface Detector { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> }
declare global {
  interface Window { BarcodeDetector?: new (opts?: { formats: string[] }) => Detector }
}

export const scannerSupported = () => typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;

/** Optional camera barcode scanner using the browser's built-in BarcodeDetector (Chrome/Android, Safari 17+). */
export default function Scanner({ open, onClose, onCode }: { open: boolean; onClose: () => void; onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new window.BarcodeDetector!({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] });
        while (!stop) {
          const codes = await detector.detect(video.current).catch(() => []);
          if (codes[0]?.rawValue) {
            onCode(codes[0].rawValue);
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch {
        setError('Camera is not available. Please allow camera access or type the barcode instead.');
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, onCode]);

  return (
    <Modal open={open} onClose={onClose} title="Scan barcode">
      {error ? <Alert tone="warning">{error}</Alert> : (
        <div className="space-y-2">
          <video ref={video} className="aspect-[4/3] w-full rounded-xl bg-black object-cover" muted playsInline />
          <p className="text-center text-sm text-muted">Point the camera at the product barcode.</p>
        </div>
      )}
    </Modal>
  );
}
