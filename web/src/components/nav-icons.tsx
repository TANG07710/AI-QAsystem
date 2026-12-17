import type { SVGProps } from "react";

export function CompassSolid(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <circle cx="12" cy="12" r="8.7" fill="currentColor" opacity="0.16" />
      <path d="m15.7 8.3-2.1 5.3-5.3 2.1 2.1-5.3z" fill="currentColor" />
    </svg>
  );
}

export function LayersSolid(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="m12 3 8.6 4.7-8.6 4.7-8.6-4.7z" fill="currentColor" opacity="0.9" />
      <path
        d="m3.4 11.9 8.6 4.7 8.6-4.7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.5"
      />
      <path
        d="m3.4 16.2 8.6 4.7 8.6-4.7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.28"
      />
    </svg>
  );
}

export function UserSolid(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <circle cx="12" cy="12" r="8.7" fill="currentColor" opacity="0.16" />
      <circle cx="12" cy="9.2" r="3.1" fill="currentColor" opacity="0.9" />
      <path
        d="M5.6 18.6c.9-3 3.4-4.6 6.4-4.6s5.5 1.6 6.4 4.6"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function HistorySolid(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <circle cx="12" cy="12" r="8.7" fill="currentColor" opacity="0.16" />
      <path
        d="M3.6 12a8.4 8.4 0 1 0 2.8-6.27L3.6 8.2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M3.4 3.6v4.8h4.8"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M12 7.6v4.8l3.1 1.9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
