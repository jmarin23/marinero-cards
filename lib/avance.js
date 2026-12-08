// Avance de venta de un lote: piezas vendidas vs piezas totales (los "Costo extra" no son piezas a vender).
// El reparto de ganancias solo se habilita cuando el lote está vendido al 100%.
const n = (x) => Number(x || 0);

export function avanceDe(ps) {
  const reales = (ps || []).filter((p) => p.categoria !== "Costo extra");
  const cant = reales.reduce((t, p) => t + n(p.cantidad), 0);
  const vend = reales.reduce((t, p) => t + Math.min(n(p.vendidas), n(p.cantidad)), 0);
  const pct = cant > 0 ? vend / cant : 0;
  return { cant, vend, falta: Math.max(cant - vend, 0), pct, completo: cant > 0 && vend >= cant };
}

// { [id_lote | "P|id_producto"]: avance }
export function avancePorLote(prods) {
  const g = new Map();
  for (const p of prods || []) {
    const k = p.id_lote || `P|${p.id_producto}`;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(p);
  }
  return Object.fromEntries([...g.entries()].map(([k, ps]) => [k, avanceDe(ps)]));
}
