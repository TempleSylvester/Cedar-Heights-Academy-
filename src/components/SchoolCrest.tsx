export function SchoolCrest({ light = false, size = 32 }: { light?: boolean; size?: number }) {
  const outer = light ? '#F8C42F' : '#4B1FA6';
  const fill = light ? 'rgba(255,255,255,0.14)' : '#EFEAFC';
  const accent = light ? '#F8C42F' : '#5E2FD6';
  const inner = light ? '#28115B' : '#F5B71A';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M18 3L5 8V17.5C5 25.1 10.5 31.1 18 33C25.5 31.1 31 25.1 31 17.5V8L18 3Z"
        stroke={outer}
        strokeWidth="2.2"
        fill={fill}
      />
      <path d="M18 9.5L24.5 22H11.5L18 9.5Z" fill={accent} />
      <circle cx="18" cy="18.2" r="2.6" fill={inner} />
      <line x1="12" y1="25.5" x2="24" y2="25.5" stroke={outer} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
