import { useId } from "react";
import { PARK_PALETTE, surfaceSlug } from "@/lib/park-geometry";

const B1 = "#64a8f5";
const B2 = "#99cbff";
const G1 = "#ffdc69";
const G2 = "#e4b878";

/** SVG ids must survive url(#...): strip the punctuation React puts in useId values. */
export function useSvgId(prefix: string): string {
  return `${prefix}-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/** Blueprint hatch for one of the 15 playing surfaces (unknown surfaces get the Dust pattern). */
export function HatchPattern({ surface, id }: { surface: string; id: string }) {
  const common = { id, patternUnits: "userSpaceOnUse" as const };
  switch (surfaceSlug(surface)) {
    case "grass":
      return (
        <pattern {...common} width="12" height="14">
          <line x1="3" y1="1.5" x2="3" y2="11.5" stroke={B1} strokeWidth="0.95" opacity="0.52" />
          <line x1="9" y1="0" x2="9" y2="6.5" stroke={B1} strokeWidth="0.95" opacity="0.46" />
          <line x1="9" y1="9.5" x2="9" y2="14" stroke={B1} strokeWidth="0.95" opacity="0.46" />
        </pattern>
      );
    case "tall-grass":
      return (
        <pattern {...common} width="24" height="22">
          <path d="M6 19L3.2 8.5M6 19L6.4 6M6 19L9.8 9.2" fill="none" stroke={B1} strokeWidth="1.15" strokeLinecap="round" opacity="0.62" />
          <path d="M6.4 6L6.6 9.5" fill="none" stroke={G1} strokeWidth="1.0" strokeLinecap="round" opacity="0.46" />
          <path d="M18 8L15.2 -2.5M18 8L18.4 -5M18 8L21.8 -1.8" fill="none" stroke={B1} strokeWidth="1.15" strokeLinecap="round" opacity="0.62" />
          <path d="M18 30L15.2 19.5M18 30L18.4 17M18 30L21.8 20.2" fill="none" stroke={B1} strokeWidth="1.15" strokeLinecap="round" opacity="0.62" />
          <path d="M18.4 17L18.6 20.5" fill="none" stroke={G1} strokeWidth="1.0" strokeLinecap="round" opacity="0.46" />
        </pattern>
      );
    case "turf":
      return (
        <pattern {...common} width="10" height="10">
          <path d="M10 0L0 0 0 10" fill="none" stroke={B1} strokeWidth="0.9" opacity="0.52" />
          <circle cx="5" cy="5" r="0.65" fill={B2} opacity="0.34" />
        </pattern>
      );
    case "dirt":
      return (
        <pattern {...common} width="26" height="26">
          <circle cx="5" cy="6" r="1.4" fill={G1} opacity="0.52" />
          <circle cx="18" cy="4" r="1.0" fill={B1} opacity="0.48" />
          <circle cx="12" cy="14" r="1.6" fill={G2} opacity="0.48" />
          <circle cx="22" cy="17" r="1.1" fill={G1} opacity="0.46" />
          <circle cx="4" cy="21" r="1.15" fill={B1} opacity="0.46" />
          <circle cx="15" cy="23" r="0.95" fill={G2} opacity="0.44" />
        </pattern>
      );
    case "sand":
      return (
        <pattern {...common} width="12" height="12">
          <circle cx="2" cy="2" r="0.7" fill={G1} opacity="0.6" />
          <circle cx="6.5" cy="1.5" r="0.6" fill={G1} opacity="0.45" />
          <circle cx="10.5" cy="3.5" r="0.7" fill={G2} opacity="0.58" />
          <circle cx="4" cy="5.5" r="0.65" fill={G1} opacity="0.52" />
          <circle cx="8.5" cy="6.5" r="0.7" fill={G1} opacity="0.6" />
          <circle cx="1.5" cy="8.5" r="0.65" fill={G2} opacity="0.5" />
          <circle cx="5.5" cy="10" r="0.7" fill={G1} opacity="0.58" />
          <circle cx="10" cy="10.5" r="0.6" fill={G1} opacity="0.48" />
        </pattern>
      );
    case "clay":
      return (
        <pattern {...common} width="20" height="14">
          <line x1="2" y1="3.5" x2="9.5" y2="3.5" stroke={G1} strokeWidth="1.35" strokeLinecap="round" opacity="0.56" />
          <line x1="13.5" y1="3.5" x2="18.5" y2="3.5" stroke={G2} strokeWidth="1.2" strokeLinecap="round" opacity="0.44" />
          <line x1="0" y1="10.5" x2="3.5" y2="10.5" stroke={G1} strokeWidth="1.35" strokeLinecap="round" opacity="0.52" />
          <line x1="7.5" y1="10.5" x2="15.5" y2="10.5" stroke={G1} strokeWidth="1.35" strokeLinecap="round" opacity="0.56" />
          <line x1="18.5" y1="10.5" x2="20" y2="10.5" stroke={G1} strokeWidth="1.35" strokeLinecap="round" opacity="0.52" />
        </pattern>
      );
    case "concrete":
      return (
        <pattern {...common} width="34" height="34">
          <path d="M34 0L0 0 0 34" fill="none" stroke={B2} strokeWidth="0.9" opacity="0.44" />
          <polygon points="8,11 11.5,9.5 10.2,13.5" fill={B2} opacity="0.52" />
          <polygon points="24,22 28,23.5 25,26.5" fill={B2} opacity="0.48" />
          <polygon points="16,28 19,27 18,30.2" fill={B1} opacity="0.48" />
          <circle cx="24" cy="9" r="0.9" fill={B2} opacity="0.5" />
          <circle cx="17" cy="17" r="0.85" fill={B1} opacity="0.48" />
          <circle cx="7" cy="25" r="0.9" fill={B2} opacity="0.46" />
        </pattern>
      );
    case "snow":
      return (
        <pattern {...common} width="24" height="24">
          <circle cx="6" cy="6" r="2.7" fill="none" stroke={B2} strokeWidth="1.05" opacity="0.62" />
          <circle cx="18" cy="8" r="1.9" fill="none" stroke={B2} strokeWidth="1.0" opacity="0.52" />
          <circle cx="11" cy="18" r="2.3" fill="none" stroke={B2} strokeWidth="1.05" opacity="0.58" />
          <circle cx="21" cy="20" r="1.6" fill="none" stroke={B1} strokeWidth="0.95" opacity="0.48" />
        </pattern>
      );
    case "ice":
      return (
        <pattern {...common} width="44" height="44">
          <path d="M0 36L13 24L25 26L44 8M13 24L18 9L30 0M25 26L34 39L44 36" fill="none" stroke={B2} strokeWidth="1.1" strokeLinejoin="miter" opacity="0.64" />
          <path d="M0 12L10 18L18 9M30 44L34 39" fill="none" stroke={B1} strokeWidth="0.8" opacity="0.42" />
        </pattern>
      );
    case "mud":
      return (
        <pattern {...common} width="28" height="16">
          <path d="M0 4.5Q7 1 14 4.5T28 4.5" fill="none" stroke={G2} strokeWidth="1.35" opacity="0.56" />
          <path d="M0 12.5Q7 16 14 12.5T28 12.5" fill="none" stroke={B1} strokeWidth="1.2" opacity="0.48" />
        </pattern>
      );
    case "rubber":
      return (
        <pattern {...common} width="18" height="18">
          <rect x="2.2" y="2.5" width="3.4" height="2.4" rx="1.1" transform="rotate(-18 3.9 3.7)" fill={B1} opacity="0.62" />
          <rect x="11.2" y="3.2" width="3.2" height="2.6" rx="1.2" transform="rotate(22 12.8 4.5)" fill={B2} opacity="0.46" />
          <rect x="6.4" y="9.2" width="3.6" height="2.5" rx="1.1" transform="rotate(12 8.2 10.4)" fill={G1} opacity="0.44" />
          <rect x="13.2" y="12.2" width="3.3" height="2.5" rx="1.1" transform="rotate(-25 14.8 13.4)" fill={B1} opacity="0.58" />
          <rect x="1.6" y="13.4" width="3.0" height="2.4" rx="1.1" transform="rotate(28 3.1 14.6)" fill={B2} opacity="0.5" />
        </pattern>
      );
    case "metallic":
      return (
        <pattern {...common} width="14" height="14" patternTransform="rotate(-45)">
          <line x1="0" y1="2.5" x2="14" y2="2.5" stroke={B2} strokeWidth="1.2" opacity="0.58" />
          <line x1="0" y1="6" x2="14" y2="6" stroke={B1} strokeWidth="0.7" opacity="0.38" />
          <line x1="0" y1="10.5" x2="14" y2="10.5" stroke={G1} strokeWidth="0.9" opacity="0.42" />
        </pattern>
      );
    case "flesh":
      return (
        <pattern {...common} width="34" height="34">
          <path d="M5 9C4 4.5 10.5 2.5 14 5.5C17.2 8.2 15.8 14.5 11.2 15C6.8 15.4 5.8 12.6 5 9Z" fill={G2} fillOpacity="0.11" stroke={G2} strokeWidth="1.1" opacity="0.62" />
          <path d="M20 7C21 3 28.5 3.5 30.5 8C32.2 12 28.5 17 24 16.5C19.5 16 19.2 10.5 20 7Z" fill={B1} fillOpacity="0.09" stroke={G2} strokeWidth="1.05" opacity="0.54" />
          <path d="M9 24.5C9.5 20 17 18.5 21 22C24.5 25 22.5 31 16.5 31.2C11 31.4 8.5 28.5 9 24.5Z" fill={G2} fillOpacity="0.11" stroke={G2} strokeWidth="1.1" opacity="0.62" />
          <path d="M27.5 22C29.5 19.5 33.5 21.5 33 25.5C32.5 29.5 27.5 30.5 26 27.5C24.8 25 26 23.8 27.5 22Z" fill="none" stroke={B2} strokeWidth="0.95" opacity="0.45" />
        </pattern>
      );
    case "mirror":
      return (
        <pattern {...common} width="42" height="42" patternTransform="rotate(-35)">
          <rect x="4" y="0" width="11" height="42" fill={B2} opacity="0.17" />
          <line x1="6.5" y1="0" x2="6.5" y2="42" stroke="#dceeff" strokeWidth="1.1" opacity="0.62" />
          <line x1="12.5" y1="0" x2="12.5" y2="42" stroke={G1} strokeWidth="0.8" opacity="0.4" />
          <rect x="26" y="0" width="5" height="42" fill={B2} opacity="0.11" />
          <line x1="27.5" y1="0" x2="27.5" y2="42" stroke={B2} strokeWidth="0.75" opacity="0.45" />
        </pattern>
      );
    case "dust":
    default:
      return (
        <pattern {...common} width="32" height="32">
          <circle cx="4" cy="7" r="0.75" fill={B2} opacity="0.58" />
          <line x1="13" y1="4" x2="15.2" y2="5.4" stroke={G1} strokeWidth="0.95" strokeLinecap="round" opacity="0.55" />
          <circle cx="26" cy="9" r="0.65" fill={G2} opacity="0.52" />
          <line x1="8" y1="18" x2="10.4" y2="16.8" stroke={B2} strokeWidth="0.9" strokeLinecap="round" opacity="0.5" />
          <circle cx="20" cy="17" r="0.8" fill={B2} opacity="0.48" />
          <line x1="25" y1="24" x2="27.5" y2="25.2" stroke={G1} strokeWidth="0.9" strokeLinecap="round" opacity="0.52" />
          <circle cx="13" cy="27" r="0.7" fill={G2} opacity="0.45" />
          <circle cx="3" cy="29" r="0.6" fill={B1} opacity="0.4" />
        </pattern>
      );
  }
}

/** Surface card swatch: outfield blue under the surface hatch. */
export function SurfaceSwatch({ surface, width = 320, height = 68 }: { surface: string; width?: number; height?: number }) {
  const patId = useSvgId("dirt-top");
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <HatchPattern surface={surface} id={patId} />
      </defs>
      <rect width={width} height={height} fill={PARK_PALETTE.outfield} />
      <rect width={width} height={height} fill={`url(#${patId})`} opacity="0.82" />
    </svg>
  );
}
