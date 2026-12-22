// Original inline SVG stroke icons (no emoji UI icons anywhere).
const PATHS: Record<string, React.ReactNode> = {
  home: <><path d="M4 11.5 12 4l8 7.5" /><path d="M6 10v9h12v-9" /><path d="M10 19v-5h4v5" /></>,
  check: <><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M8 3v4M16 3v4M4 10h16" /><path d="m9 15 2 2 4-4" /></>,
  wallet: <><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10h18" /><circle cx="16.5" cy="14.5" r="1" fill="currentColor" /></>,
  people: <><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19c.6-3 2.8-4.5 5.5-4.5S13.9 16 14.5 19" /><circle cx="17" cy="9" r="2.6" /><path d="M16 14.6c2.3.2 3.9 1.6 4.4 4" /></>,
  chart: <><path d="M4 20V10M10 20V4M16 20v-8M21 20H3" /></>,
  settings: <><path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1" /><circle cx="16" cy="7" r="2.2" /><circle cx="10" cy="12" r="2.2" /><circle cx="18" cy="17" r="2.2" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.5 4.5l1.4 1.4M18.1 18.1l1.4 1.4M19.5 4.5l-1.4 1.4M5.9 18.1l-1.4 1.4" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  chat: <><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-5.2A8 8 0 1 1 21 12Z" /><path d="M8.5 10.5h7M8.5 13.5h4.5" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" /></>,
  file: <><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5M10 13h5M10 17h5" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-3.8-3.8" /></>,
  bell: <><path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15Z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" /></>,
  lock: <><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /><circle cx="12" cy="15.5" r="1.2" fill="currentColor" /></>,
  camera: <><rect x="3" y="7" width="18" height="13" rx="3" /><circle cx="12" cy="13.5" r="3.5" /><path d="M8.5 7 10 4h4l1.5 3" /></>,
  download: <><path d="M12 4v11M7 11l5 5 5-5M4 20h16" /></>,
  upload: <><path d="M12 15V4M7 8l5-5 5 5M4 20h16" /></>,
  calendar: <><rect x="4" y="5" width="16" height="15" rx="3" /><path d="M8 3v4M16 3v4M4 10h16" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5l3.5 2" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" /></>,
  cloud: <path d="M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 12 3.8 3.8 0 0 0 7 18Z" />,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /></>,
  user: <><circle cx="12" cy="8" r="3.6" /><path d="M5 20c.8-3.4 3.6-5 7-5s6.2 1.6 7 5" /></>,
  box: <><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z" /><path d="m4 7.5 8 4.5 8-4.5M12 12v9" /></>,
  alert: <><path d="M12 4 21 20H3Z" /><path d="M12 10v4M12 17.2v.3" /></>,
  edit: <><path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17Z" /><path d="m13.5 6.5 3 3" /></>,
  database: <><ellipse cx="12" cy="5.5" rx="8" ry="2.8" /><path d="M4 5.5v13c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8v-13" /><path d="M4 12c0 1.5 3.6 2.8 8 2.8s8-1.3 8-2.8" /></>,
  arrowDown: <path d="M12 4v13M6 12l6 6 6-6" />,
  arrowUp: <path d="M12 20V7M6 12l6-6 6 6" />,
  hand: <><path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11m0-5.5v-1a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v7m0-4a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-7 7h-1c-2.8 0-4.3-1-6-3.6L4.6 14a1.6 1.6 0 0 1 2.6-1.7L8 13.5" /></>,
  crown: <><path d="m3.5 8 4.5 3.5L12 5l4 6.5L20.5 8 19 18H5Z" /><path d="M5.5 21h13" /></>,
  mail: <><rect x="3" y="5.5" width="18" height="13" rx="2.5" /><path d="m4 7 8 6 8-6" /></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 3v5h-5" /></>,
  bolt: <path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5Z" />,
};

export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return (
    <svg className="ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name] ?? PATHS.file}
    </svg>
  );
}

/** Original logo mark: open ledger book with amber bookmark/coin. */
export function Logo({ size = 42 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id="lg-teal" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#14B8A6" /><stop offset="1" stopColor="#0B5A52" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill="#0E9F7E" />
      <path d="M24 13c-3-2.4-7-3.2-11-2.6v22c4-.6 8 .2 11 2.6 3-2.4 7-3.2 11-2.6v-22c-4-.6-8 .2-11 2.6Z" fill="#fff" />
      <path d="M24 13v22" stroke="#0F766E" strokeWidth="2" />
      <path d="M16.5 17.5h4M16.5 22h4M27.5 17.5h4M27.5 22h4" stroke="#99D5CC" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="35" cy="35" r="7" fill="#F59E0B" stroke="#fff" strokeWidth="2.4" />
      <path d="M32.6 35h4.8M35 32.6v4.8" stroke="#7C4A03" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

const AVATAR_COLORS = ['linear-gradient(135deg,#2DD4BF,#0B7A6B)','linear-gradient(135deg,#60A5FA,#2563EB)','linear-gradient(135deg,#FCD34D,#EA580C)','linear-gradient(135deg,#A78BFA,#7C3AED)','linear-gradient(135deg,#FB7185,#E11D48)','linear-gradient(135deg,#38BDF8,#0284C7)','linear-gradient(135deg,#4ADE80,#059669)','linear-gradient(135deg,#FB923C,#C2410C)'];
export function Avatar({ name }: { name: string }) {
  let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return <div className="avatar" style={{ background: AVATAR_COLORS[h % AVATAR_COLORS.length] }}>{name.trim().slice(0, 1) || '?'}</div>;
}
