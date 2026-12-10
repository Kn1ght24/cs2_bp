interface StatusDotProps {
  status: 'online' | 'reconnecting' | 'offline';
  title?: string;
}

export function StatusDot({ status, title }: StatusDotProps) {
  const cls =
    status === 'online'
      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.75)]'
      : status === 'reconnecting'
      ? 'bg-amber-400 animate-pulse'
      : 'bg-slate-600';

  return <span className={`inline-block h-2 w-2 rounded-full shrink-0 ${cls}`} title={title} />;
}
