import type { SVGProps } from "react";

/** Drawn in a 300 by 190 box. The spout's tip, where smoke starts, is at 286, 50. */
export function LampShape(props: SVGProps<SVGGElement>) {
  return (
    <g {...props}>
      <path
        d="M62 108C24 110 2 86 10 60c6-20 36-18 36 2 0 12-14 16-20 8"
        fill="none"
        stroke="var(--lamp-shade)"
        strokeWidth="13"
        strokeLinecap="round"
      />
      <path
        d="M120 142h40c0 16 12 22 32 30a7.5 7.5 0 0 1-3 15H91a7.5 7.5 0 0 1-3-15c20-8 32-14 32-30z"
        fill="var(--lamp-shade)"
      />
      <path
        d="M44 90h160c34 0 44-30 70-46l22 14c-20 46-58 92-156 92-62 0-98-24-96-60z"
        fill="var(--lamp)"
      />
      <path
        d="M52 116c44 18 130 20 190 0-22 20-54 34-102 34-48 0-78-13-88-34z"
        fill="var(--lamp-shade)"
      />
      <path d="M90 86c2-27 28-27 38-49 4-9 20-9 24 0 10 22 36 22 38 49z" fill="var(--lamp)" />
      <circle cx="140" cy="22" r="11" fill="var(--lamp-light)" />
      <rect x="38" y="82" width="172" height="13" rx="6.5" fill="var(--lamp-trim)" />
      <path
        d="M274 42l23 15"
        fill="none"
        stroke="var(--lamp-trim)"
        strokeWidth="9"
        strokeLinecap="round"
      />
      <path
        d="M106 76c4-9 14-12 21-20M58 108c5 9 13 15 23 20"
        fill="none"
        stroke="var(--lamp-light)"
        strokeWidth="6"
        strokeLinecap="round"
      />
    </g>
  );
}
