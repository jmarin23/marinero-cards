// Barra de progreso de venta del lote + estado del candado de reparto
export function Candado({ abierto, className = "h-3.5 w-3.5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d={abierto ? "M8 11V8a4 4 0 0 1 7.5-2" : "M8 11V8a4 4 0 0 1 8 0v3"} />
    </svg>
  );
}

export default function BarraAvance({ a }) {
  if (!a || !(a.cant > 0)) return null;
  const pct = Math.round(a.pct * 100);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-white/70">Vendido <b className="text-white">{a.vend} de {a.cant}</b> piezas · {pct}%</span>
        <span className={`inline-flex items-center gap-1 ${a.completo ? "text-emerald-400" : "text-amber-300"}`}>
          <Candado abierto={a.completo} />
          {a.completo ? "Listo para repartir" : `Faltan ${a.falta} · reparto bloqueado`}
        </span>
      </div>
      <div className="mt-1.5 h-2 rounded-sm bg-white/10">
        <div className={`h-full rounded-r-sm ${a.completo ? "bg-emerald-500" : "bg-amber-400"}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
    </div>
  );
}
