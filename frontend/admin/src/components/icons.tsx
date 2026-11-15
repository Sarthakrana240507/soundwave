import type { SVGProps } from 'react';

const paths = {
  home: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  search: 'M11 4a7 7 0 1 0 4.2 12.6l4.6 4.6 1.4-1.4-4.6-4.6A7 7 0 0 0 11 4z',
  library: 'M4 4h3v16H4zM9 4h3v16H9zM14.5 5.5l2.9-.8 3.6 14.6-2.9.8z',
  crown: 'M3 8l4 4 5-7 5 7 4-4-2 11H5z',
  play: 'M7 4v16l13-8z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  next: 'M5 4l11 8-11 8zM18 4h2v16h-2z',
  prev: 'M19 4L8 12l11 8zM4 4h2v16H4z',
  shuffle: 'M16 3h5v5l-1.8-1.8L4 21.4 2.6 20 17.8 4.8zM3 4.4L4.4 3l5.2 5.2-1.4 1.4zM15 14l1.4-1.4 3.8 3.8L21 15.6V21h-5.4l1.8-1.8z',
  repeat: 'M7 7h10v3l4-4-4-4v3H5v6h2zM17 17H7v-3l-4 4 4 4v-3h12v-6h-2z',
  heart: 'M12 21s-8-5.3-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.7-8 11-8 11z',
  volume: 'M4 9v6h4l5 4V5L8 9zM16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12',
  mute: 'M4 9v6h4l5 4V5L8 9zM16 9l5 6M21 9l-5 6',
  queue: 'M3 6h12v2H3zM3 11h12v2H3zM3 16h8v2H3zM17 12v7l5-3.5z',
  plus: 'M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7z',
  more: 'M5 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM19 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  bell: 'M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6zM10 19a2 2 0 0 0 4 0z',
  user: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM4 21a8 8 0 0 1 16 0z',
  users: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 20a7 7 0 0 1 14 0zM17 11a3 3 0 1 0 0-6M17 14a6 6 0 0 1 5 6h-3',
  settings: 'M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM10.5 2h3l.5 2.6 2 .9 2.2-1.5 2.1 2.1-1.5 2.2.9 2 2.6.5v3l-2.6.5-.9 2 1.5 2.2-2.1 2.1-2.2-1.5-2 .9-.5 2.6h-3l-.5-2.6-2-.9-2.2 1.5-2.1-2.1 1.5-2.2-.9-2L2 13.5v-3l2.6-.5.9-2L4 5.8l2.1-2.1L8.3 5.2l2-.9z',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4',
  close: 'M6 6l12 12M18 6L6 18',
  chevronDown: 'M5 9l7 7 7-7',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  share: 'M18 8a3 3 0 1 0-2.8-4M6 15a3 3 0 1 0 0-6M18 21a3 3 0 1 0-2.8-4M8.6 10.5l6.8-4M8.6 13.5l6.8 4',
  lyrics: 'M4 5h16M4 10h10M4 15h16M4 20h8',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v3M12 20v3M1 12h3M20 12h3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  moon: 'M21 13.5A8.5 8.5 0 1 1 10.5 3a7 7 0 0 0 10.5 10.5z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  radio: 'M3 9h18v11H3zM7 9l10-5M8 14.5a2 2 0 1 0 0 .01M13 13h5M13 16h5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
} as const;
export type IconName = keyof typeof paths;
const stroke = new Set<IconName>(['volume', 'mute', 'mic', 'close', 'chevronDown', 'share', 'lyrics', 'sun', 'check', 'radio', 'trash', 'edit', 'users']);

export function Icon({ name, size = 20, fill = false, ...p }: { name: IconName; size?: number; fill?: boolean } & Omit<SVGProps<SVGSVGElement>, 'fill'>) {
  const isStroke = stroke.has(name) || (name === 'heart' && !fill);
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false" fill={isStroke ? 'none' : 'currentColor'} stroke={isStroke ? 'currentColor' : 'none'} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...p}>
      <path d={paths[name]} />
    </svg>
  );
}
