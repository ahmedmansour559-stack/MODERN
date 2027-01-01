import React, { useEffect, useState } from 'react';

interface CompanyStampProps {
  size?: 'sm' | 'md' | 'lg' | number;
  className?: string;
}

const STAMP_INK = '#0C2F7A';
const STAMP_INK_DEEP = '#071E54';
const STAMP_INK_SOFT = 'rgba(12, 47, 122, 0.025)';
const STAMP_INK_BAND = 'rgba(12, 47, 122, 0.032)';

let cachedStampDataUrl: string | null = null;
let cachedWithFontsLoaded = false;

function drawEightPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  color: string,
) {
  ctx.save();
  ctx.beginPath();
  const points = 8;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawCurvedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  radius: number,
  position: 'top' | 'bottom',
  letterSpacingPx: number,
) {
  const chars = Array.from(text);
  const widths = chars.map((ch) => ctx.measureText(ch).width + letterSpacingPx);
  const totalWidth = widths.reduce((sum, w) => sum + w, 0) - letterSpacingPx;
  const totalAngle = totalWidth / radius;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (position === 'top') {
    let currentAngle = -Math.PI / 2 - totalAngle / 2;
    for (let i = 0; i < chars.length; i++) {
      const charAngle = widths[i] / radius;
      const midAngle = currentAngle + charAngle / 2;
      ctx.save();
      ctx.translate(cx + Math.cos(midAngle) * radius, cy + Math.sin(midAngle) * radius);
      ctx.rotate(midAngle + Math.PI / 2);
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
      currentAngle += charAngle;
    }
  } else {
    // Bottom arc reads cleanly left-to-right
    let currentAngle = Math.PI / 2 + totalAngle / 2;
    for (let i = 0; i < chars.length; i++) {
      const charAngle = widths[i] / radius;
      const midAngle = currentAngle - charAngle / 2;
      ctx.save();
      ctx.translate(cx + Math.cos(midAngle) * radius, cy + Math.sin(midAngle) * radius);
      ctx.rotate(midAngle - Math.PI / 2);
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
      currentAngle -= charAngle;
    }
  }

  ctx.restore();
}

function renderOfficialStampDataUrl(): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const dim = 840;
  canvas.width = dim;
  canvas.height = dim;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const cx = dim / 2;
  const cy = dim / 2;

  ctx.clearRect(0, 0, dim, dim);

  // Subtle authentic rubber-stamp angle (-4.5 deg) baked cleanly into the high-DPI raster
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-4.5 * Math.PI) / 180);
  ctx.translate(-cx, -cy);

  // 1. Subtle paper-tint backing inside seal perimeter
  ctx.beginPath();
  ctx.arc(cx, cy, 396, 0, Math.PI * 2);
  ctx.fillStyle = STAMP_INK_SOFT;
  ctx.fill();

  // 2. Outer Heavy Ring + Precision Fine Guard Ring
  ctx.beginPath();
  ctx.arc(cx, cy, 396, 0, Math.PI * 2);
  ctx.lineWidth = 13;
  ctx.strokeStyle = STAMP_INK;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 376, 0, Math.PI * 2);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = STAMP_INK;
  ctx.stroke();

  // 3. Outer Beaded Security Ring (72 crisp micro-dots)
  const dotCount = 72;
  ctx.fillStyle = STAMP_INK;
  for (let i = 0; i < dotCount; i++) {
    const a = (i * Math.PI * 2) / dotCount;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * 362, cy + Math.sin(a) * 362, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // 4. Curved English Text along Top & Bottom Arcs (high-contrast crisp lettering)
  ctx.fillStyle = STAMP_INK_DEEP;
  ctx.font = '800 34px "IBM Plex Sans Arabic", "Segoe UI", Arial, sans-serif';
  drawCurvedText(ctx, 'MODERN TECHNOLOGY CENTER', cx, cy, 314, 'top', 4);

  ctx.font = '800 30px "IBM Plex Sans Arabic", "Segoe UI", Arial, sans-serif';
  drawCurvedText(ctx, 'SALALAH • SULTANATE OF OMAN', cx, cy, 314, 'bottom', 3.6);

  // 5. Left & Right 8-Point Geometric Stars at 9 o'clock & 3 o'clock
  drawEightPointStar(ctx, cx - 314, cy, 17, 7.5, STAMP_INK);
  drawEightPointStar(ctx, cx + 314, cy, 17, 7.5, STAMP_INK);

  // 6. Inner Double Concentric Medallion Rings
  ctx.beginPath();
  ctx.arc(cx, cy, 262, 0, Math.PI * 2);
  ctx.lineWidth = 6.5;
  ctx.strokeStyle = STAMP_INK;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 247, 0, Math.PI * 2);
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = STAMP_INK;
  ctx.stroke();

  // 7. Subtle Highlight Band for Central Arabic Identity (clipped inside inner circle)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 244, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = STAMP_INK_BAND;
  ctx.fillRect(cx - 244, cy - 102, 488, 172);

  // Top & Bottom Double Horizontal Rules framing Arabic brand
  ctx.strokeStyle = STAMP_INK;
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(cx - 244, cy - 102);
  ctx.lineTo(cx + 244, cy - 102);
  ctx.moveTo(cx - 244, cy + 70);
  ctx.lineTo(cx + 244, cy + 70);
  ctx.stroke();

  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(cx - 244, cy - 93);
  ctx.lineTo(cx + 244, cy - 93);
  ctx.moveTo(cx - 244, cy + 61);
  ctx.lineTo(cx + 244, cy + 61);
  ctx.stroke();

  ctx.restore();

  // 8. Center Medallion Crisp Typography (high contrast & bolder legibility)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Top Monogram Emblem inside Inner Circle
  ctx.fillStyle = STAMP_INK_DEEP;
  ctx.font = '800 34px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText('MTC', cx, cy - 156);
  drawEightPointStar(ctx, cx - 68, cy - 157, 9, 4, STAMP_INK);
  drawEightPointStar(ctx, cx + 68, cy - 157, 9, 4, STAMP_INK);

  // Small official label under MTC
  ctx.font = '700 21px "IBM Plex Sans Arabic", "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = STAMP_INK_DEEP;
  ctx.fillText('ختم رسمي معتمد', cx, cy - 122);

  // Primary Bold Arabic Center Name (100% horizontal & natively shaped)
  ctx.direction = 'rtl';
  ctx.fillStyle = STAMP_INK_DEEP;
  ctx.font = '800 52px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  ctx.fillText('مركز التقنية الحديثة', cx, cy - 38, 444);

  // Arabic Location Subtitle
  ctx.fillStyle = STAMP_INK_DEEP;
  ctx.font = '700 34px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  ctx.fillText('صلالة — سلطنة عُمان', cx, cy + 22, 422);

  // Commercial Registration Number (Bilingual)
  ctx.direction = 'ltr';
  ctx.fillStyle = STAMP_INK_DEEP;
  ctx.font = '800 31px "IBM Plex Mono", ui-monospace, monospace';
  ctx.fillText('C.R: 1464308', cx, cy + 114, 385);

  // Arabic CR + Phone Footer inside Inner Circle
  ctx.direction = 'rtl';
  ctx.fillStyle = STAMP_INK_DEEP;
  ctx.font = '700 25px "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif';
  ctx.fillText('س.ت 1464308 · 99500475', cx, cy + 162, 345);

  ctx.restore();

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

