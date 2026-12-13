import { mxn } from "@/lib/format";

// Barra de progreso de venta del lote + estado del candado de reparto
export function Candado({ abierto, className = "h-3.5 w-3.5" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d={abierto ? "M8 11V8a4 4 0 0 1 7.5-2" : "M8 11V8a4 4 0 0 1 8 0v3"} />
    </svg>
  );
}

// Por qué sigue cerrado el candado (o null si ya está abierto)
export const motivoBloqueo = (a) => {
  if (!a || a.listo) return null;
  if (!a.completo) return `faltan ${a.falta} de ${a.cant} piezas por vender`;
  return `las ${a.pend} venta${a.pend === 1 ? "" : "s"} (${mxn(a.pendMonto)}) aún no están cuadradas con el reporte de TikTok`;
};

export default function BarraAvance({ a }) {
  if (!a || !(a.cant > 0)) return null;
  const pct = Math.round(a.pct * 100);
  const sinCuadrar = a.completo && !a.cuadrado;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-white/70">Vendido <b className="text-white">{a.vend} de {a.cant}</b> piezas · {pct}%</span>
        <span className={`inline-flex items-center gap-1 ${a.listo ? "text-emerald-400" : "text-amber-300"}`}>
          <Candado abierto={a.listo} />
          {a.listo ? "Listo para repartir" : a.completo ? "Reparto bloqueado" : `Faltan ${a.falta} · reparto bloqueado`}
        </span>
      </div>
      <div className="mt-1.5 h-2 rounded-sm bg-white/10">
        <div className={`h-full rounded-r-sm ${a.completo ? "bg-emerald-500" : "bg-amber-400"}`} style={{ width: `${Math.min(pct, 100)}%` }} />
      </div>
      {a.ventas > 0 && (
        <div className={`mt-1 text-xs ${sinCuadrar ? "text-amber-300" : "text-white/50"}`}>
          {a.cuadrado ? `Ventas cuadradas con el reporte: ${a.ventas} de ${a.ventas}` : `Ventas cuadradas con el reporte: ${a.ventas - a.pend} de ${a.ventas} · faltan ${mxn(a.pendMonto)}`}
        </div>
      )}
    </div>
  );
}
