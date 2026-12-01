export default function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#0d1628" stroke="#2dd4bf" strokeOpacity=".45" />
        <circle cx="16" cy="16" r="3.5" fill="#2dd4bf" />
        <circle cx="16" cy="16" r="8.5" fill="none" stroke="#e9c46a" strokeWidth="1.8" strokeDasharray="4 3" />
        <circle cx="24.5" cy="16" r="1.6" fill="#2dd4bf" />
        <circle cx="10" cy="10" r="1.3" fill="#e9c46a" />
      </svg>
      {!compact && (
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-tight text-white">
            Sensor<span className="bg-gradient-to-r from-brand-300 to-brand-400 bg-clip-text text-transparent">Ops</span>
          </div>
          <div className="text-[10px] font-medium uppercase tracking-[0.14em] text-slate-500">ESP32 Fleet Intelligence</div>
        </div>
      )}
    </div>
  );
}
