import type { ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'signal' | 'line' | 'ghost' | 'danger';
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' | 'lg' };

export function Button({ variant = 'ghost', size = 'md', className = '', type = 'button', ...rest }: Props) {
  const cls = ['btn', `btn--${variant}`, size !== 'md' ? `btn--${size}` : '', className].filter(Boolean).join(' ');
  return <button type={type} className={cls} {...rest} />;
}
