// De la ganancia, cuánto es realmente mía y cuánto queda libre después de lo que ya está puesto en bodega y lo que viene.
import { PREFIJO_PCT } from "@/lib/socios";

const num = (x) => Number(x || 0);
const esSocio = (s) => s && !["Yo", "—", ""].includes(s);

export function reinversion({ productos = [], pagos = [], config = {}, invTotal = 0, parado = 0 }) {
  const pctBase = config.porcentaje_socio != null ? num(config.porcentaje_socio) : 0.5;
  const imp = config.porcentaje_impuestos != null ? num(config.porcentaje_impuestos) : 0.1;
  const pctDe = (s) => (config[PREFIJO_PCT + s] != null ? num(config[PREFIJO_PCT + s]) : pctBase);

  let gan = 0, socios = 0;
  for (const p of productos) {
    const g = num(p.ganancia_real);
    gan += g;
    if (esSocio(p.socio)) socios += g * pctDe(p.socio);
  }
  const impuestos = gan * imp;
  const neta = gan - impuestos - socios; // mi ganancia: lo que queda después de socios e impuestos
  const mePague = pagos.filter((g) => g.socio === "Yo" && g.tipo !== "Costo").reduce((t, g) => t + num(g.monto), 0);
  return {
    gan, socios, impuestos, imp, neta, mePague,
    disponible: neta - mePague, // ganancia mía que todavía no he sacado
    inv: invTotal, parado, sano: Math.max(invTotal - parado, 0),
    futuras: config.compras_futuras != null ? num(config.compras_futuras) : 0,
  };
}
