export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="20" cy="20" r="14.5" strokeDasharray="6.6 4" />
        <path d="M20 1.5v8M20 30.5v8M1.5 20h8M30.5 20h8" strokeLinecap="square" />
        <path d="M10.5 20c2.9-4.4 6-6.5 9.5-6.5s6.6 2.1 9.5 6.5c-2.9 4.4-6 6.5-9.5 6.5s-6.6-2.1-9.5-6.5z" />
      </g>
      <circle cx="20" cy="20" r="3.4" fill="currentColor" />
      <circle cx="21.3" cy="18.7" r="1" fill="var(--void)" />
    </svg>
  );
}
