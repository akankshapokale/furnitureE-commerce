import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Heart, Search, X } from "lucide-react";

import LazyImage from "../common/LazyImage";
import type { ProductImage } from "../../services/catalog";

interface GalleryProps {
  images: ProductImage[];
  name: string;
  badge?: string;
  wishlisted: boolean;
  onToggleWishlist: () => void;
}

const Gallery = ({ images, name, badge, wishlisted, onToggleWishlist }: GalleryProps) => {
  const [active, setActive] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    if (!zoomOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setZoomOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      document.body.style.overflow = originalOverflow;
    };
  }, [zoomOpen]);

  if (images.length === 0) {
    return (
      <div className="pd-gallery no-thumbs">
        <div className="pd-gallery-main pd-gallery-empty">No image available</div>
      </div>
    );
  }

  const current = images[Math.min(active, images.length - 1)];
  const step = (direction: -1 | 1) => {
    setActive((index) => (index + direction + images.length) % images.length);
  };
  const selectImage = (index: number) => {
    setActive(index);
  };

  return (
    <div className={`pd-gallery ${images.length > 1 ? "has-thumbs" : "no-thumbs"}`}>
      <div className="pd-gallery-main">
        <div
          className="pd-gallery-zoom-area"
        >
          <LazyImage
            key={current.id}
            src={current.image_url}
            alt={current.alt_text || name}
            width={1200}
            eager={active === 0}
            className="pd-gallery-image"
          />
        </div>

        <button
          type="button"
          className="pd-gallery-zoom-button"
          aria-label={`Zoom ${current.alt_text || name}`}
          onClick={() => setZoomOpen(true)}
        >
          <Search size={18} aria-hidden="true" />
        </button>

        <div className="pd-gallery-actions">
          <button
            type="button"
            className={`pd-gallery-action${wishlisted ? " active" : ""}`}
            aria-label={wishlisted ? "Remove from wishlist" : "Add to wishlist"}
            aria-pressed={wishlisted}
            onClick={onToggleWishlist}
          >
            <Heart size={21} fill={wishlisted ? "currentColor" : "none"} />
          </button>
        </div>

        {badge && <span className="pd-badge">{badge}</span>}

        {images.length > 1 && (
          <>
            <button type="button" className="pd-arrow left" onClick={() => step(-1)} aria-label="Previous image">
              <ChevronLeft size={20} />
            </button>
            <button type="button" className="pd-arrow right" onClick={() => step(1)} aria-label="Next image">
              <ChevronRight size={20} />
            </button>
          </>
        )}
      </div>

      {images.length > 1 && (
        <div className="pd-thumbs" role="tablist" aria-label="Product images">
          {images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              role="tab"
              aria-selected={index === active}
              aria-label={`Show image ${index + 1}`}
              className={`pd-thumb ${index === active ? "active" : ""}`}
              onClick={() => selectImage(index)}
            >
              <LazyImage src={image.image_url} alt="" width={200} />
            </button>
          ))}
        </div>
      )}

      {zoomOpen && createPortal((
        <div
          className="pd-gallery-zoom-modal"
          role="dialog"
          aria-modal="true"
          aria-label={`Zoomed image: ${current.alt_text || name}`}
          onClick={(event) => {
            if (event.target === event.currentTarget) setZoomOpen(false);
          }}
          onWheel={(event) => event.preventDefault()}
        >
          <button
            type="button"
            className="pd-gallery-zoom-close"
            aria-label="Close zoomed product image"
            onClick={() => setZoomOpen(false)}
          >
            <X size={22} aria-hidden="true" />
          </button>
          <LazyImage
            className="pd-gallery-zoomed-image"
            eager
            width={1600}
            src={current.image_url}
            alt={current.alt_text || name}
          />
        </div>
      ), document.body)}
    </div>
  );
};

export default Gallery;
