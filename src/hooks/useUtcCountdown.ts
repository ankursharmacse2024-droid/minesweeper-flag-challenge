import { useEffect, useState } from 'react';

function formatCountdown(targetIso?: string): string {
  const now = new Date();
  const target = targetIso
    ? new Date(targetIso)
    : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0));

  const diffSec = Math.max(0, Math.floor((target.getTime() - now.getTime()) / 1000));
  const hours = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function useUtcCountdown(targetIso?: string): string {
  const [label, setLabel] = useState(() => formatCountdown(targetIso));

  useEffect(() => {
    setLabel(formatCountdown(targetIso));
    const timer = window.setInterval(() => {
      setLabel(formatCountdown(targetIso));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [targetIso]);

  return label;
}
