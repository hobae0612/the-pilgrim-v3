import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';

export interface PilgrimCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function PilgrimCard({ children, className = '', style, ...rest }: PilgrimCardProps) {
  return (
    <div
      className={`rounded-xl border p-4 ${className}`}
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--border)',
        color: 'var(--text)',
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  );
}

export interface PilgrimButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary';
  children: ReactNode;
}

export function PilgrimButton({
  variant = 'primary',
  type = 'button',
  className = '',
  style,
  children,
  ...rest
}: PilgrimButtonProps) {
  const paletteStyle =
    variant === 'primary'
      ? {
          backgroundColor: 'var(--accent)',
          color: 'var(--accent-contrast)',
          borderColor: 'var(--accent)',
        }
      : {
          backgroundColor: 'var(--soft)',
          color: 'var(--text)',
          borderColor: 'var(--border)',
        };

  return (
    <button
      type={type}
      className={`pilgrim-focus-ring inline-flex items-center justify-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-opacity disabled:opacity-50 ${className}`}
      style={{ ...paletteStyle, ...style }}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface StatusBadgeProps {
  label: string;
  tone?: 'neutral' | 'accent' | 'ochre' | 'danger';
}

export function StatusBadge({ label, tone = 'neutral' }: StatusBadgeProps) {
  const colorMap: Record<NonNullable<StatusBadgeProps['tone']>, { color: string; border: string }> =
    {
      neutral: { color: 'var(--muted)', border: 'var(--border)' },
      accent: { color: 'var(--accent)', border: 'var(--accent)' },
      ochre: { color: 'var(--ochre)', border: 'var(--ochre)' },
      danger: { color: 'var(--danger)', border: 'var(--danger)' },
    };

  const selected = colorMap[tone];

  return (
    <span
      className="inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium"
      style={{
        backgroundColor: 'var(--soft)',
        color: selected.color,
        borderColor: selected.border,
      }}
    >
      {label}
    </span>
  );
}
