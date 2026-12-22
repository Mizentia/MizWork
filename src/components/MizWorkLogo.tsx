import { useId } from 'react';
import { useAnimationStore } from '../store/useAnimationStore';
import { useWorkflowStore } from '../store/useWorkflowStore';

export type MizWorkLogoSize = 'xs' | 'sm' | 'md' | 'lg';

interface MizWorkLogoProps {
  size?: MizWorkLogoSize;
  showWordmark?: boolean;
  showTagline?: boolean;
  wordmarkClassName?: string;
  animated?: boolean;
  className?: string;
}

const SIZE_MAP: Record<MizWorkLogoSize, { box: string; text: string; tagline: string }> = {
  xs: {
    box: 'h-6 w-6 rounded-lg',
    text: 'text-sm',
    tagline: 'text-[9px]',
  },
  sm: {
    box: 'h-7.5 w-7.5 rounded-xl',
    text: 'text-sm',
    tagline: 'text-[10px]',
  },
  md: {
    box: 'h-8.5 w-8.5 rounded-xl',
    text: 'text-[15px]',
    tagline: 'text-[10px]',
  },
  lg: {
    box: 'h-11 w-11 rounded-2xl',
    text: 'text-lg',
    tagline: 'text-[11px]',
  },
};

export function MizWorkLogo({
  size = 'md',
  showWordmark = false,
  showTagline = false,
  wordmarkClassName = '',
  animated = true,
  className = '',
}: MizWorkLogoProps) {
  const animationsActive = useAnimationStore((s) => s.animationsActive);
  const language = useWorkflowStore((s) => s.language);
  const effectiveAnimated = animated && animationsActive;
  const uid = useId().replace(/:/g, '');
  const lightBgId = `mw-lbg-${uid}`;
  const darkBgId = `mw-dbg-${uid}`;
  const darkStrokeId = `mw-dstroke-${uid}`;
  const pulseId = `mw-pulse-${uid}`;
  const metrics = SIZE_MAP[size];

  return (
    <span className={`group inline-flex select-none items-center gap-2.5 ${className}`}>
      <span
        className={`mizwork-logo-badge relative flex shrink-0 items-center justify-center ${metrics.box}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 64 64" fill="none" className="h-full w-full">
          <defs>
            <linearGradient id={lightBgId} x1="4" y1="2" x2="60" y2="62" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#4338ca" />
              <stop offset="52%" stopColor="#7c3aed" />
              <stop offset="100%" stopColor="#06b6d4" />
            </linearGradient>

            <linearGradient id={darkBgId} x1="4" y1="2" x2="60" y2="62" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="55%" stopColor="#1e1b4b" />
              <stop offset="100%" stopColor="#0e3a5c" />
            </linearGradient>

            <linearGradient id={darkStrokeId} x1="16" y1="20" x2="48" y2="46" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#818cf8" />
              <stop offset="50%" stopColor="#c084fc" />
              <stop offset="100%" stopColor="#38bdf8" />
            </linearGradient>

            <linearGradient id={pulseId} x1="16" y1="20" x2="48" y2="46" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
              <stop offset="50%" stopColor="#a5f3fc" stopOpacity="1" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.95" />
            </linearGradient>
          </defs>

          {/* Light mode squircle background */}
          <rect
            x="0"
            y="0"
            width="64"
            height="64"
            rx="16"
            fill={`url(#${lightBgId})`}
            className="dark:hidden"
          />

          {/* Dark mode obsidian-indigo glass background */}
          <rect
            x="0"
            y="0"
            width="64"
            height="64"
            rx="16"
            fill={`url(#${darkBgId})`}
            className="hidden dark:block"
          />

          {/* Subtle top-left glass highlight */}
          <path
            d="M16 1.5H48C56 1.5 62.5 8 62.5 16V24C48 18 24 18 1.5 26V16C1.5 8 8 1.5 16 1.5Z"
            fill="#ffffff"
            className="[fill-opacity:0.14] dark:[fill-opacity:0.08]"
          />

          {/* Subtle workflow grid dots */}
          <g className="fill-white [fill-opacity:0.2] dark:fill-indigo-300 dark:[fill-opacity:0.25]">
            <circle cx="15" cy="14" r="1.15" />
            <circle cx="32" cy="14" r="1.15" />
            <circle cx="49" cy="14" r="1.15" />
            <circle cx="15" cy="50" r="1.15" />
            <circle cx="32" cy="50" r="1.15" />
            <circle cx="49" cy="50" r="1.15" />
          </g>

          {/* Base architectural "M" workflow path */}
          <path
            d="M16 45 V21 L32 36.5 L48 21 V45"
            stroke="#ffffff"
            strokeOpacity="0.96"
            strokeWidth="4.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="dark:hidden"
          />
          <path
            d="M16 45 V21 L32 36.5 L48 21 V45"
            stroke={`url(#${darkStrokeId})`}
            strokeWidth="4.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="hidden dark:block"
          />

          {/* Animated energy flow trace along the "M" */}
          {effectiveAnimated && (
            <path
              d="M16 45 V21 L32 36.5 L48 21 V45"
              stroke={`url(#${pulseId})`}
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="mizwork-flow-pulse opacity-85 dark:opacity-100"
            />
          )}

          {/* Connected workflow vertex nodes */}
          <circle
            cx="16"
            cy="45"
            r="3.2"
            strokeWidth="1.6"
            className="fill-indigo-700 stroke-white dark:fill-slate-900 dark:stroke-indigo-300"
          />
          <circle
            cx="16"
            cy="21"
            r="3.2"
            strokeWidth="1.6"
            className="fill-violet-700 stroke-white dark:fill-slate-900 dark:stroke-violet-300"
          />
          <circle
            cx="48"
            cy="21"
            r="3.2"
            strokeWidth="1.6"
            className="fill-cyan-600 stroke-white dark:fill-slate-900 dark:stroke-cyan-300"
          />
          <circle
            cx="48"
            cy="45"
            r="3.2"
            strokeWidth="1.6"
            className="fill-cyan-700 stroke-white dark:fill-slate-900 dark:stroke-sky-300"
          />

          {/* Center nexus node */}
          <circle
            cx="32"
            cy="36.5"
            r="4.4"
            strokeWidth="1.8"
            className="fill-cyan-500 stroke-white dark:fill-cyan-400 dark:stroke-slate-900"
          />
          <circle
            cx="32"
            cy="36.5"
            r="1.7"
            className={`fill-white ${effectiveAnimated ? 'mizwork-node-core' : ''}`}
          />
        </svg>

        {effectiveAnimated && <span className="mizwork-logo-sheen" />}
      </span>

      {showWordmark && (
        <span className={`min-w-0 leading-tight ${wordmarkClassName}`}>
          <span
            className={`font-display block truncate font-extrabold tracking-tight ${metrics.text}`}
          >
            <span className="text-slate-900 dark:text-white">Miz</span>
            <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-cyan-500 bg-clip-text text-transparent dark:from-indigo-400 dark:via-violet-400 dark:to-cyan-300">
              Work
            </span>
          </span>
          {showTagline && (
            <span
              className={`block truncate font-medium text-slate-400 dark:text-slate-400 ${metrics.tagline}`}
            >
              {language === 'bn' ? 'ওয়ার্কফ্লো স্টুডিও' : 'Workflow Studio'}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
