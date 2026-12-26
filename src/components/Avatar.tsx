import { useState } from 'react';

interface AvatarProps {
  name: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

const sizeMap = {
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-lg',
};

export function Avatar({ name, src, size = 'md' }: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const initials = (name || 'CH')
    .split(' ')
    .filter((p) => !['Mrs.', 'Mr.', 'Miss', 'Dr.', 'Alhaji'].includes(p))
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase() || '')
    .join('');

  if (src && !failed) {
    return (
      <div
        className={`${sizeMap[size]} rounded-full overflow-hidden shrink-0 bg-[#1D1040] border-2 border-[#7C4DFF]/60`}
      >
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover object-top"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeMap[size]} rounded-full shrink-0 bg-gradient-to-br from-[#5E2FD6] to-[#7C4DFF] text-white font-bold flex items-center justify-center border-2 border-[#F5B71A]/40`}
      aria-label={name}
    >
      {initials || 'CH'}
    </div>
  );
}
