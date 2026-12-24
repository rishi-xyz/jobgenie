"use client";

import { type ComponentProps, useEffect, useRef, useState } from "react";

/**
 * Holds the animations inside it at their first frame until it is on screen,
 * then lets them play once. The holding is done in globals.css and only when
 * motion is welcome; without it the content is simply there.
 */
export function InView({ amount = 0.4, ...props }: ComponentProps<"div"> & { amount?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setSeen(true);
        observer.disconnect();
      },
      { threshold: amount },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [amount]);

  return <div ref={ref} data-play={seen ? "run" : "wait"} {...props} />;
}
