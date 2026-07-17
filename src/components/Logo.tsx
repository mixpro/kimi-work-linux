import React from 'react';

// The Kimi Work robot mark: blue rounded robot head with a little crown,
// redrawn from the official product artwork as a simple SVG.
export function KimiLogo({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size * 0.82} viewBox="0 0 96 80" fill="none" aria-label="Kimi Work">
      {/* crown */}
      <path d="M38 14l6-8 6 8 8-5-3 9H39l-3-9z" fill="#F5C518" />
      {/* head */}
      <rect x="16" y="18" width="52" height="44" rx="14" fill="#3B82F6" />
      {/* face */}
      <circle cx="34" cy="38" r="4.5" fill="#fff" />
      <circle cx="50" cy="38" r="4.5" fill="#fff" />
      {/* body card */}
      <rect x="44" y="34" width="40" height="34" rx="8" fill="#1E3A8A" />
      <rect x="50" y="41" width="28" height="4" rx="2" fill="#93C5FD" />
      <rect x="50" y="49" width="20" height="4" rx="2" fill="#93C5FD" />
      <text x="50" y="64" fontFamily="system-ui, sans-serif" fontWeight="700" fontSize="9" fill="#fff">WORK</text>
    </svg>
  );
}
