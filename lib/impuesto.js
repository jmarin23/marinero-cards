// Impuestos solo sobre las ventas de ciertos canales (TikTok sí, Externa no).
// Se guarda en config como "impuesto_canal:<canal>" = 1 o 0; sin dato, solo TikTok lleva impuesto.
export const PREFIJO_IMP = "impuesto_canal:";
export const CANALES_IMP = ["TikTok", "Externa", "Mercado Libre"];
const n = (x) => Number(x || 0);

// filasCfg: [{ clave, valor }] de la tabla config
export function canalesGravados(filasCfg) {
  const s = new Set();
  for (const c of CANALES_IMP) {
    const f = (filasCfg || []).find((x) => x.clave === PREFIJO_IMP + c);
    if (f ? n(f.valor) > 0 : c === "TikTok") s.add(c);
  }
  return s;
}

export const esGravada = (canal, gravados) => !canal || gravados.has(canal); // una venta sin canal se toma como gravada

// Qué parte (0 a 1) del dinero vendido de cada lote viene de canales con impuesto. Clave: id_lote o "P|id_producto".
// ventasPor: { [id_producto]: [{ canal, monto_neto }] } (sin reembolsos)
export function parteGravada(prods, ventasPor, gravados) {
  const tot = {}, gr = {};
  for (const p of prods || []) {
    const k = p.id_lote || `P|${p.id_producto}`;
    for (const v of ventasPor[p.id_producto] || []) {
      const m = n(v.monto_neto);
      tot[k] = (tot[k] || 0) + m;
      if (esGravada(v.canal, gravados)) gr[k] = (gr[k] || 0) + m;
    }
  }
  const out = {};
  for (const k of Object.keys(tot)) out[k] = tot[k] > 0 ? (gr[k] || 0) / tot[k] : 1;
  return out; // un lote sin ventas no aparece: se asume gravado (aún no hay ganancia)
}
