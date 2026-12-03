import React from 'react';

export function BrandLogo({
  size = 'md',
  showText = true,
  lightText = false,
}: {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  lightText?: boolean;
}) {
  const dims = size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-10 w-10' : 'h-8 w-8';
  const textSize = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span
        className={`${dims} rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-purple-600 flex items-center justify-center shadow-sm shadow-indigo-500/30`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="w-5 h-5 text-white" fill="none" stroke="currentColor" strokeWidth="2.3">
          <circle cx="10.5" cy="10.5" r="5.5" />
          <path d="M15 15l4.5 4.5" strokeLinecap="round" />
          <circle cx="17.5" cy="6.5" r="2" fill="currentColor" stroke="none" />
        </svg>
      </span>
      {showText && (
        <span
          className={`font-bold tracking-tight ${textSize} ${
            lightText ? 'text-white' : 'text-slate-900 dark:text-white'
          }`}
        >
          Olly
        </span>
      )}
    </span>
  );
}
