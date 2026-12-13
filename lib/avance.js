// Avance de venta de un lote: piezas vendidas vs piezas totales (los "Costo extra" no son piezas a vender),
// y qué tantas ventas ya están cuadradas con el reporte de TikTok (estado Pagado).
// El reparto de ganancias solo se habilita cuando el lote está vendido al 100% Y todas sus ventas están cuadradas.
const n = (x) => Number(x || 0);
const cuadrada = (v) => v.estado === "Pagado" || v.estado === "Cobrado";

// ventasPor: { [id_producto]: [venta, ...] } (sin reembolsos)
export function avanceDe(ps, ventasPor = {}) {
  const reales = (ps || []).filter((p) => p.categoria !== "Costo extra");
  const cant = reales.reduce((t, p) => t + n(p.cantidad), 0);
  const vend = reales.reduce((t, p) => t + Math.min(n(p.vendidas), n(p.cantidad)), 0);
  const ventas = reales.flatMap((p) => ventasPor[p.id_producto] || []).filter((v) => v.estado !== "Reembolso");
  const sinCuadrar = ventas.filter((v) => !cuadrada(v));
  const completo = cant > 0 && vend >= cant;
  const cuadrado = sinCuadrar.length === 0;
  return {
    cant, vend, falta: Math.max(cant - vend, 0), pct: cant > 0 ? vend / cant : 0,
    completo, cuadrado, listo: completo && cuadrado,
    ventas: ventas.length, pend: sinCuadrar.length, pendMonto: sinCuadrar.reduce((t, v) => t + n(v.monto_neto), 0),
  };
}

// { [id_lote | "P|id_producto"]: avance }
export function avancePorLote(prods, ventasPor = {}) {
  const g = new Map();
  for (const p of prods || []) {
    const k = p.id_lote || `P|${p.id_producto}`;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(p);
  }
  return Object.fromEntries([...g.entries()].map(([k, ps]) => [k, avanceDe(ps, ventasPor)]));
}
