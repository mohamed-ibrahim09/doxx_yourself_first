import type { ReactNode } from 'react';

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: 'high' | 'signal' }) {
  return (
    <div className={`tile${tone ? ` tile--${tone}` : ''}`}>
      <div className="tile__n">{value}</div>
      <div className="tile__l">{label}</div>
    </div>
  );
}
