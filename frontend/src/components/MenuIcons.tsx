// Outline icons for the ⋯ sheet's Spotify options. Decorative: the rows carry the labels.

const stroke = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
} as const;

export function Queue() {
  return (
    <svg {...stroke}>
      <rect x="4" y="4" width="16" height="4.5" rx="2.25" />
      <path d="M4 13h16M4 18h16" />
    </svg>
  );
}

export function Jam() {
  return (
    <svg {...stroke}>
      <circle cx="9" cy="10" r="2.2" />
      <circle cx="15.5" cy="10.5" r="1.8" />
      <path d="M5.5 16.5c.7-1.8 2-2.8 3.5-2.8s2.8 1 3.5 2.8M13 15.2c.7-.9 1.6-1.4 2.5-1.4 1.3 0 2.4.9 3 2.4" />
      <path d="M3.5 12a8.5 8.5 0 0 1 14.5-6" />
      <path d="M18.5 3v3.3h-3.3" />
    </svg>
  );
}

export function Radio() {
  return (
    <svg {...stroke}>
      <circle cx="12" cy="12" r="1.6" />
      <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
    </svg>
  );
}

export function Album() {
  return (
    <svg {...stroke}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.5" />
    </svg>
  );
}

export function Artist() {
  return (
    <svg {...stroke}>
      <circle cx="10" cy="8.5" r="4" />
      <path d="M3.5 20c.5-3.5 3.1-5.5 6.5-5.5 1.2 0 2.3.3 3.2.8" />
      <path d="M18 12.5v6.2" />
      <circle cx="16.6" cy="18.8" r="1.4" />
      <path d="M18 12.5l2.5 1" />
    </svg>
  );
}

export function SongDna() {
  return (
    <svg {...stroke}>
      <path d="M8 3.5c0 4.5 8 4 8 8.5s-8 4-8 8.5" />
      <path d="M16 3.5c0 4.5-8 4-8 8.5s8 4 8 8.5" />
    </svg>
  );
}

export function Ticket() {
  return (
    <svg {...stroke}>
      <path d="M3.5 6.5h17v3a2.5 2.5 0 0 0 0 5v3h-17v-3a2.5 2.5 0 0 0 0-5z" />
      <path d="M9.5 6.5v11" strokeDasharray="1.5 2" />
    </svg>
  );
}

export function Credits() {
  return (
    <svg {...stroke}>
      <path d="M4 6h8M4 10.5h5M4 15h8M4 19.5h16" />
      <path d="M16 15V6l4-1v8" />
      <circle cx="14.6" cy="15" r="1.4" />
      <circle cx="18.6" cy="13" r="1.4" />
    </svg>
  );
}

export function Timer() {
  return (
    <svg {...stroke}>
      <circle cx="12" cy="13.5" r="7" />
      <path d="M12 13.5V9.5M10 3h4M18 6.5l1.2-1.2" />
    </svg>
  );
}

export function Dj() {
  return (
    <svg {...stroke}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5c-2.5 3.2-3.2 6-2.4 8.5s3.6 4.4 8.6 5" />
    </svg>
  );
}

export function Commentary() {
  return (
    <svg {...stroke}>
      <path d="M4 4.5h16v11.5h-6l-2 3-2-3H4z" />
      <path d="M9 9v3M12 8v5M15 9v3" />
    </svg>
  );
}

export function Code() {
  return (
    <svg {...stroke}>
      <path d="M4 10v4M7 7v10M10 9v6M13 5v14M16 8v8M19 10.5v3" />
    </svg>
  );
}

export function ChevronRight() {
  return (
    <svg {...stroke} width={20} height={20} strokeWidth={2}>
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}
