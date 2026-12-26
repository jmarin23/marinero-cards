// De la ganancia, cuánto es realmente mía y cuánto queda libre después de lo que ya está puesto en bodega y lo que viene.
import { PREFIJO_PCT } from "@/lib/socios";
import { canalesGravados, parteGravada } from "@/lib/impuesto";

const num = (x) => Number(x || 0);
const esSocio = (s) => s && !["Yo", "—", ""].includes(s);

export function reinversion({ productos = [], ventas = [], pagos = [], config = {}, invTotal = 0, parado = 0 }) {
  const pctBase = config.porcentaje_socio != null ? num(config.porcentaje_socio) : 0.5;
  const imp = config.porcentaje_impuestos != null ? num(config.porcentaje_impuestos) : 0.1;
  const pctDe = (s) => (config[PREFIJO_PCT + s] != null ? num(config[PREFIJO_PCT + s]) : pctBase);

  // el impuesto solo va sobre lo vendido por canales gravados (TikTok sí, externa no)
  const gravados = canalesGravados(Object.entries(config).map(([clave, valor]) => ({ clave, valor })));
  const ventasPor = {};
  ventas.filter((v) => v.estado !== "Reembolso" && v.id_producto).forEach((v) => { (ventasPor[v.id_producto] ||= []).push(v); });
  const partes = parteGravada(productos, ventasPor, gravados);

  let gan = 0, socios = 0, impuestos = 0;
  for (const p of productos) {
    const g = num(p.ganancia_real);
    gan += g;
    impuestos += g * imp * (partes[p.id_lote || `P|${p.id_producto}`] ?? 1);
    if (esSocio(p.socio)) socios += g * pctDe(p.socio);
  }
  const neta = gan - impuestos - socios; // mi ganancia: lo que queda después de socios e impuestos
  const mePague = pagos.filter((g) => g.socio === "Yo" && g.tipo !== "Costo").reduce((t, g) => t + num(g.monto), 0);
  return {
    gan, socios, impuestos, imp, neta, mePague,
    disponible: neta - mePague, // ganancia mía que todavía no he sacado
    inv: invTotal, parado, sano: Math.max(invTotal - parado, 0),
    futuras: config.compras_futuras != null ? num(config.compras_futuras) : 0,
  };
}
