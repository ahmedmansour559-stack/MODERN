import React, { useEffect, useState } from 'react';
import { Cpu } from 'lucide-react';

interface MediaImageProps {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  fallbackSrc?: string;
}

export const MediaImage: React.FC<MediaImageProps> = ({
  src,
  alt,
  className = 'w-full h-full object-cover',
  fallbackLabel,
  fallbackSrc,
}) => {
  const [activeSrc, setActiveSrc] = useState(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setActiveSrc(src);
    setFailed(false);
  }, [src]);

  if (failed || !activeSrc) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-50 via-sky-50/70 to-slate-100 p-4 text-center">
        <Cpu className="h-8 w-8 text-sky-600/70" />
        {fallbackLabel && (
          <span className="mt-2 text-xs font-medium text-slate-600 line-clamp-2">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        if (fallbackSrc && activeSrc !== fallbackSrc) {
          setActiveSrc(fallbackSrc);
        } else {
          setFailed(true);
        }
      }}
      className={className}
      loading="lazy"
    />
  );
};
