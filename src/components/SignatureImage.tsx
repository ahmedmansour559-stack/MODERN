import React, { useEffect, useState } from 'react';

interface SignatureImageProps {
  src: string;
  alt: string;
  className?: string;
}

const BLUE_INK = { r: 29, g: 78, b: 216 }; // #1d4ed8 official ballpoint blue

/**
 * Renders a signature PNG in crisp official blue ink (#1d4ed8).
 * New signatures are already drawn in blue; this also tints previously
 * saved dark/black signatures onto a clean white background so every
 * displayed and printed PDF signature appears uniformly blue.
 */
export const SignatureImage: React.FC<SignatureImageProps> = ({
  src,
  alt,
  className,
}) => {
  const [renderedSrc, setRenderedSrc] = useState(src);

  useEffect(() => {
    setRenderedSrc(src);
    if (!src || !src.startsWith('data:image/')) return;

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) return;

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0);

        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;

        let needsTint = false;
        let hasBlue = false;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          // Check non-white pixels
          if (r < 235 || g < 235 || b < 235) {
            if (b - r > 45 && b > 120) {
              hasBlue = true;
              break;
            }
            if (Math.abs(r - b) < 35 && r < 180) {
              needsTint = true;
            }
          }
        }

        if (hasBlue || !needsTint) {
          return;
        }

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          // Blend grayscale darkness smoothly into white -> #1d4ed8
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          const ink = Math.max(0, Math.min(1, 1 - lum));
          data[i] = Math.round(255 - ink * (255 - BLUE_INK.r));
          data[i + 1] = Math.round(255 - ink * (255 - BLUE_INK.g));
          data[i + 2] = Math.round(255 - ink * (255 - BLUE_INK.b));
          data[i + 3] = 255;
        }

        ctx.putImageData(imageData, 0, 0);
        const out = canvas.toDataURL('image/png');
        if (!cancelled) setRenderedSrc(out);
      } catch {
        // Keep original src if canvas processing fails
      }
    };
    img.src = src;

    return () => {
      cancelled = true;
    };
  }, [src]);

  return <img src={renderedSrc} alt={alt} className={className} />;
};

interface ElectronicSignatureGraphicProps {
  src?: string;
  signerName: string;
  subtitle?: string;
  align?: 'start' | 'center' | 'end';
  compact?: boolean;
}

/**
 * Renders either the user's drawn approved signature PNG (tinted official blue)
 * or an authentic official blue-ink electronic signature flourish with verified label
 * whenever Electronic Signature is enabled on print templates.
 */
export const ElectronicSignatureGraphic: React.FC<ElectronicSignatureGraphicProps> = ({
  src,
  signerName,
  subtitle = 'توقيع إلكتروني معتمد',
  align = 'end',
  compact = false,
}) => {
  const justifyCls =
    align === 'center'
      ? 'justify-center text-center'
      : align === 'start'
        ? 'justify-start text-start'
        : 'justify-end text-end';

  return (
    <div className={`space-y-0.5 ${align === 'center' ? 'text-center' : align === 'start' ? 'text-start' : 'text-end'}`}>
      <div
        className={`${
          compact ? 'min-h-[44px]' : 'min-h-[62px]'
        } border-b border-slate-400 px-2 py-0.5 flex items-end ${justifyCls}`}
      >
        {src ? (
          <SignatureImage
            src={src}
            alt={`توقيع ${signerName}`}
            className={`block ${compact ? 'h-11' : 'h-15'} w-auto max-w-full object-contain`}
          />
        ) : (
          <div className="inline-flex flex-col items-center">
            <svg
              viewBox="0 0 180 46"
              className={compact ? 'h-9 w-32 text-blue-700' : 'h-11 w-40 text-blue-700'}
              fill="none"
              aria-label={`توقيع إلكتروني ${signerName}`}
            >
              <path
                d="M14 32 C26 10, 40 8, 46 28 C52 16, 66 12, 74 26 C84 14, 98 18, 108 24 C122 14, 144 10, 166 20"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M28 38 C64 33, 118 31, 158 35"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                opacity="0.7"
              />
            </svg>
          </div>
        )}
      </div>
      <p className="text-[11px] font-bold text-slate-900">{signerName}</p>
      <p className="text-[9.5px] font-semibold text-blue-700">{subtitle}</p>
    </div>
  );
};

