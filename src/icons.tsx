import React from 'react';

type P = React.SVGProps<SVGSVGElement> & { size?: number };
const I = ({ size = 16, children, ...p }: P & { children: React.ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" {...p}>{children}</svg>
);

export const IconPlus = (p: P) => <I {...p}><path d="M12 5v14M5 12h14" /></I>;
export const IconPlusCircle = (p: P) => <I {...p}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></I>;
export const IconMonitor = (p: P) => <I {...p}><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></I>;
export const IconSparkle = (p: P) => <I {...p}><path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z" /></I>;
export const IconPlug = (p: P) => <I {...p}><path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5" /></I>;
export const IconClock = (p: P) => <I {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 3" /></I>;
export const IconGlobe = (p: P) => <I {...p}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a13.5 13.5 0 0 1 0 18M12 3a13.5 13.5 0 0 0 0 18" /></I>;
export const IconFolder = (p: P) => <I {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></I>;
export const IconChevronDown = (p: P) => <I {...p}><path d="M6 9l6 6 6-6" /></I>;
export const IconChevronRight = (p: P) => <I {...p}><path d="M9 6l6 6-6 6" /></I>;
export const IconShield = (p: P) => <I {...p}><path d="M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6z" /></I>;
export const IconArrowUp = (p: P) => <I {...p}><path d="M12 19V5M5 12l7-7 7 7" /></I>;
export const IconStop = (p: P) => <I {...p}><rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none" /></I>;
export const IconTrash = (p: P) => <I {...p}><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></I>;
export const IconEdit = (p: P) => <I {...p}><path d="M17 3l4 4L8 20l-5 1 1-5z" /></I>;
export const IconPlay = (p: P) => <I {...p}><path d="M7 5l12 7-12 7z" /></I>;
export const IconX = (p: P) => <I {...p}><path d="M6 6l12 12M18 6L6 18" /></I>;
export const IconSidebar = (p: P) => <I {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></I>;
export const IconAttach = (p: P) => <I {...p}><path d="M21 12.5l-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8l8.5-8.5a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.85 1.85 0 0 1-2.6-2.6l7.8-7.8" /></I>;
export const IconSettings = (p: P) => <I {...p}><circle cx="12" cy="12" r="3" /><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2-1.2L14 3h-4l-.6 2.7a7 7 0 0 0-2 1.2l-2.3-1-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2 1.2L10 21h4l.6-2.7a7 7 0 0 0 2-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z" /></I>;
export const IconTerminal = (p: P) => <I {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 9l3 3-3 3M12 15h5" /></I>;
export const IconFile = (p: P) => <I {...p}><path d="M6 2h8l4 4v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" /><path d="M14 2v4h4" /></I>;
export const IconCheck = (p: P) => <I {...p}><path d="M4 12.5l5 5L20 6.5" /></I>;
export const IconCopy = (p: P) => <I {...p}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></I>;
export const IconDot = ({ color, size = 7 }: { color?: string; size?: number }) => (
  <span style={{ width: size, height: size, borderRadius: '50%', background: color || 'var(--accent)', display: 'inline-block', flexShrink: 0 }} />
);
