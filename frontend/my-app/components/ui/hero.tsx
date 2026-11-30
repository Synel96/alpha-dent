import React from "react";
import { Pause, Play, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { cloudinaryUrl, cloudinarySrcSet, cloudinaryVideoUrl, type VideoFormat } from "@/lib/cloudinary";
import { CtaButton } from "@/components/ui/cta-button";
import { trackEvent } from "@/lib/analytics";

// Layout's navbar reads this to fade from transparent (over the hero media)
// to fully opaque by the time the hero's bottom edge reaches the top of the
// viewport. A tiny external store (rather than a window CustomEvent) so
// useSyncExternalStore can hand the layout the correct value on its very
// first paint instead of racing Hero's mount effect. See pages/+Layout.tsx.
let heroProgress = 1;
const listeners = new Set<() => void>();

function setHeroProgress(value: number) {
  heroProgress = value;
  listeners.forEach((listener) => listener());
}

export function subscribeHeroProgress(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getHeroProgress() {
  return heroProgress;
}

export function getHeroProgressServerSnapshot() {
  return 1;
}

const HERO_IMAGE_WIDTHS = [640, 960, 1280, 1920] as const;
const HERO_VIDEO_WIDTHS = [1280, 1920] as const;

// Portrait phones (matches Tailwind's `max-md:portrait:`). Covering the whole
// full-height hero there zooms the landscape clip in to its middle quarter -
// too close to make out what happens in it. So there the sharp video only
// covers the middle FIT_HEIGHT of the hero (keep the two in sync), which
// shows ~1.7x as much of its width, and fades out at the top and bottom into
// a blurred, enlarged copy of it that fills the rest: the hero is still all
// moving video, the copy on top of it as before.
const FIT_QUERY = "(max-width: 767px) and (orientation: portrait)";
// Below Tailwind's md breakpoint (matches `max-md:`).
const PHONE_QUERY = "(max-width: 767px)";
const FIT_HEIGHT = 0.6;
const FIT_BAND_CLASS =
  "max-md:portrait:inset-auto max-md:portrait:inset-x-0 max-md:portrait:top-1/2 max-md:portrait:h-[60%] max-md:portrait:-translate-y-1/2 max-md:portrait:[mask-image:linear-gradient(to_bottom,transparent,black_22%,black_78%,transparent)]";
const FIT_FILL_CLASS = "h-full w-full scale-110 object-cover blur-2xl brightness-75";
// Stall watchdog (see the effect in Hero): restarts before giving up and
// showing the still photo, and how far the blurred fill may drift from the
// sharp video (seconds) before it is put back on its time.
const MAX_VIDEO_STALLS = 3;
const FILL_MAX_DRIFT = 0.5;
// After the page is shown again, a phone takes a moment to bring the video
// decoder back. The watchdog leaves the video alone meanwhile, or it would
// take that pause for a stall and jump the video around (seen as flicker).
const RESUME_GRACE_MS = 4000;

// The video covers the full-height hero (on portrait phones FIT_HEIGHT of
// it), so it is scaled by that height as well as the screen width. Pick the
// smallest rendition that covers that in device pixels (assuming a 16:9
// clip), so no one is sent a low-resolution one that then looks pixelated
// once stretched.
function heroVideoWidth(): number {
  const coveredHeight = ((window.matchMedia(FIT_QUERY).matches ? FIT_HEIGHT : 1) * window.innerHeight * 16) / 9;
  const needed = Math.max(window.innerWidth, coveredHeight) * (window.devicePixelRatio || 1);
  return HERO_VIDEO_WIDTHS.find((width) => width >= needed) ?? HERO_VIDEO_WIDTHS[HERO_VIDEO_WIDTHS.length - 1];
}

// Whether this device can decode `contentType` smoothly and in hardware
// ("power efficient"). Without the Media Capabilities API, canPlayType's yes
// is all there is to go by.
async function decodesWell(contentType: string, width: number): Promise<boolean> {
  if (!document.createElement("video").canPlayType(contentType)) return false;
  const capabilities = navigator.mediaCapabilities;
  if (!capabilities?.decodingInfo) return true;
  try {
    const info = await capabilities.decodingInfo({
      type: "file",
      video: { contentType, width, height: Math.round((width * 9) / 16), bitrate: 1_000_000, framerate: 30 },
    });
    return info.supported && info.smooth && info.powerEfficient;
  } catch {
    return false;
  }
}

// Apple devices: iPhone, iPad, Mac Safari (every browser on iOS is Safari's
// engine underneath, and reports Apple as its vendor too).
function isAppleWebKit(): boolean {
  return navigator.vendor === "Apple Computer, Inc.";
}

// Main profile, level 4.0: 1080p at 30 fps.
const HEVC_TYPE = 'video/mp4; codecs="hvc1.1.6.L120.90"';
// VP9 profile 0, level 4.0, 8-bit.
const VP9_TYPE = 'video/webm; codecs="vp09.00.40.08"';

// The smallest encoding this device plays smoothly in hardware:
// - Apple devices: HEVC (about 1.7 MB at 1920 wide), which they have decoded
//   in hardware since the iPhone 7. They report they can play VP9 too, but
//   the WebM froze on iPhones and iPads a moment after it started (decoded in
//   software, it can't keep up), each device at a different frame.
// - Everything else: WebM (VP9, about 1.3 MB) where it is hardware-decoded,
//   else HEVC if that is, else H.264 MP4 (about 4 MB, but it plays anywhere).
async function heroVideoFormat(width: number): Promise<VideoFormat> {
  if (isAppleWebKit() && (await decodesWell(HEVC_TYPE, width))) return "hevc";
  if (await decodesWell(VP9_TYPE, width)) return "webm";
  if (await decodesWell(HEVC_TYPE, width)) return "hevc";
  return "mp4";
}

// Whether to fetch the background video at all: never for visitors who ask
// for less motion or less data - they keep the still photo.
function wantsHeroVideo(): boolean {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !connection?.saveData;
}

type HeroProps = {
  imageSrc: string;
  imageAlt?: string;
  // Looping background video (a Cloudinary video URL), faded in over the
  // photo once it can play. imageSrc stays the first paint (LCP), the still
  // while the video loads, and the fallback for reduced motion / data saver.
  videoSrc?: string;
  eyebrow?: string;
  quote?: React.ReactNode;
  // A short trust line under the quote (e.g. "since 1996"), with an
  // optional icon before it.
  tagline?: string;
  taglineIcon?: LucideIcon;
  // Rendered as the page's <h1> - give it the brand plus what/where.
  brandMark?: React.ReactNode;
  subtitle?: React.ReactNode;
  ctaHref?: string;
  ctaLabel?: string;
  onCtaClick?: React.MouseEventHandler<HTMLAnchorElement>;
  // Shown beside the CTA button, e.g. a call link.
  secondaryAction?: React.ReactNode;
  children?: React.ReactNode;
  // Shown beside the copy on desktop (lg+), below it on tablets, and on
  // phones right under the hero - not over the video, where it would cover
  // its lower third and make the hero taller than the screen. Rendered once
  // either way (see `asideBelow`).
  aside?: React.ReactNode;
  className?: string;
};

export function Hero({
  imageSrc,
  imageAlt = "",
  videoSrc,
  eyebrow,
  quote,
  tagline,
  taglineIcon: TaglineIcon,
  brandMark,
  subtitle,
  ctaHref,
  ctaLabel,
  onCtaClick,
  secondaryAction,
  children,
  aside,
  className,
}: HeroProps) {
  const { t } = useTranslation();
  const sectionRef = React.useRef<HTMLElement | null>(null);
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const fillVideoRef = React.useRef<HTMLVideoElement | null>(null);
  const videoButtonRef = React.useRef<HTMLButtonElement | null>(null);
  // Whether the blurred fill is showing (FIT_QUERY): only then is its second
  // <video> mounted, so other screens don't decode the clip twice.
  const [fitMode, setFitMode] = React.useState(false);
  // Phones show the aside under the hero instead of in it. Only one copy is
  // ever in the page - not one per layout with the other hidden, which
  // reads as duplicate text to search engines and SEO checkers: the
  // prerendered HTML has the in-hero one (CSS hides it on phones), and on a
  // phone it moves under the hero once the script runs. That spot is below
  // the fold, so the move shifts nothing on screen.
  const [asideBelow, setAsideBelow] = React.useState(false);
  // An object URL of the fully downloaded video - see the effect below.
  const [videoUrl, setVideoUrl] = React.useState<string | null>(null);
  const [videoVisible, setVideoVisible] = React.useState(false);
  const [userPaused, setUserPaused] = React.useState(false);
  // Whether the video is actually playing right now (its play/pause events),
  // which the pause button shows - the browser can pause it too.
  const [videoPlaying, setVideoPlaying] = React.useState(false);
  const userPausedRef = React.useRef(false);
  userPausedRef.current = userPaused;
  const inViewRef = React.useRef(true);
  // Set once the stall watchdog has given up on this device: the still photo
  // stays, and nothing (scrolling back, returning to the tab) restarts it.
  const gaveUpRef = React.useRef(false);
  // When the page was last shown again (see RESUME_GRACE_MS).
  const resumedAtRef = React.useRef(0);
  // The browser refused to start the video on its own (iOS Low Power Mode
  // refuses every autoplay, muted or not, on every site). Only a tap can
  // start it then: the play button shows, and the visitor's first tap
  // anywhere on the page starts it too.
  const [autoplayBlocked, setAutoplayBlocked] = React.useState(false);
  // The encoding that was downloaded, and the outcomes already reported for
  // it (see the "Hero Video" event in lib/analytics.ts): each at most once
  // per page view.
  const videoFormatRef = React.useRef<VideoFormat | null>(null);
  const reportedRef = React.useRef(new Set<string>());
  const reportVideo = (result: "playing" | "blocked" | "gave-up") => {
    const format = videoFormatRef.current;
    if (!format || reportedRef.current.has(result)) return;
    reportedRef.current.add(result);
    trackEvent({ name: "Hero Video", props: { format, result } });
  };

  // Starts downloading the whole video as soon as the page itself has loaded
  // (no lazy loading - it doesn't wait for a scroll), and only hands it to the
  // <video> once it is all there - so it never starts early and stutters on a
  // slow connection (or while Cloudinary is still transcoding a first request).
  // Waiting for the load event keeps the multi-megabyte download from
  // competing with the hero photo (the LCP) and the page's own files for
  // bandwidth. Fetched anonymously: no cookies or other credentials are sent.
  // Until then the still photo stays.
  React.useEffect(() => {
    if (!videoSrc || !wantsHeroVideo()) return;
    const controller = new AbortController();
    let objectUrl: string | null = null;
    const start = () => {
      const width = heroVideoWidth();
      heroVideoFormat(width)
        .then((format) => {
          videoFormatRef.current = format;
          return fetch(cloudinaryVideoUrl(videoSrc, { width, format }), {
            credentials: "omit",
            mode: "cors",
            referrerPolicy: "no-referrer",
            signal: controller.signal,
          });
        })
        .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(String(response.status)))))
        .then((blob) => {
          objectUrl = URL.createObjectURL(blob);
          setVideoUrl(objectUrl);
        })
        // No video (offline, blocked, aborted): the still photo simply stays.
        .catch(() => {});
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      window.removeEventListener("load", start);
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [videoSrc]);

  const playIfWanted = () => {
    const video = videoRef.current;
    if (!video || !inViewRef.current || userPausedRef.current || gaveUpRef.current) return;
    video.play().catch((error: unknown) => {
      // Refused (NotAllowedError in iOS Low Power Mode, but browsers word it
      // differently): offer the play button. An AbortError only means a
      // pause() cut this play() short - nothing to offer then.
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setAutoplayBlocked(true);
        reportVideo("blocked");
      }
    });
  };

  // While autoplay is refused: the visitor's first tap anywhere (a menu, a
  // button, the page itself) is a gesture the browser lets start the video.
  // Scrolling doesn't count as one in iOS, so it waits for a real tap.
  React.useEffect(() => {
    if (!autoplayBlocked) return;
    // Not on the video's own button: that tap is the button's to handle. A
    // tap fires touchend before click, so this would start the video first,
    // and if its play event got through before the click, the button would
    // see it playing and stop it again.
    const startOnTap = (event: Event) => {
      if (event.target instanceof Node && videoButtonRef.current?.contains(event.target)) return;
      playIfWanted();
    };
    document.addEventListener("touchend", startOnTap, { capture: true, passive: true });
    document.addEventListener("click", startOnTap, { capture: true });
    return () => {
      document.removeEventListener("touchend", startOnTap, { capture: true });
      document.removeEventListener("click", startOnTap, { capture: true });
    };
  }, [autoplayBlocked]);

  // Plays only while the hero is on screen (and the visitor hasn't paused it),
  // so a scrolled-away video costs no CPU or battery.
  React.useEffect(() => {
    const video = videoRef.current;
    const section = sectionRef.current;
    if (!videoUrl || !video || !section || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => {
      inViewRef.current = Boolean(entry?.isIntersecting);
      if (inViewRef.current) playIfWanted();
      else video.pause();
    });
    observer.observe(section);
    return () => observer.disconnect();
  }, [videoUrl]);

  // The browser can pause the video on its own: a locked screen, a switch to
  // another app or tab, a battery saver (iOS especially). Nothing scrolls, so
  // the observer above never fires again and the hero would stay frozen on
  // that frame - wherever it happened to be on that device. So whenever the
  // page is shown again, play it again (unless the visitor paused it).
  React.useEffect(() => {
    if (!videoUrl) return;
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      resumedAtRef.current = performance.now();
      // The video keeps showing the frame it was paused on and just plays
      // on from there. (It used to be swapped for the photo until it played
      // again - a fade out and back in on every return, i.e. a flicker.)
      playIfWanted();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    window.addEventListener("focus", resume);
    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
      window.removeEventListener("focus", resume);
    };
  }, [videoUrl]);

  // A playing video whose time stops moving has stalled (a decoder hiccup, or
  // a damaged copy in the browser cache that ends early without "ended", so
  // the loop never restarts it). Every couple of seconds check that it moves;
  // if not, restart it from the beginning. If it keeps stalling, this device
  // can't play it: fade back to the still photo instead of restarting forever.
  // The blurred fill (portrait phones) is restarted with it.
  React.useEffect(() => {
    if (!videoUrl) return;
    let lastTime = -1;
    let stalls = 0;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (
        !video ||
        video.paused ||
        !inViewRef.current ||
        document.visibilityState !== "visible" ||
        performance.now() - resumedAtRef.current < RESUME_GRACE_MS
      ) {
        lastTime = -1;
        return;
      }
      const fill = fillVideoRef.current;
      if (lastTime < 0) {
        // First look since a (re)start: just remember where it is.
        lastTime = video.currentTime;
        return;
      }
      if (video.currentTime === lastTime) {
        stalls += 1;
        lastTime = -1;
        if (stalls >= MAX_VIDEO_STALLS) {
          window.clearInterval(timer);
          gaveUpRef.current = true;
          reportVideo("gave-up");
          video.pause();
          setVideoVisible(false);
          return;
        }
        // First try to nudge the decoder where it is (no visible jump), and
        // only then start over from the beginning.
        const restartAt = stalls === 1 ? video.currentTime : 0;
        video.currentTime = restartAt;
        if (fill) fill.currentTime = restartAt;
        void video.play().catch(() => {});
        return;
      }
      stalls = 0;
      lastTime = video.currentTime;
    }, 2000);
    return () => window.clearInterval(timer);
  }, [videoUrl]);

  React.useEffect(() => {
    if (!aside) return;
    const query = window.matchMedia(PHONE_QUERY);
    const update = () => setAsideBelow(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [aside]);

  React.useEffect(() => {
    if (!videoSrc) return;
    const query = window.matchMedia(FIT_QUERY);
    const update = () => setFitMode(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [videoSrc]);

  // The blurred fill just mirrors the sharp video: it plays and pauses with
  // it (pause button, scrolled off screen), including when it mounts late,
  // e.g. after the phone is turned upright.
  const syncFill = () => {
    const video = videoRef.current;
    const fill = fillVideoRef.current;
    if (!video || !fill) return;
    if (video.paused) {
      fill.pause();
      return;
    }
    // Put it back on the sharp video's time once, when playback (re)starts -
    // e.g. after the phone paused the two at slightly different moments - not
    // over and over, which would show as flicker.
    if (Math.abs(fill.currentTime - video.currentTime) > FILL_MAX_DRIFT) fill.currentTime = video.currentTime;
    void fill.play().catch(() => {});
  };
  React.useEffect(syncFill, [fitMode, videoUrl]);

  // Goes by whether the video really is playing, not by the last tap: when
  // the browser pauses it on its own (and won't let the page restart it, as
  // in iOS Low Power Mode), the button shows Play, and one tap - a user
  // gesture, which the browser does allow - starts it again.
  // videoPlaying (the play/pause events), not video.paused: when autoplay is
  // refused, the page-wide first-tap listener has already called play() on
  // this very tap, so video.paused is already false here - going by it, the
  // button would stop the video it was tapped to start.
  const toggleVideo = () => {
    const video = videoRef.current;
    if (!video) return;
    if (!videoPlaying) {
      setUserPaused(false);
      void video.play().catch(() => {});
    } else {
      setUserPaused(true);
      video.pause();
    }
  };

  React.useLayoutEffect(() => {
    if (typeof window === "undefined") return;
    const section = sectionRef.current;
    if (!section) return;

    let frame = 0;

    const emitProgress = () => {
      frame = 0;
      const rect = section.getBoundingClientRect();
      const progress = rect.height > 0 ? Math.min(1, Math.max(0, -rect.top / rect.height)) : 1;
      setHeroProgress(progress);
    };

    const requestUpdate = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(emitProgress);
    };

    requestUpdate();
    window.addEventListener("scroll", requestUpdate, { passive: true });
    window.addEventListener("resize", requestUpdate);

    return () => {
      window.removeEventListener("scroll", requestUpdate);
      window.removeEventListener("resize", requestUpdate);
      if (frame) window.cancelAnimationFrame(frame);
      // Leaving the hero page (client-side nav) - hand the navbar back its
      // default fully-opaque state.
      setHeroProgress(1);
    };
  }, []);

  const hasCopy = Boolean(quote || tagline || subtitle || eyebrow || (ctaHref && ctaLabel) || children || aside);

  return (
    <>
      <section
        ref={sectionRef}
        // The header is `fixed` and adds matching top padding to <main> (see
        // pages/+Layout.tsx) so it can float transparently over page content
        // without pushing it down - Hero cancels that padding here so its
        // media fills the viewport from y=0, right behind the header.
        // The padding keeps the copy clear of that header: on a phone turned
        // sideways the copy is taller than the screen, so instead of being
        // centred it starts at the top - and would slide under the navbar.
        style={{
          marginTop: "calc(-1 * var(--nav-height, 72px))",
          paddingTop: "calc(var(--nav-height, 72px) + 1.5rem)",
          paddingBottom: "2.5rem",
        }}
        className={cn(
          "relative flex min-h-screen w-full items-center overflow-hidden bg-brand-black",
          hasCopy ? "justify-start" : "justify-center",
          className
        )}
      >
        <div className="absolute inset-0">
          {videoSrc ? (
            // Same srcset and sizes as the sharp photo below, so the browser
            // reuses that one download.
            <div aria-hidden className="absolute inset-0 hidden overflow-hidden max-md:portrait:block">
              <img
                src={cloudinaryUrl(imageSrc, { width: 1920 })}
                srcSet={cloudinarySrcSet(imageSrc, HERO_IMAGE_WIDTHS)}
                sizes="100vw"
                alt=""
                className={FIT_FILL_CLASS}
                loading="eager"
                decoding="async"
                crossOrigin="anonymous"
              />
              {videoUrl && fitMode ? (
                <video
                  ref={fillVideoRef}
                  src={videoUrl}
                  tabIndex={-1}
                  muted
                  loop
                  playsInline
                  preload="auto"
                  disablePictureInPicture
                  className={cn(
                    "absolute inset-0 transition-opacity duration-500 ease-out",
                    FIT_FILL_CLASS,
                    videoVisible ? "opacity-100" : "opacity-0"
                  )}
                />
              ) : null}
            </div>
          ) : null}
          <div className={cn("absolute inset-0", videoSrc && FIT_BAND_CLASS)}>
            <img
              src={cloudinaryUrl(imageSrc, { width: 1920 })}
              srcSet={cloudinarySrcSet(imageSrc, HERO_IMAGE_WIDTHS)}
              sizes="100vw"
              alt={imageAlt}
              className="h-full w-full object-cover"
              loading="eager"
              decoding="async"
              fetchPriority="high"
              crossOrigin="anonymous"
            />
            {videoUrl ? (
              <video
                ref={videoRef}
                src={videoUrl}
                aria-hidden
                tabIndex={-1}
                muted
                loop
                playsInline
                preload="auto"
                disablePictureInPicture
                // Already fully downloaded; start once it is decoded and ready.
                onCanPlayThrough={playIfWanted}
                onPlaying={() => {
                  setVideoVisible(true);
                  setAutoplayBlocked(false);
                  reportVideo("playing");
                }}
                onPlay={() => {
                  setVideoPlaying(true);
                  syncFill();
                }}
                onPause={() => {
                  setVideoPlaying(false);
                  syncFill();
                }}
                className={cn(
                  "absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ease-out",
                  videoVisible ? "opacity-100" : "opacity-0"
                )}
              />
            ) : null}
          </div>
          {hasCopy ? (
            // Darken in from the left, where the copy sits, strongly enough that the
            // gold quote stays readable over any video frame. The right side keeps a
            // lighter tint so the clip still shows through behind the status card.
            // On phones the copy spans the whole width, over the brightest part
            // of the frame too, so there it is an even, stronger tint (WCAG 1.4.3).
            <div className="absolute inset-0 bg-black/70 md:bg-transparent md:bg-gradient-to-r md:from-black/[0.78] md:via-black/55 md:via-45% md:to-black/25" />
          ) : null}
          {/* Only the bottom third fades into the page background, so the video
              stays bright and the hero still flows into the next section. */}
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-brand-black to-transparent" />
        </div>

        {/* WCAG 2.2.2: moving content that plays on its own needs a way to stop it.
            Also the way to start it where the browser won't do so by itself. */}
        {videoVisible || autoplayBlocked ? (
          <button
            ref={videoButtonRef}
            type="button"
            onClick={toggleVideo}
            aria-label={videoPlaying ? t("common.heroVideo.pause") : t("common.heroVideo.play")}
            aria-pressed={!videoPlaying}
            className="absolute bottom-5 right-5 z-20 inline-flex size-10 items-center justify-center rounded-full border border-brand-gold/40 bg-brand-black/60 text-brand-gold-light backdrop-blur-sm transition-colors hover:border-brand-gold hover:bg-brand-gold/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-gold-light/70 sm:bottom-6 sm:right-6"
          >
            {videoPlaying ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
          </button>
        ) : null}

        {hasCopy ? (
          <div className="relative z-10 flex w-full flex-col gap-5 px-6 sm:px-10 lg:flex-row lg:items-center lg:justify-between lg:gap-12 lg:px-16">
            <div className="flex max-w-xl flex-col items-start gap-5 text-left">
              {eyebrow ? (
                <p className="text-xs uppercase tracking-[0.32em] text-brand-gold-light/90">
                  {eyebrow}
                </p>
              ) : null}
              {/* The quote is the big visual line, but the brand line under it is
                  the page's <h1>: that's what tells search engines what the page
                  is ("Alphadent - dental clinic, Sopron"), which a motto can't. */}
              {quote ? (
                <blockquote
                  style={{ fontFamily: '"Geist Variable", Georgia, "Times New Roman", serif' }}
                  className="text-2xl italic font-light leading-snug text-brand-gold-light [text-shadow:0_2px_16px_rgba(0,0,0,0.65)] md:text-4xl"
                >
                  <p>{quote}</p>
                </blockquote>
              ) : null}
              {tagline ? (
                <p className="-mt-1 inline-flex items-center gap-2 text-sm text-brand-gold-light/90 [text-shadow:0_1px_10px_rgba(0,0,0,0.7)]">
                  {TaglineIcon ? <TaglineIcon aria-hidden className="size-4 shrink-0 text-brand-gold" /> : null}
                  {tagline}
                </p>
              ) : null}
              {brandMark ? (
                <h1 className="text-sm font-semibold uppercase leading-relaxed tracking-[0.32em] text-brand-gold-light [text-shadow:0_1px_10px_rgba(0,0,0,0.7)]">
                  {brandMark}
                </h1>
              ) : null}
              {subtitle ? (
                <p className="max-w-2xl text-sm text-brand-gold-muted md:text-base">{subtitle}</p>
              ) : null}
              {(ctaHref && ctaLabel) || secondaryAction ? (
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  {ctaHref && ctaLabel ? <CtaButton href={ctaHref} title={ctaLabel} variant="ghost" onClick={onCtaClick} /> : null}
                  {secondaryAction}
                </div>
              ) : null}
              {children}
            </div>
            {aside && !asideBelow ? <div className="w-full max-w-sm max-md:hidden lg:shrink-0">{aside}</div> : null}
          </div>
        ) : null}
      </section>
      {aside && asideBelow ? <div className="bg-brand-black px-6 pb-2 sm:px-10 md:hidden">{aside}</div> : null}
    </>
  );
}
