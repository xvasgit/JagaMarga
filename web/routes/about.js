// Route controller for "/about/" — Directional bidirectional viewport reveal.

import { prefersReducedMotion } from "../lib/dom.js";

export function mount() {
  const revealItems = document.querySelectorAll(".scroll-reveal");
  let observer = null;

  if (!prefersReducedMotion() && "IntersectionObserver" in window && revealItems.length > 0) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target;
          if (entry.isIntersecting) {
            el.classList.add("is-visible");
            el.classList.remove("is-above", "is-below");
          } else {
            el.classList.remove("is-visible");
            const isAbove = entry.boundingClientRect.top < 0;
            el.classList.toggle("is-above", isAbove);
            el.classList.toggle("is-below", !isAbove);
          }
        }
      },
      { threshold: 0.16, rootMargin: "-44px 0px -44px 0px" },
    );

    for (const item of revealItems) {
      const rect = item.getBoundingClientRect();
      const inView = rect.top < window.innerHeight && rect.bottom > 0;
      item.classList.add("will-reveal");
      if (inView) {
        item.classList.add("is-visible");
      } else if (rect.top < 0) {
        item.classList.add("is-above");
      } else {
        item.classList.add("is-below");
      }
      observer.observe(item);
    }
  }

  return {
    destroy() {
      observer?.disconnect();
      observer = null;
    },
  };
}
