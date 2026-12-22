/**
 * Page-wide motion: smooth scrolling, scroll reveals, and a shared GSAP instance for section scenes.
 * Sections import { gsap, ScrollTrigger, reduced } from here so every scene shares one ticker and one scroll source.
 */
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";

gsap.registerPlugin(ScrollTrigger, SplitText);

export const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

export function startMotion() {
  if (document.documentElement.dataset.motion) return;
  document.documentElement.dataset.motion = "on";

  if (!reduced) {
    const lenis = new Lenis({ lerp: 0.11, wheelMultiplier: 0.95 });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add(time => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);

    // Stop wheel inertia before the browser scrolls to and focuses the fragment target.
    document.addEventListener("click", event => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (event.target instanceof Element && event.target.closest('a[href^="#"]')) lenis.reset();
    });
  }

  const reveals = [...document.querySelectorAll<HTMLElement>("[data-reveal]")];
  if (reduced) reveals.forEach(el => el.classList.add("is-in"));
  else {
    // Items inside a [data-reveal-group] (such as a horizontal strip whose items sit outside the viewport) reveal
    // together when the group comes into view; everything else reveals on its own.
    const groups = new Map<Element, HTMLElement[]>();
    for (const el of reveals) {
      const key = el.closest("[data-reveal-group]") ?? el;
      groups.set(key, [...(groups.get(key) ?? []), el]);
    }
    const io = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          groups.get(entry.target)?.forEach(el => el.classList.add("is-in"));
          io.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    groups.forEach((_, key) => io.observe(key));
  }

  // Late font and image loads change section heights; recompute trigger positions once they settle.
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
  addEventListener("load", () => ScrollTrigger.refresh(), { once: true });
}

/** Split a heading into lines that rise into place when it enters the viewport. */
export function riseLines(el: HTMLElement, options: { delay?: number; start?: string } = {}) {
  if (reduced) return;
  const split = SplitText.create(el, { type: "lines", mask: "lines", linesClass: "rise-line", autoSplit: true,
    onSplit: self =>
      gsap.from(self.lines, {
        yPercent: 105,
        duration: 1.1,
        ease: "expo.out",
        stagger: 0.08,
        delay: options.delay ?? 0,
        scrollTrigger: { trigger: el, start: options.start ?? "top 85%", once: true },
      }),
  });
  return split;
}

export { gsap, ScrollTrigger };
