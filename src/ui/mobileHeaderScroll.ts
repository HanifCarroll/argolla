import { Effect, Queue, Stream } from "effect";

export interface MobileHeaderScrollState {
  readonly lastScrollY: number;
  readonly anchorY: number;
  readonly direction: "down" | "up" | "idle";
  readonly hidden: boolean;
  readonly scrolled: boolean;
}

export interface MobileHeaderScrollSample {
  readonly scrollY: number;
  readonly viewportHeight: number;
  readonly documentHeight: number;
}

export interface MobileHeaderScrollChange {
  readonly hidden: boolean;
  readonly scrolled: boolean;
}

export const MOBILE_HEADER_TOP_ZONE_PX = 56;
export const MOBILE_HEADER_HIDE_THRESHOLD_PX = 16;
export const MOBILE_HEADER_REVEAL_THRESHOLD_PX = 10;
export const MOBILE_HEADER_SCROLLED_THRESHOLD_PX = 8;
export const MOBILE_HEADER_BOTTOM_GUARD_PX = 24;
export const MOBILE_HEADER_MIN_SCROLLABLE_PX = 64;

export const createInitialMobileHeaderScrollState = (
  initialScrollY = 0
): MobileHeaderScrollState => {
  const y = Math.max(0, Number.isFinite(initialScrollY) ? initialScrollY : 0);
  return {
    lastScrollY: y,
    anchorY: y,
    direction: "idle",
    hidden: false,
    scrolled: y > MOBILE_HEADER_SCROLLED_THRESHOLD_PX,
  };
};

export const stepMobileHeaderScroll = (
  state: MobileHeaderScrollState,
  sample: MobileHeaderScrollSample
): MobileHeaderScrollState => {
  const y = Math.max(0, Number.isFinite(sample.scrollY) ? sample.scrollY : 0);
  const scrolled = y > MOBILE_HEADER_SCROLLED_THRESHOLD_PX;
  const maxScroll = Math.max(0, sample.documentHeight - sample.viewportHeight);

  if (
    y <= MOBILE_HEADER_TOP_ZONE_PX ||
    maxScroll <= MOBILE_HEADER_MIN_SCROLLABLE_PX
  ) {
    return {
      lastScrollY: y,
      anchorY: y,
      direction: "idle",
      hidden: false,
      scrolled,
    };
  }

  const delta = y - state.lastScrollY;
  if (delta === 0) {
    return state.scrolled === scrolled ? state : { ...state, scrolled };
  }

  // Ignore upward rubber-band bounce when resting at the very bottom edge
  if (delta < 0 && y >= maxScroll - MOBILE_HEADER_BOTTOM_GUARD_PX) {
    return {
      ...state,
      lastScrollY: y,
      anchorY: y,
      direction: "idle",
      scrolled,
    };
  }

  if (delta > 0) {
    const anchorY =
      state.direction === "down" ? state.anchorY : state.lastScrollY;
    const hidden =
      state.hidden || y - anchorY >= MOBILE_HEADER_HIDE_THRESHOLD_PX;
    return {
      lastScrollY: y,
      anchorY,
      direction: "down",
      hidden,
      scrolled,
    };
  }

  const anchorY = state.direction === "up" ? state.anchorY : state.lastScrollY;
  const hidden =
    state.hidden && anchorY - y < MOBILE_HEADER_REVEAL_THRESHOLD_PX;
  return {
    lastScrollY: y,
    anchorY,
    direction: "up",
    hidden,
    scrolled,
  };
};

const readWindowScrollSample = (): MobileHeaderScrollSample => ({
  scrollY: window.scrollY,
  viewportHeight: window.innerHeight,
  documentHeight: document.documentElement.scrollHeight,
});

export const mobileHeaderScrollStream: Stream.Stream<MobileHeaderScrollChange> =
  Stream.callback<MobileHeaderScrollChange>((queue) =>
    Effect.gen(function* () {
      if (typeof window === "undefined" || typeof document === "undefined") {
        return;
      }

      let state = createInitialMobileHeaderScrollState(window.scrollY);
      Queue.offerUnsafe(queue, {
        hidden: state.hidden,
        scrolled: state.scrolled,
      });

      let rafId: number | null = null;

      const flush = () => {
        rafId = null;
        const next = stepMobileHeaderScroll(state, readWindowScrollSample());
        const changed =
          next.hidden !== state.hidden || next.scrolled !== state.scrolled;
        state = next;
        if (changed) {
          Queue.offerUnsafe(queue, {
            hidden: next.hidden,
            scrolled: next.scrolled,
          });
        }
      };

      const scheduleFlush = () => {
        if (rafId !== null) return;
        if (typeof window.requestAnimationFrame === "function") {
          rafId = window.requestAnimationFrame(flush);
        } else {
          flush();
        }
      };

      window.addEventListener("scroll", scheduleFlush, { passive: true });
      window.addEventListener("resize", scheduleFlush, { passive: true });
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          window.removeEventListener("scroll", scheduleFlush);
          window.removeEventListener("resize", scheduleFlush);
          if (
            rafId !== null &&
            typeof window.cancelAnimationFrame === "function"
          ) {
            window.cancelAnimationFrame(rafId);
          }
        })
      );
    })
  );
