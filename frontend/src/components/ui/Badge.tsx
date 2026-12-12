import type { HTMLAttributes } from 'react';

type Props = HTMLAttributes<HTMLSpanElement> & { tone?: 'neutral' | 'info' };

export function Badge({ tone = 'neutral', className = '', ...rest }: Props) {
  return <span className={`${tone === 'info' ? 'modelbadge' : 'chip'} ${className}`.trim()} {...rest} />;
}
