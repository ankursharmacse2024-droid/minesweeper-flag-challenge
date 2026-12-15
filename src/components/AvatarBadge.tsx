import React from 'react';
import { Compass, Crown, Flag, Shield, Target, Zap } from 'lucide-react';

export const AVATAR_OPTIONS = [
  { id: 'crest-blue', label: 'Electric Crest', bg: 'bg-sky-500/20 border-sky-400/50 text-sky-300' },
  { id: 'crest-crimson', label: 'Flag Bearer', bg: 'bg-rose-500/20 border-rose-400/50 text-rose-300' },
  { id: 'crest-amber', label: 'Gold Vanguard', bg: 'bg-amber-500/20 border-amber-400/50 text-amber-300' },
  { id: 'crest-emerald', label: 'Field Scout', bg: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300' },
  { id: 'crest-indigo', label: 'Tactician', bg: 'bg-indigo-500/20 border-indigo-400/50 text-indigo-300' },
  { id: 'crest-cyan', label: 'Radar Ops', bg: 'bg-cyan-500/20 border-cyan-400/50 text-cyan-300' },
] as const;

export function AvatarBadge({
  avatarId,
  size = 'md',
}: {
  avatarId?: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const preset = AVATAR_OPTIONS.find((a) => a.id === avatarId) || AVATAR_OPTIONS[0];
  const dims =
    size === 'sm'
      ? 'w-8 h-8'
      : size === 'lg'
        ? 'w-14 h-14'
        : 'w-10 h-10';
  const iconDims =
    size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-7 h-7' : 'w-5 h-5';

  const Icon =
    preset.id === 'crest-crimson'
      ? Flag
      : preset.id === 'crest-amber'
        ? Crown
        : preset.id === 'crest-emerald'
          ? Compass
          : preset.id === 'crest-indigo'
            ? Target
            : preset.id === 'crest-cyan'
              ? Zap
              : Shield;

  return (
    <div
      className={`${dims} ${preset.bg} rounded-full border flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      <Icon className={iconDims} />
    </div>
  );
}
