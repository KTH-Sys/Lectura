/** Lectura mark: an open book whose spine is a play head. */
export function LogoMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="none" aria-hidden>
      <path d="M3 7.5c4.2-1.6 8.4-1.4 12.2.8v17.2C11.4 23.3 7.2 23.1 3 24.7V7.5Z" fill="currentColor" opacity="0.92" />
      <path d="M29 7.5c-4.2-1.6-8.4-1.4-12.2.8v17.2c3.8-2.2 8-2.4 12.2-.8V7.5Z" fill="currentColor" opacity="0.55" />
      <path d="M13.2 12.6v7.6l6.2-3.8-6.2-3.8Z" fill="#000" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2 text-ink">
      <LogoMark className="h-7 w-7" />
      <span className="font-[family-name:var(--font-display)] text-[1.45rem] font-medium tracking-[-0.02em]">Lectura</span>
    </span>
  );
}
