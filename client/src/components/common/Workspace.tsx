import { ButtonHTMLAttributes, ReactNode } from 'react';
import { Inbox, LoaderCircle } from 'lucide-react';

export function PageHeading({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <header className="workspace-heading">
      <div className="min-w-0">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function WorkButton({ variant = 'secondary', type = 'button', className = '', ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'quiet' }) {
  return <button type={type} className={`work-button work-button--${variant} ${className}`} {...props} />;
}

export type StatusTone = 'neutral' | 'success' | 'warning' | 'info' | 'danger';

export function StatusBadge({ tone = 'neutral', children }: { tone?: StatusTone; children: ReactNode }) {
  return <span className={`work-badge work-badge--${tone}`}>{children}</span>;
}

export function Metric({ label, value, icon, description, tone = 'neutral' }:
  { label: string; value: ReactNode; icon?: ReactNode; description?: string; tone?: StatusTone }) {
  return (
    <div className="work-panel work-metric">
      <div className="flex items-start justify-between gap-2">
        <dt>{label}</dt>
        {icon && <span aria-hidden="true" className={`work-metric-icon work-badge--${tone}`}>{icon}</span>}
      </div>
      <dd>{value}</dd>
      {description && <p>{description}</p>}
    </div>
  );
}

export function WorkState({ title, detail, loading = false, error = false, action }:
  { title: string; detail?: string; loading?: boolean; error?: boolean; action?: ReactNode }) {
  return (
    <div className="work-state" role={error ? 'alert' : loading ? 'status' : undefined}>
      {loading ? <LoaderCircle aria-hidden="true" className="size-5 animate-spin" /> : <Inbox aria-hidden="true" className="size-5" />}
      <p className="font-semibold text-slate-900">{title}</p>
      {detail && <p className="text-sm">{detail}</p>}
      {action}
    </div>
  );
}
