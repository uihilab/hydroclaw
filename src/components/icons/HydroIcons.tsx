import type { SVGProps } from 'react';

// HydroClaw's own icons: drawn on a 24 grid with a 1.5 stroke, square caps and
// mitred joins (straight, like the FluxCell frame), and taken from water
// rather than from generic UI sets.

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 18, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" {...rest}>
      {children}
    </svg>
  );
}

/**
 * The HydroClaw mark in colour (public/hydroclaw-logo.svg): a claw holding a
 * water drop whose surface is a path of data nodes. The claw takes the text
 * colour, so it follows light and dark themes.
 */
export const BrandMark = ({ size = 32, ...rest }: IconProps) => (
  <svg width={size} height={size} viewBox="0 0 128 128" fill="none" aria-hidden="true" {...rest}>
    <defs>
      <linearGradient id="hc-mark-drop" x1="48" y1="38" x2="84" y2="114" gradientUnits="userSpaceOnUse">
        <stop stopColor="#2FA4E0" /><stop offset="1" stopColor="#1667BE" />
      </linearGradient>
      <clipPath id="hc-mark-clip"><path d="M64 34C57 45 39 63 39 82a25 25 0 0 0 50 0C89 63 71 45 64 34z" /></clipPath>
    </defs>
    <rect x="51" y="6" width="26" height="23" rx="7" fill="currentColor" />
    <circle cx="64" cy="17.5" r="4.5" className="fill-background" />
    <path d="M49 24 23 44c-6 4.6-7 10.4-3.6 16.4L34 86M79 24l26 20c6 4.6 7 10.4 3.6 16.4L94 86" stroke="currentColor" strokeWidth={10} strokeLinecap="round" strokeLinejoin="round" />
    <path d="M64 34C57 45 39 63 39 82a25 25 0 0 0 50 0C89 63 71 45 64 34z" fill="url(#hc-mark-drop)" />
    <path clipPath="url(#hc-mark-clip)" d="M36 86C46 76 56 76 64 84S82 92 92 82V112H36z" fill="#0E4E98" />
    <path clipPath="url(#hc-mark-clip)" d="M36 86C46 76 56 76 64 84S82 92 92 82" stroke="#fff" strokeWidth={3.2} strokeLinecap="round" />
    <g fill="#fff" stroke="#14A39A" strokeWidth={2.6}>
      <circle cx="50.8" cy="78.3" r="4.4" /><circle cx="64" cy="84" r="4.4" /><circle cx="77.2" cy="89.7" r="4.4" />
    </g>
  </svg>
);

/** Docs: an open guide. */
export const DocsIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 5h6.5L12 7.5 14.5 5H21v14h-6.5L12 21l-2.5-2H3z" />
    <path d="M12 7.5V21" />
  </Icon>
);

/** Wordmark glyph: two staff gauges joined by a water surface. */
export const MarkIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 3v18M18 3v18" />
    <path d="M3 13c1.5-1.4 3-1.4 4.5 0s3 1.4 4.5 0 3-1.4 4.5 0 3 1.4 4.5 0" />
    <path d="M4 6h2M4 9h2M18 6h2M18 9h2" />
  </Icon>
);

/** Studies: a sheet map with a river. */
export const StudiesIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 5.5 9 3.5l6 2 6-2v15l-6 2-6-2-6 2z" />
    <path d="M9 3.5v15M15 5.5v15" opacity=".35" />
    <path d="M4.5 15c2.5-.5 3-3 5.5-3s3 2.5 5.5 2 3-2.5 4.5-3" />
  </Icon>
);

/** Methods: a hyperedge, two typed inputs into one capability, one output. */
export const MethodsIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="4" width="5" height="4" />
    <rect x="3" y="16" width="5" height="4" />
    <rect x="11" y="10" width="5" height="4" />
    <path d="M8 6h1.5l1.5 5M8 18h1.5l1.5-5M16 12h4.5M18.5 10l2 2-2 2" />
  </Icon>
);

/** Literature: stacked papers with a hydrograph on the top sheet. */
export const LiteratureIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 3h11v16H7z" />
    <path d="M4 6v15h11" />
    <path d="M9.5 13c1.2 0 1.6-5 3-5s1.6 3 3 3" />
  </Icon>
);

/** Benchmark: a result laid over its published reference. */
export const BenchmarkIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 3v18h18" />
    <path d="M6 16 10 10l4 3 5-7" />
    <path d="M6 14.5 10 9l4 2.5 5-6" strokeDasharray="2 2" opacity=".55" />
  </Icon>
);

/** Settings: three sliders. */
export const SettingsIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 6h16M4 12h16M4 18h16" opacity=".45" />
    <path d="M9 4v4M15 10v4M7 16v4" />
  </Icon>
);

/** Study overview: a flood hydrograph above its baseflow. */
export const StudyIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 3v18h18" />
    <path d="M5 17c3 0 4-10 6-10s3 6 9 8" />
    <path d="M5 18.5h15" strokeDasharray="2 2" opacity=".55" />
  </Icon>
);

/** Data sources: a staff gauge at a water line. */
export const GaugeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 3h4v18H9z" />
    <path d="M13 6h-2M13 9h-2M13 12h-2M13 15h-2" />
    <path d="M3 16c1.2-1 2.5-1 3.7 0M15.3 16c1.2-1 2.5-1 3.7 0s2.1 0 2.1 0" />
  </Icon>
);

export const FilesIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M3 5h7l2 2h9v12H3z" />
  </Icon>
);

export const ShellIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="4" width="18" height="16" />
    <path d="m7 9 3 3-3 3M12 15h5" />
  </Icon>
);

/** Source control: a channel that splits and rejoins (a braided reach). */
export const BranchIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7 3v18M7 8c0 4 10 2 10 7v6" />
    <rect x="15" y="3" width="4" height="4" />
  </Icon>
);

export const ComputeIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4" y="4" width="16" height="6" />
    <rect x="4" y="14" width="16" height="6" />
    <path d="M7.5 7h.01M7.5 17h.01M11 7h6M11 17h6" />
  </Icon>
);

/** The agent: a droplet with a spark. */
export const AgentIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M10 3c3.5 4.5 6 7.6 6 10.6A6 6 0 0 1 4 13.6C4 10.6 6.5 7.5 10 3z" />
    <path d="M19 3v4M17 5h4" />
  </Icon>
);

export const PlusIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

export const ThemeIcon = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8" />
    <path d="M12 4v16" />
    <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" />
  </Icon>
);

export const MenuIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
);

export const CloseIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

export const CollapseRightIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3" y="4" width="18" height="16" />
    <path d="M15 4v16" />
  </Icon>
);
