import React from 'react';
import { appPath } from '@/lib/api';

export function BrandLogo({
  size = 'md',
  showText = true,
  lightText = false,
  borderless = false,
}: {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  lightText?: boolean;
  borderless?: boolean;
}) {
  const dims = size === 'sm' ? 'h-7 w-7' : size === 'lg' ? 'h-11 w-11' : 'h-9 w-9';
  const textSize = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      {borderless ? (
        <img
          src={appPath('/ollyspace-icon.png')}
          alt="OllySpace logo"
          className={`${dims} object-contain shrink-0 mix-blend-multiply dark:mix-blend-normal rounded-lg`}
        />
      ) : (
        <span
          className={`${dims} rounded-xl bg-white p-0.5 flex items-center justify-center shadow-sm ring-1 ring-slate-200/80 overflow-hidden shrink-0`}
        >
          <img
            src={appPath('/ollyspace-icon.png')}
            alt="OllySpace logo"
            className="h-full w-full object-contain rounded-lg"
          />
        </span>
      )}
      {showText && (
        <span
          className={`font-bold tracking-tight ${textSize} ${
            lightText ? 'text-white' : 'text-slate-900 dark:text-white'
          }`}
        >
          OllySpace
        </span>
      )}
    </span>
  );
}