export function getOfficialStampDataUrl(): string | null {
  if (cachedStampDataUrl) return cachedStampDataUrl;
  const url = renderOfficialStampDataUrl();
  if (url) cachedStampDataUrl = url;
  return url;
}

export const CompanyStamp: React.FC<CompanyStampProps> = ({ size = 'md', className = '' }) => {
  const [stampUrl, setStampUrl] = useState<string | null>(() => cachedStampDataUrl);

  useEffect(() => {
    let active = true;

    const generate = (markFontsLoaded: boolean) => {
      const url = renderOfficialStampDataUrl();
      if (!url) return;
      cachedStampDataUrl = url;
      if (markFontsLoaded) cachedWithFontsLoaded = true;
      if (active) setStampUrl(url);
    };

    if (!cachedStampDataUrl) {
      generate(false);
    }

    if (!cachedWithFontsLoaded && typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.ready
        .then(() => {
          if (active) generate(true);
        })
        .catch(() => {
          // Keep initial render if fonts API fails
        });
    }

    return () => {
      active = false;
    };
  }, []);

  // Reduced by 7% for cleaner document proportions with sharper internal text;
  // explicit numeric sizes (e.g. A5 / compact Sales Invoice) are respected down to 68px
  const pixelSize =
    typeof size === 'number'
      ? Math.max(68, Math.min(205, Math.round(size)))
      : size === 'sm'
        ? 126
        : size === 'lg'
          ? 171
          : 151;

  if (!stampUrl) {
    return (
      <div
        dir="rtl"
        aria-label="الختم الإلكتروني الرسمي لمركز التقنية الحديثة - صلالة"
        style={{ width: pixelSize, height: pixelSize }}
        className={`inline-flex shrink-0 select-none pointer-events-none items-center justify-center rounded-full border-[3.5px] border-[#153D8F] bg-blue-50/20 p-1.5 text-center ${className}`}
      >
        <div className="flex h-full w-full flex-col items-center justify-center rounded-full border border-[#153D8F] px-2">
          <span className="text-[11px] font-black text-[#0F2E70]">مركز التقنية الحديثة</span>
          <span className="text-[9px] font-bold text-[#153D8F]">صلالة — سلطنة عُمان</span>
          <span dir="ltr" className="mt-1 font-mono text-[9px] font-bold text-[#0F2E70]">
            C.R: 1464308
          </span>
        </div>
      </div>
    );
  }

  return (
    <img
      src={stampUrl}
      alt="الختم الإلكتروني الرسمي لمركز التقنية الحديثة - صلالة - س.ت 1464308"
      width={pixelSize}
      height={pixelSize}
      draggable={false}
      style={{ width: pixelSize, height: pixelSize }}
      className={`inline-block shrink-0 select-none pointer-events-none object-contain ${className}`}
    />
  );
};
