import type { CSSProperties, ReactNode } from 'react';

const glyphs = {
  menu: <path d="M3 4.6h10M3 8h10M3 11.4h10" />,
  file: (
    <>
      <path d="M4 2.6h4.2L11.8 6v7.4H4z" />
      <path d="M8.2 2.7V6h3.4" />
    </>
  ),
  eye: (
    <>
      <path d="M1.8 8S4.1 3.8 8 3.8 14.2 8 14.2 8 11.9 12.2 8 12.2 1.8 8 1.8 8Z" />
      <circle cx="8" cy="8" r="2.1" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M3.2 3.2 12.8 12.8" />
      <path d="M6.3 4.3A7.2 7.2 0 0 1 8 3.8c3.9 0 6.2 4.2 6.2 4.2a12.6 12.6 0 0 1-2.1 2.7" />
      <path d="M4.1 5.4A12.9 12.9 0 0 0 1.8 8s2.3 4.2 6.2 4.2c.7 0 1.4-.13 2-.36" />
    </>
  ),
  image: (
    <>
      <rect x="2.2" y="3.2" width="11.6" height="9.6" rx="2" />
      <path d="M2.6 10.4 5.9 7.5l2.3 2.1 2-1.8 3.2 2.8" />
      <circle cx="10.6" cy="6.3" r="1" />
    </>
  ),
  plus: <path d="M8 3.25v9.5M3.25 8h9.5" />,
  arrowUp: <path d="M8 13V3.6m0 0L4.2 7.4M8 3.6l3.8 3.8" />,
  stop: <rect x="5.2" y="5.2" width="5.6" height="5.6" rx="1.4" />,
  chevronLeft: <path d="M10 3.5 5.5 8l4.5 4.5" />,
  chevronDown: <path d="M3.5 6 8 10.5 12.5 6" />,
  globe: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.6 8h10.8M8 2.5c1.55 1.6 2.35 3.4 2.35 5.5S9.55 12.4 8 13.5C6.45 11.9 5.65 10.1 5.65 8S6.45 4.1 8 2.5Z" />
    </>
  ),
  settings: (
    <>
      <path d="M2.5 5.25h3.1M9.4 5.25h4.1M2.5 10.75h4.1M9.4 10.75h4.1" />
      <circle cx="7.5" cy="5.25" r="1.5" />
      <circle cx="8.5" cy="10.75" r="1.5" />
    </>
  ),
  check: <path d="M3.5 8.4 6.4 11.3 12.5 4.8" />,
  trash: (
    <>
      <path d="M2.9 4.6h10.2M6.4 4.6V3.2h3.2v1.4M4.4 4.6l.65 8.2h5.9l.65-8.2" />
      <path d="M6.8 6.8v3.6M9.2 6.8v3.6" />
    </>
  ),
  refresh: <path d="M13.2 8a5.2 5.2 0 1 1-1.7-3.85M13.2 2.9v3.2h-3.2" />,
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  sparkle: (
    <path
      fill="currentColor"
      stroke="none"
      d="M8 1.6c.55 3.05 2.8 5.3 5.85 5.85C10.8 8 8.55 10.25 8 13.3 7.45 10.25 5.2 8 2.15 7.45 5.2 6.9 7.45 4.65 8 1.6Z"
    />
  ),
  message: <path d="M13.5 8.4c0 2.6-2.5 4.7-5.5 4.7-.75 0-1.5-.13-2.15-.37L2.6 13.4l1.04-2.5A4.5 4.5 0 0 1 2.5 8.4c0-2.6 2.46-4.7 5.5-4.7s5.5 2.1 5.5 4.7Z" />,
  external: <path d="M6.5 3.5h6v6M12.5 3.5 5 11" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof glyphs;

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}

export function Icon({ name, size = 16, className, style }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden="true"
      focusable="false"
    >
      {glyphs[name]}
    </svg>
  );
}

export function Logo({ size = 20, radius }: { size?: number; radius?: number }) {
  return (
    <span
      className="logo"
      style={{ width: size, height: size, borderRadius: radius ?? Math.round(size * 0.3) }}
    >
      {/* The mark: a page and the aside strip beside it. */}
      <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
        <rect x="3.25" y="4.25" width="4.5" height="8" rx="1.25" fill="currentColor" opacity="0.82" />
        <rect x="8.75" y="3.25" width="4.25" height="9.5" rx="1.6" fill="currentColor" />
      </svg>
    </span>
  );
}