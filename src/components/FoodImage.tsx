import { useEffect, useRef, useState } from 'react';
import { buildSvgFallbackDataUri } from '../lib/foodMedia';

export function FoodImage({
  src,
  fallbackSrc,
  alt,
  className = '',
  imgClassName = '',
  eager = false,
}: {
  src: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  imgClassName?: string;
  eager?: boolean;
}) {
  const [currentSrc, setCurrentSrc] = useState(src);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    setCurrentSrc(src);
    setAttempt(0);
    // Avoid stuck shimmer if the browser already has the image cached synchronously.
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0 && imgRef.current.src.endsWith(src)) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [src]);

  useEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [currentSrc]);

  const handleError = () => {
    if (attempt === 0 && fallbackSrc && fallbackSrc !== currentSrc) {
      setAttempt(1);
      setCurrentSrc(fallbackSrc);
      return;
    }
    if (attempt < 2) {
      setAttempt(2);
      setCurrentSrc(buildSvgFallbackDataUri(alt));
      setLoaded(true);
    }
  };

  return (
    <div className={`relative overflow-hidden bg-slate-200 ${className}`}>
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-shimmer bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 bg-[length:200%_100%]"
        />
      )}
      <img
        ref={imgRef}
        src={currentSrc}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={handleError}
        className={`h-full w-full object-cover object-center transition-all duration-500 ease-out motion-reduce:transition-none ${
          loaded ? 'opacity-100 scale-100' : 'opacity-0 scale-[1.02]'
        } ${imgClassName}`}
      />
    </div>
  );
}
