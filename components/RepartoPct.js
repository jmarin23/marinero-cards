// Porcentajes del reparto de la ganancia de un lote, explicados sin letra chica
const pct = (x) => `${Math.round(x * 10000) / 100}%`;

export default function RepartoPct({ socios = [], imp, share = 1, hayVentas = true, yo = null, canales = "TikTok" }) {
  const ef = imp * share;
  let porque;
  if (!hayVentas) porque = `aún sin ventas: ${pct(imp)} si vende por ${canales}, 0% si es externa`;
  else if (share >= 0.9999) porque = `todas las ventas son de ${canales}`;
  else if (share <= 0.0001) porque = "todas las ventas son externas, sin impuesto";
  else porque = `${pct(imp)} × ${Math.round(share * 100)}% de las ventas que son de ${canales}; lo externo no paga`;
  const chip = (t, c) => <span className={`rounded-md border px-2 py-0.5 text-xs ${c}`}>{t}</span>;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap gap-1.5">
        {socios.map((s) => <span key={s.nombre}>{chip(`${s.nombre} ${pct(s.pct)}`, "border-amber-500/40 text-amber-300")}</span>)}
        {chip(yo != null ? `Yo ${pct(yo)}` : "Yo el resto", "border-emerald-500/40 text-emerald-300")}
        {chip(`Impuestos ${pct(ef)}`, "border-sky-500/40 text-sky-300")}
      </div>
      <div className="text-[0.6875rem] text-white/40">Impuestos {pct(ef)}: {porque}.</div>
    </div>
  );
}
