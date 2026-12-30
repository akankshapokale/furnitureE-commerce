import { useEffect, useRef, useState } from "react";
import type { ImgHTMLAttributes, SyntheticEvent } from "react";
import { responsiveImage } from "../../services/media";

interface LazyImageProps extends ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  /** Rendered width in CSS px; used to request a right-sized image. */
  width?: number;
  /** Above-the-fold images load immediately instead of lazily. */
  eager?: boolean;
}

// Unsplash serves any size on request: ask for what we need, not the 1000px+ originals.
const optimise = (src: string, width: number) => {
  if (!src.includes("images.unsplash.com")) return src;

  try {
    const url = new URL(src);
    const requested = Number(url.searchParams.get("w")) || width;

    url.searchParams.set("w", String(Math.min(requested, width)));
    url.searchParams.set("q", "75");

    return url.toString();
  } catch {
    return src;
  }
};

// Shown when an image cannot be loaded at all, instead of the browser's broken-image icon.
const PLACEHOLDER = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><path fill="#eeedea" d="M0 0h400v400H0z"/><path fill="none" stroke="#bdb8b0" stroke-width="8" stroke-linejoin="round" d="M140 150h120v100H140zM140 232l36-34 26 24 24-20 34 30"/></svg>'
)}`;

const LazyImage = ({
  src,
  alt,
  width = 800,
  eager = false,
  className = "",
  onLoad,
  onError,
  sizes,
  ...rest
}: LazyImageProps) => {
  const [loadedSrc, setLoadedSrc] = useState("");
  // What has already failed for this src: the resized version, then the original
  const [failure, setFailure] = useState({ src: "", count: 0 });
  const ref = useRef<HTMLImageElement>(null);

  const failures = failure.src === src ? failure.count : 0;
  const responsive = failures === 0 ? responsiveImage(src, width) : null;
  const finalSrc = failures >= 2 ? PLACEHOLDER : responsive?.src ?? optimise(src, width);
  const loaded = loadedSrc === finalSrc;

  // Cached images can finish before React attaches onLoad.
  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) {
      setLoadedSrc(finalSrc);
    }
  }, [finalSrc]);

  const handleError = (event: SyntheticEvent<HTMLImageElement>) => {
    if (responsive) return setFailure({ src, count: 1 });
    setLoadedSrc(finalSrc);
    if (onError) onError(event);
    else setFailure({ src, count: 2 });
  };

  return (
    <img
      {...rest}
      ref={ref}
      // "auto" uses the laid-out width where supported; the rest is for other browsers.
      sizes={responsive ? sizes ?? `${eager ? "" : "auto, "}(max-width: ${width}px) 100vw, ${width}px` : undefined}
      srcSet={responsive?.srcSet}
      src={finalSrc}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      fetchPriority={eager ? "high" : "auto"}
      className={`lazy-img ${loaded ? "is-loaded" : ""} ${className}`.trim()}
      onLoad={(event) => {
        setLoadedSrc(finalSrc);
        onLoad?.(event);
      }}
      onError={handleError}
    />
  );
};

export default LazyImage;
