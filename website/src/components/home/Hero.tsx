import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { API_URL } from "../../auth/authContext";
import { resolveCmsImage, responsiveImage } from "../../services/media";


type HeroSlide = {
  image: string;
  eyebrow?: string;
  title: string;
  description: string;
  buttonText?: string;
  buttonLink?: string;
  alt: string;
};

declare global {
  interface Window {
    /** Started by index.html while the scripts are still downloading. */
    __heroBanners?: Promise<unknown>;
  }
}

const SLIDES_KEY = "furniture_hero_slides";
const HERO_WIDTHS = [768, 1280, 1920, 2560];
// The banner covers the screen height on desktop, so a tall window needs a wider image (3.2:1).
const HERO_SIZES = "(max-width: 600px) 1020px, max(100vw, calc((100svh - 122px) * 3.2))";

const heroImage = (src: string) => responsiveImage(src, 1280, HERO_WIDTHS);

const readSavedSlides = (): HeroSlide[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SLIDES_KEY) || "[]");
    return Array.isArray(saved) ? saved.filter((slide) => typeof slide?.image === "string") : [];
  } catch {
    return [];
  }
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

// The link is typed in the dashboard: only pages of this site or https addresses are followed.
const isSafeLink = (link: string) => /^\/(?!\/)/.test(link) || /^https:\/\//i.test(link);

const toSlides = (rows: unknown[]) =>
  rows.flatMap((item): HeroSlide[] => {
    if (!item || typeof item !== "object") return [];
    const banner = item as Record<string, unknown>;
    const title = text(banner.title);
    const description = text(banner.description);
    const buttonLink = text(banner.button_link);
    const image = resolveCmsImage(banner.image ?? banner.image_url);
    // CMS/database IDs can arrive as either numbers or strings. The image
    // is what makes a banner usable; rejecting string IDs caused the
    // component to silently fall back to the old local banners.
    if (!image) return [];
    return [{
      image,
      eyebrow: text(banner.eyebrow),
      title,
      description,
      buttonText: text(banner.button_text),
      buttonLink: isSafeLink(buttonLink) ? buttonLink : "",
      alt: title || "Promotional banner",
    }];
  });

const fetchBanners = () =>
  fetch(`${API_URL}/api/website-control/hero-banners`).then((res) => (res.ok ? res.json() : null));

const Hero = () => {
  // A returning visitor sees the last known banners at once; the current ones replace them if changed.
  const [slides, setSlides] = useState<HeroSlide[]>(readSavedSlides);
  const [currentSlide, setCurrentSlide] = useState(0);
  // Images whose optimised version failed, and images that failed altogether
  const [unoptimised, setUnoptimised] = useState<string[]>([]);
  const [broken, setBroken] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const early = window.__heroBanners;
    window.__heroBanners = undefined;

    (early ?? fetchBanners())
      .then((body) => body ?? fetchBanners())
      .then((body) => {
        const data = (body as { data?: unknown } | null)?.data;
        if (!active || !Array.isArray(data)) return;
        const next = toSlides(data);
        setSlides((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
        setCurrentSlide((current) => (current < next.length ? current : 0));
        try {
          localStorage.setItem(SLIDES_KEY, JSON.stringify(next));
        } catch {
          /* storage unavailable */
        }
      })
      .catch(() => undefined); // keep whatever is showing
    return () => {
      active = false;
    };
  }, []);

  const nextSlide = useCallback(() => {
    setCurrentSlide((prev) => (prev + 1) % slides.length);
  }, [slides.length]);

  useEffect(() => {
    if (slides.length < 2) return;
    const timer = setInterval(() => {
      nextSlide();
    }, 4500);

    return () => clearInterval(timer);
  }, [nextSlide, slides.length, currentSlide]); // a chosen banner also gets its full time

  const slide = slides[currentSlide];
  const optimised = slide && !unoptimised.includes(slide.image) ? heroImage(slide.image) : null;

  // Once this banner is in, fetch the next one so that the change is instant.
  const preloadNext = () => {
    const next = slides[(currentSlide + 1) % slides.length];
    if (!next || next === slide) return;
    const image = new Image();
    const sources = heroImage(next.image);
    if (sources) {
      image.sizes = HERO_SIZES;
      image.srcset = sources.srcSet;
    }
    image.src = sources?.src ?? next.image;
  };

  const hasContent = Boolean(slide && (slide.title || slide.description));
  const button = slide?.buttonText && slide.buttonLink ? { label: slide.buttonText, link: slide.buttonLink } : null;

  return (
    <section className={`hero${hasContent ? " has-content" : ""}`}>
      {slide && !broken.includes(slide.image) && (
        <img
          key={slide.image}
          className="hero-bg"
          loading="eager"
          fetchPriority="high"
          decoding="async"
          width={1920}
          height={600}
          sizes={optimised ? HERO_SIZES : undefined}
          srcSet={optimised?.srcSet}
          src={optimised?.src ?? slide.image}
          alt={slide.alt}
          onLoad={preloadNext}
          onError={() => (optimised ? setUnoptimised : setBroken)((failed) => [...failed, slide.image])}
        />
      )}

      {slide && hasContent && (
        <div className="hero-content" key={`text-${currentSlide}`}>
          {slide.eyebrow && <p className="hero-eyebrow">{slide.eyebrow}</p>}
          {slide.title && <h1>{slide.title}</h1>}
          {slide.description && <p className="hero-description">{slide.description}</p>}
          {button && (button.link.startsWith("/") ? (
            <Link to={button.link} className="hero-button">{button.label} <ArrowRight size={17} /></Link>
          ) : (
            <a href={button.link} className="hero-button">{button.label} <ArrowRight size={17} /></a>
          ))}
        </div>
      )}

      {slides.length > 1 && <div className="hero-dots" aria-label="Choose banner">
          {slides.map((_, index) => (
            <button
              type="button"
              key={index}
              className={index === currentSlide ? "active" : ""}
              onClick={() => setCurrentSlide(index)}
              aria-label={`Show banner ${index + 1}`}
              aria-current={index === currentSlide ? "true" : undefined}
            />
          ))}
        </div>}
    </section>
  );
};

export default Hero;
