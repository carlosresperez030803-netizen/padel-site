// Pelota del logo, como en la maqueta. Los colores vienen de la marca del club.
export function Ball({ color, line, size = 28 }: { color: string; line: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <circle cx="14" cy="14" r="13" fill={color} />
      <path d="M5 6c6 4 6 12 0 16M23 6c-6 4-6 12 0 16" stroke={line} strokeWidth="2" fill="none" />
    </svg>
  );
}
