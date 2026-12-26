"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabaseBrowser } from "@/lib/supabase/client";
import { mxn } from "@/lib/format";
import { PREFIJO_PCT } from "@/lib/socios";
import { useRefrescar } from "@/lib/useRefrescar";
import { calcularTrazas, deudaCosto, reasignarPagosYo } from "@/lib/traza";
import { avancePorLote } from "@/lib/avance";
import BarraAvance, { Candado, motivoBloqueo } from "@/components/BarraAvance";
import RepartoPct from "@/components/RepartoPct";
import { PREFIJO_IMP, CANALES_IMP, canalesGravados, parteGravada } from "@/lib/impuesto";

const n = (x) => Number(x || 0);
const r2 = (x) => Math.round(x * 100) / 100;
const fechaCorta = (d) => (d ? d.split("-").reverse().join("/") : "sin fecha");
const TOL = 0.5; // diferencias menores a 50 centavos cuentan como "al corriente"

export default function Socios() {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [prods, setProds] = useState([]);
  const [lotes, setLotes] = useState({});
  const [pagos, setPagos] = useState([]);
  const [compras, setCompras] = useState({}); // datos de compra por lote (tipo de cambio, aduana, envío, tax)
  const [origen, setOrigen] = useState({}); // precio original de cada producto
  const [ventasPor, setVentasPor] = useState({}); // ventas de cada producto, para el desglose
  const [pctBase, setPctBase] = useState(0.5); // % por defecto
  const [imp, setImp] = useState(0.1); // % de la ganancia que se aparta para impuestos
  const [gravados, setGravados] = useState(new Set(["TikTok"])); // canales de venta que sí pagan impuesto
  const [pcts, setPcts] = useState({}); // % propio por socio
  const [registrados, setRegistrados] = useState([]); // socios agregados a mano
  const [nuevo, setNuevo] = useState(null); // formulario "Agregar socio"
  const [filtro, setFiltro] = useState("Todos");
  const [alCorriente, setAlCorriente] = useState(false);
  const [busca, setBusca] = useState("");
  const [conVentas, setConVentas] = useState("todos"); // todos | con | sin
  const [msg, setMsg] = useState(null);
  const [ocupado, setOcupado] = useState(null);
  const [hora, setHora] = useState(null);
  const [montos, setMontos] = useState({}); // monto escrito para cada pago parcial

  async function cargar() {
    const [p, g, c, l, vt] = await Promise.all([
      sb.from("v_productos").select("id_producto,id_lote,nombre,categoria,socio,quien_puso_costo,cantidad,vendidas,costo_total,costo_inventario,costo_unitario,venta_total,ganancia_real").range(0, 4999),
      sb.from("pagos_socios").select("*").range(0, 4999),
      sb.from("config").select("clave,valor"),
      sb.from("lotes").select("id_lote,nombre").range(0, 4999),
      sb.from("ventas").select("id_venta,id_producto,fecha,cantidad,monto_neto,estado,canal").not("id_producto", "is", null).neq("estado", "Reembolso").order("fecha", { ascending: true }).range(0, 4999),
    ]);
    // desglose del costo: si aún no corren compra_editable.sql estas columnas no existen y se ignora
    const [lc, pc] = await Promise.all([
      sb.from("lotes").select("id_lote,compra").range(0, 4999),
      sb.from("productos").select("id_producto,precio_origen").range(0, 4999),
    ]);
    setCompras(lc.error ? {} : Object.fromEntries((lc.data || []).map((x) => [x.id_lote, x.compra])));
    setOrigen(pc.error ? {} : Object.fromEntries((pc.data || []).filter((x) => x.precio_origen != null).map((x) => [x.id_producto, Number(x.precio_origen)])));
    const fallo = [p, g, c, l, vt].find((x) => x.error);
    if (fallo) setMsg(`No pude leer los datos: ${fallo.error.message}`);
    setProds(p.data || []); setPagos(g.data || []);
    const por = {};
    (vt.data || []).forEach((v) => { (por[v.id_producto] ||= []).push(v); });
    setVentasPor(por);
    setLotes(Object.fromEntries((l.data || []).map((x) => [x.id_lote, x.nombre])));
    const filasCfg = c.data || [];
    const base = filasCfg.find((x) => x.clave === "porcentaje_socio");
    if (base) setPctBase(n(base.valor));
    const impCfg = filasCfg.find((x) => x.clave === "porcentaje_impuestos");
    if (impCfg) setImp(n(impCfg.valor));
    setGravados(canalesGravados(filasCfg));
    const propios = filasCfg.filter((x) => x.clave.startsWith(PREFIJO_PCT));
    setPcts(Object.fromEntries(propios.map((x) => [x.clave.slice(PREFIJO_PCT.length), n(x.valor)])));
    setRegistrados(propios.map((x) => x.clave.slice(PREFIJO_PCT.length)));
    setHora(new Date());
  }
  useEffect(() => { cargar(); try { const q0 = new URLSearchParams(window.location.search).get("q"); if (q0) setBusca(q0); } catch {} }, []);
  useRefrescar(cargar);

  const esSocio = (s) => s && !["Yo", "—", ""].includes(s);
  // El impuesto solo va sobre las ventas de canales gravados (TikTok sí, externa no); en un lote mixto el % se combina.
  const kP = (p) => p.id_lote || `P|${p.id_producto}`;
  const kU = (u) => u.lote || `P|${u.idProducto}`;
  const partes = useMemo(() => parteGravada(prods, ventasPor, gravados), [prods, ventasPor, gravados]);
  const impEf = (k) => imp * (partes[k] ?? 1); // % de impuestos que de verdad le toca a ese lote
  const miPct = (pctSocio, k) => Math.max(1 - (pctSocio || 0) - impEf(k), 0); // lo que me queda: 100% − socio − impuestos
  const pctDe = (s) => (pcts[s] !== undefined ? pcts[s] : pctBase);

  const trazas = useMemo(() => calcularTrazas(prods, compras, origen), [prods, compras, origen]);
  const avances = useMemo(() => avancePorLote(prods, ventasPor), [prods, ventasPor]); // piezas vendidas por lote: candado del reparto
  const avDe = (u) => avances[u.lote || `P|${u.idProducto}`];
  const pagoBloqueado = (u, tipo) => tipo !== "Costo" && !avDe(u)?.listo; // la ganancia solo se reparte con el lote vendido al 100%
  const pagosEf = useMemo(() => reasignarPagosYo(prods, pagos, trazas), [prods, pagos, trazas]); // pagos de Yo que en realidad son al socio
  const debeDe = (p) => deudaCosto(p, trazas); // lo que se le regresa al socio: producto + tax

  // ---- unidades de cobro: un lote completo (si le pagaste por lote) o un producto ----
  const { unidades, resumen, avisos } = useMemo(() => {
    const prodSocios = prods.filter((p) => esSocio(p.socio));
    const pagosSoc = pagosEf.filter((g) => esSocio(g.socio)); // los pagos a mí mismo se llevan aparte
    // siempre por lote (un renglón por lote y socio); solo si un producto no tiene lote se cobra solo
    const claveDe = (socio, idLote, idProd) => (idLote ? `L|${socio}|${idLote}` : `P|${idProd}`);

    const U = new Map();
    for (const p of prodSocios) {
      const k = claveDe(p.socio, p.id_lote, p.id_producto);
      if (!U.has(k)) U.set(k, {
        k, socio: p.socio, pct: pctDe(p.socio), lote: k.startsWith("L|") ? p.id_lote : null, idProducto: k.startsWith("P|") ? p.id_producto : null,
        nombre: k.startsWith("L|") ? (lotes[p.id_lote] || p.id_lote) : p.nombre,
        productos: [], debeCosto: 0, parte: 0, pagCosto: 0, pagGan: 0, pagos: [],
      });
      const u = U.get(k);
      u.productos.push(p);
      u.debeCosto += p.quien_puso_costo === "Socio" ? debeDe(p) : 0; // producto + tax, completo, haya venta o no
      u.parte += n(p.ganancia_real) * pctDe(p.socio);
    }
    const prodPorId = Object.fromEntries(prods.map((p) => [p.id_producto, p]));
    const huerfanos = [];
    for (const g of pagosSoc) {
      let k = null;
      if (g.id_lote && !g.id_producto) k = `L|${g.socio}|${g.id_lote}`;
      else if (g.id_producto) { const p = prodPorId[g.id_producto]; k = p ? claveDe(g.socio, p.id_lote, g.id_producto) : null; }
      const u = k && U.get(k);
      if (!u) { huerfanos.push(g); continue; }
      if (g.tipo === "Costo") u.pagCosto += n(g.monto); else u.pagGan += n(g.monto);
      u.pagos.push(g);
    }

    // resumen por socio: misma fórmula que la vista v_socios
    const S = new Map();
    const alta = (s) => { if (!S.has(s)) S.set(s, { socio: s, ganancia: 0, parte: 0, cpr: 0, pagado: 0, pagCosto: 0, pagGan: 0 }); return S.get(s); };
    for (const p of prodSocios) {
      const s = alta(p.socio);
      s.ganancia += n(p.ganancia_real);
      s.parte += n(p.ganancia_real) * pctDe(p.socio);
      if (p.quien_puso_costo === "Socio") s.cpr += debeDe(p);
    }
    for (const r of registrados) alta(r); // socios agregados a mano, aunque aún no tengan productos
    for (const g of pagosSoc) { const s = alta(g.socio); s.pagado += n(g.monto); if (g.tipo === "Costo") s.pagCosto += n(g.monto); else s.pagGan += n(g.monto); }
    const resumen = [...S.values()].map((s) => ({ ...s, debo: s.cpr + s.parte - s.pagado })).sort((a, b) => b.debo - a.debo);

    // avisos de datos que no cuadran
    const avisos = [];
    const pagoSocioDistinto = pagosSoc.filter((g) => {
      const p = g.id_producto && prodPorId[g.id_producto];
      return p && p.socio !== g.socio;
    });
    if (pagoSocioDistinto.length) avisos.push({ t: `${pagoSocioDistinto.length} pagos están a nombre de un socio distinto al del producto (${pagoSocioDistinto.slice(0, 3).map((g) => g.id_pago).join(", ")}).`, a: "/datos/pagos_socios" });
    if (huerfanos.length) avisos.push({ t: `${huerfanos.length} pagos no se pueden ligar a ningún producto o lote con ese socio (${huerfanos.slice(0, 3).map((g) => g.id_pago).join(", ")}).`, a: "/datos/pagos_socios" });
    for (const u of U.values()) {
      const sinVentas = u.productos.every((p) => n(p.vendidas) === 0);
      if (sinVentas && u.pagGan > TOL) avisos.push({ t: `${u.nombre}: ya registraste ${mxn(u.pagGan)} de pago de ganancia pero aún no hay ventas capturadas. Se acomoda solo al meter las ventas.`, a: null });
    }
    return { unidades: [...U.values()], resumen, avisos };
  }, [prods, pagosEf, pctBase, pcts, registrados, lotes, trazas]);

  // ---- Yo: lo que les debo a los socios y lo que me queda de ganancia ----
  const yo = useMemo(() => {
    let gTotal = 0, gConSocio = 0, partesSocios = 0, gMia = 0;
    let impTotal = 0;
    for (const p of prods) {
      const g = n(p.ganancia_real);
      gTotal += g; impTotal += g * impEf(kP(p));
      if (esSocio(p.socio)) { gConSocio += g; partesSocios += g * pctDe(p.socio); } else gMia += g;
    }
    // mi ganancia por lote: 100% si es mío, (1 − %) si hay socio
    const L = new Map();
    for (const p of prods) {
      const k = p.id_lote || `P|${p.id_producto}`;
      if (!L.has(k)) L.set(k, { k, nombre: p.id_lote ? (lotes[p.id_lote] || p.id_lote) : p.nombre, idLote: p.id_lote || null, idProd: p.id_producto, socios: new Set(), g: 0, mia: 0, vend: 0, puse: 0, puseVend: 0, puseInv: 0, pagCosto: 0, pagGan: 0, pagos: [], productos: [], imp: 0, pcts: [], porSocio: new Map() });
      const l = L.get(k), g = n(p.ganancia_real), mia = g * miPct(esSocio(p.socio) ? pctDe(p.socio) : 0, k), imps = g * impEf(k);
      l.g += g; l.mia += mia; l.imp += imps; if (esSocio(p.socio)) { l.pcts.push(pctDe(p.socio)); const ps = l.porSocio.get(p.socio) || { pct: pctDe(p.socio), g: 0 }; ps.g += g; l.porSocio.set(p.socio, ps); } l.vend += n(p.vendidas); l.productos.push({ ...p, mia });
      if (p.quien_puso_costo !== "Socio") { l.puse += n(p.costo_total); l.puseInv += n(p.costo_inventario); l.puseVend += n(p.costo_total) - n(p.costo_inventario); }
      if (esSocio(p.socio)) l.socios.add(`${p.socio} ${Math.round(pctDe(p.socio) * 100)}%`);
    }
    const prodPorId = Object.fromEntries(prods.map((p) => [p.id_producto, p]));
    for (const g of pagosEf.filter((x) => x.socio === "Yo")) {
      const pr = g.id_producto && prodPorId[g.id_producto];
      const k = g.id_lote && !g.id_producto ? g.id_lote : pr ? (pr.id_lote || `P|${pr.id_producto}`) : null;
      const l = k && L.get(k);
      if (!l) continue;
      if (g.tipo === "Costo") l.pagCosto += n(g.monto); else l.pagGan += n(g.monto);
      l.pagos.push(g);
    }
    const todos = [...L.values()];
    const lotesYo = todos.filter((l) => l.vend > 0 || Math.abs(l.g) > 0.005 || l.puse > 0.005).sort((a, b) => b.mia - a.mia);
    const sinVentas = 0;
    const totYo = { inv: todos.reduce((t, l) => t + l.puse, 0), pagInv: todos.reduce((t, l) => t + l.pagCosto, 0), gan: todos.reduce((t, l) => t + l.mia, 0), imp: todos.reduce((t, l) => t + l.imp, 0), pagGan: todos.reduce((t, l) => t + l.pagGan, 0) };
    const puse = todos.reduce((t, l) => t + l.puse, 0), puseInv = todos.reduce((t, l) => t + l.puseInv, 0);
    const corresponde = resumen.reduce((t, s) => t + s.cpr + s.parte, 0);
    const pagado = resumen.reduce((t, s) => t + s.pagado, 0);
    const deboA = resumen.filter((s) => s.debo > TOL);
    return {
      gTotal, gConSocio, gMia, partesSocios, miParte: gConSocio - partesSocios, miGanancia: gTotal - impTotal - partesSocios, impTotal,
      lotesYo, sinVentas, totYo, puse, puseInv, corresponde, pagado, deboA, porPagar: deboA.reduce((t, s) => t + s.debo, 0),
    };
  }, [prods, pagosEf, pcts, pctBase, imp, partes, resumen, lotes]);

  const nombres = ["Todos", "Yo", ...resumen.map((s) => s.socio)];

  const lineas = (u) => {
    const falCosto = r2(u.debeCosto - u.pagCosto);
    const falGan = r2(u.parte - u.pagGan);
    return { falCosto, falGan, tieneCosto: Math.abs(u.debeCosto) > TOL || u.pagCosto > TOL, tieneGan: Math.abs(u.parte) > TOL || u.pagGan > TOL };
  };
  const norm = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const q = norm(busca).trim();
  const verPagado = alCorriente || !!q; // al buscar se muestra también lo ya pagado
  // coincide si cada palabra escrita aparece en el nombre, socio, lote o productos
  const coincide = (...txt) => !q || q.split(/\s+/).every((w) => norm(txt.flat().join(" ")).includes(w));
  const txtProds = (ps) => ps.map((p) => `${p.nombre} ${p.id_producto}`);
  // % de ganancia sobre el costo de lo vendido, para la cabecera de cada tarjeta
  const chipPct = (ps) => {
    const g = ps.reduce((t, p) => t + n(p.ganancia_real), 0);
    const costo = ps.reduce((t, p) => t + n(p.venta_total) - n(p.ganancia_real), 0);
    if (costo <= TOL) return null;
    const pc = Math.round((g / costo) * 100);
    return (
      <div className="shrink-0 text-right leading-tight">
        <div className={`text-base font-semibold ${pc >= 0 ? "text-emerald-400" : "text-red-400"}`}>{pc >= 0 ? "+" : "−"}{Math.abs(pc)}%</div>
        <div className="text-[0.625rem] text-white/40">ganancia s/ costo</div>
      </div>
    );
  };
  const sinVentasU = (u) => u.productos.every((p) => n(p.vendidas) === 0);
  const listoU = (u) => { const l = lineas(u); return !!avDe(u)?.listo && l.tieneGan && l.falGan > TOL; }; // vendido al 100% y con ganancia por repartir
  const listoYo = (l) => !!avances[l.idLote || `P|${l.idProd}`]?.listo && r2(l.mia - l.pagGan) > TOL;
  const cuentaVentas = { con: unidades.filter((u) => !sinVentasU(u)).length, sin: unidades.filter(sinVentasU).length,
    listos: unidades.filter(listoU).length + yo.lotesYo.filter((l) => !(l.socios.size > 0 && l.puse <= TOL && l.pagCosto <= TOL) && listoYo(l)).length };
  const filas = unidades.filter((u) => {
    if (filtro !== "Todos" && u.socio !== filtro) return false;
    if (!coincide(u.nombre, u.socio, u.lote || "", txtProds(u.productos))) return false;
    const sinV = sinVentasU(u);
    if (conVentas === "con" && sinV) return false;
    if (conVentas === "sin" && !sinV) return false;
    if (conVentas === "listos" && !listoU(u)) return false;
    const l = lineas(u);
    if (sinV) return true; // un lote sin ventas siempre se puede ver
    if (!l.tieneCosto && !l.tieneGan) return false;
    const pendiente = (l.tieneCosto && l.falCosto > TOL) || (l.tieneGan && l.falGan > TOL);
    return verPagado || pendiente;
  });

  async function pagar(u, tipo, monto, falta) {
    if (!(monto > 0)) return setMsg("Escribe un monto mayor a 0");
    if (pagoBloqueado(u, tipo)) return setMsg(`${u.nombre || "Este lote"}: la ganancia no se puede repartir: ${motivoBloqueo(avDe(u)) || "lote sin piezas"}.`);
    if (monto > falta + TOL && !confirm(`Es más de lo que falta (${mxn(falta)}). ¿Registrar ${mxn(monto)} de todos modos?`)) return;
    setOcupado(u.k + tipo); setMsg(null);
    const max = pagos.reduce((m, x) => Math.max(m, parseInt(String(x.id_pago).replace(/\D/g, ""), 10) || 0), 0);
    const { error } = await sb.from("pagos_socios").insert({
      id_pago: "PG" + String(max + 1).padStart(4, "0"),
      fecha: new Date().toISOString().slice(0, 10),
      socio: u.socio, id_producto: u.idProducto, id_lote: u.lote, tipo, monto: r2(monto),
      notas: (u.lote ? "Lote completo | " : "") + (tipo === "Costo" ? (u.socio === "Yo" ? "Costo pagado" : "Costo regresado") : (u.socio === "Yo" ? "Me pagué ganancia" : "Ganancia pagada")),
    });
    setOcupado(null);
    if (error) setMsg(error.message); else { setMontos((m) => ({ ...m, [u.k + tipo]: "" })); cargar(); }
  }
  async function loPagoElSocio(ids) {
    setMsg(null);
    const { error } = await sb.from("productos").update({ quien_puso_costo: "Socio" }).in("id_producto", ids);
    if (error) setMsg(error.message); else cargar();
  }
  async function deshacerPago(g) {
    if (!confirm(`¿Quitar el pago del ${fechaCorta(g.fecha)} por ${mxn(g.monto)}?`)) return;
    setMsg(null);
    const { error } = await sb.from("pagos_socios").delete().eq("id_pago", g.id_pago);
    if (error) setMsg(error.message); else cargar();
  }
  async function borrarTodos() {
    if (!confirm(`¿Borrar los ${pagos.length} pagos registrados? Socios queda en cero y no se puede deshacer.`)) return;
    setMsg(null);
    const { error } = await sb.from("pagos_socios").delete().neq("id_pago", "");
    if (error) setMsg(error.message); else cargar();
  }
  async function guardarPctBase(v) {
    setPctBase(v);
    await sb.from("config").update({ valor: v }).eq("clave", "porcentaje_socio");
    cargar();
  }
  async function guardarPctSocio(socio, v) {
    setMsg(null);
    const { error } = await sb.from("config").upsert({ clave: PREFIJO_PCT + socio, valor: v });
    if (error) setMsg(error.message); else cargar();
  }
  async function agregarSocio() {
    const nombre = nuevo.nombre.trim();
    if (!nombre) return setMsg("Escribe el nombre del socio");
    if (["yo", "—"].includes(nombre.toLowerCase())) return setMsg("Ese nombre no sirve, pon el del socio");
    if (resumen.some((s) => s.socio.toLowerCase() === nombre.toLowerCase())) return setMsg("Ese socio ya existe");
    setMsg(null);
    const v = (nuevo.pct === "" ? pctBase * 100 : Number(nuevo.pct)) / 100;
    const { error } = await sb.from("config").upsert({ clave: PREFIJO_PCT + nombre, valor: v });
    if (error) return setMsg(error.message);
    setNuevo(null); cargar();
  }

  // "Monas 45% $2,176 · yo 45% $2,176 · impuestos 10% $484" (si el lote mezcla socios, mi % es el efectivo del lote)
  const repartoTxt = (l) => {
    const socios = [...l.porSocio.entries()].map(([nom, x]) => `${nom} ${pctTxt(x.pct)} ${mxn(x.g * x.pct)}`).join(" · ");
    const yoP = l.g > 0.5 ? l.mia / l.g : miPct(l.pcts.length && new Set(l.pcts).size === 1 ? l.pcts[0] : 0, l.k);
    return `${socios ? socios + " · " : ""}yo ${pctTxt(yoP)} ${mxn(l.mia)} · impuestos ${pctTxt(impEf(l.k))} ${mxn(l.imp)}`;
  };
  const trazaTxt = (id, socio = false) => {
    const t = trazas[id];
    if (!t) return null;
    const partes = [[`producto ${mxn(t.producto)}`, t.producto], [`envío ${mxn(t.envio)}`, t.envio], [`tax USA ${mxn(t.tax)}`, t.tax], [`ajuste ${mxn(t.ajuste)}`, Math.abs(t.ajuste) > 1 ? t.ajuste : 0]];
    const aparte = [[`aduana ${mxn(t.aduana)}`, t.aduana], [`cruce ${mxn(t.cruce)}`, t.cruce]];
    const txt = (a) => a.filter(([, v]) => Math.abs(v) > 0.005).map(([x]) => x).join(" + ");
    const cab = `${t.cant} × ${t.moneda === "USD" ? "US$" : "$"}${Math.round(t.precio * 100) / 100} → `;
    if (socio) return cab + txt(partes) + (txt(aparte) ? ` · lo pagaste tú: ${txt(aparte)}` : "");
    return cab + txt([...partes, ...aparte]);
  };
  // Costo completo de estos productos separado en producto / envío / tax / aduana
  const bloqueTraza = (ps, socio = false) => {
    const con = ps.filter((p) => trazas[p.id_producto]);
    const idLote = (ps.find((p) => p.id_lote) || {}).id_lote;
    if (!con.length) {
      return (
        <p className="text-white/40">Este costo no tiene desglose guardado (precio, envío, tax, aduana).{idLote && <> <Link href={`/compras/nueva?lote=${idLote}`} className="text-amber-300 underline">Editar compra</Link></>}</p>
      );
    }
    const suma = (k) => con.reduce((t, p) => t + trazas[p.id_producto][k], 0);
    const filas = [["Productos (a tipo de cambio)", suma("producto")], ["Envío", suma("envio")], ["Tax de USA", suma("tax")], ["Aduana a México", suma("aduana")], ["Cruce USA–México", suma("cruce")], ["Ajuste manual", Math.abs(suma("ajuste")) > 1 ? suma("ajuste") : 0]].filter(([, v]) => Math.abs(v) > 0.005);
    if (socio) {
      const aparte = (l) => l === "Aduana a México" || l === "Cruce USA–México";
      const regresa = filas.filter(([l]) => !aparte(l)), tuyo = filas.filter(([l]) => aparte(l));
      const tot = (a) => a.reduce((t, [, v]) => t + v, 0);
      return (
        <div className="space-y-0.5 border-t border-white/10 pt-2">
          <div className="text-white/50">Lo que se regresa (lo pagado en la compra)</div>
          {regresa.map(([l, v]) => <div key={l} className="flex justify-between text-white/60"><span>{l}</span><span>{mxn(v)}</span></div>)}
          <div className="flex justify-between font-semibold"><span>Por pagar al socio</span><span>{mxn(tot(regresa))}</span></div>
          {tuyo.length > 0 && (
            <div className="mt-2 space-y-0.5 text-white/40">
              <div>Ya los pagaste tú (no cuentan como por pagar)</div>
              {tuyo.map(([l, v]) => <div key={l} className="flex justify-between"><span>{l}</span><span>{mxn(v)}</span></div>)}
            </div>
          )}
          <div className="flex justify-between border-t border-white/10 pt-1 text-white/50"><span>Costo total del lote</span><span>{mxn(tot(filas))}</span></div>
          {con.length < ps.length && <p className="text-white/40">{ps.length - con.length} producto(s) sin desglose guardado; de ellos se cuenta el costo completo.</p>}
        </div>
      );
    }
    return (
      <div className="space-y-0.5 border-t border-white/10 pt-2">
        <div className="text-white/50">De dónde salió el costo (completo, antes de prorratear por lo vendido)</div>
        {filas.map(([l, v]) => <div key={l} className="flex justify-between text-white/60"><span>{l}</span><span>{mxn(v)}</span></div>)}
        <div className="flex justify-between font-semibold"><span>Costo total</span><span>{mxn(filas.reduce((t, [, v]) => t + v, 0))}</span></div>
        {con.length < ps.length && <p className="text-white/40">{ps.length - con.length} producto(s) sin desglose guardado.</p>}
      </div>
    );
  };
  const pctG = (g, costo) => (costo > TOL ? ` · ganancia ${g >= 0 ? "+" : "−"}${Math.abs(Math.round((g / costo) * 100))}% sobre el costo` : "");
  const pctTxt = (p) => `${Math.round(p * 10000) / 100}%`;
  const diaMes = (d) => (d ? d.split("-").slice(1).reverse().join("/") : "s/f");
  const Fila = ({ titulo, sub, detalle, v, rojo, ventas, gris, toca, toca_a, tocaTxt, accion }) => (
    <div>
      <div className={`flex items-start justify-between gap-3 ${gris ? "opacity-60" : ""}`}>
        <span className="min-w-0 text-white/70">{titulo}{sub && <span className="block text-white/40">{sub}</span>}{detalle && <span className="block text-white/40">{detalle}</span>}</span>
        <span className="shrink-0 text-right">
          <span className={rojo ? "text-red-400" : ""}>{mxn(v)}</span>
          {toca != null && <span className={`block ${toca < -0.005 ? "text-red-400" : "text-amber-300"}`}>{tocaTxt || `Le toca a ${toca_a}`} {mxn(toca)}</span>}
        </span>
      </div>
      {accion && <button className="mt-1 text-amber-300 underline" onClick={accion.f}>{accion.t}</button>}
      {ventas && ventas.length > 0 && (
        <div className="mt-1 space-y-0.5 border-l border-white/10 pl-2 text-white/40">
          {ventas.map((x) => (
            <div key={x.id_venta} className="flex justify-between gap-3">
              <span>{x.id_venta} · {diaMes(x.fecha)} · {n(x.cantidad)} pza{n(x.cantidad) === 1 ? "" : "s"} · {x.estado}</span>
              <span>{mxn(x.monto_neto)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  // Qué se está sumando en cada renglón (se llama como función, no como componente, para no perder el foco al escribir)
  function desglose(u, tipo, debe) {
    if (tipo === "Costo") {
      return (
        <div className="mt-2 space-y-2 text-xs">
          {u.productos.map((p) => {
            const delSocio = p.quien_puso_costo === "Socio";
            const v = delSocio ? debeDe(p) : 0;
            const extra = p.categoria === "Costo extra";
            return (
              <Fila key={p.id_producto} titulo={p.nombre} v={v} gris={!delSocio} accion={!delSocio ? { t: `Lo pagó ${u.socio}`, f: () => loPagoElSocio([p.id_producto]) } : null} ventas={delSocio && !extra ? ventasPor[p.id_producto] : null} detalle={delSocio ? trazaTxt(p.id_producto, true) : null}
                sub={!delSocio ? "lo pagaste tú, no se te regresa" : extra ? "costo extra, se cuenta completo" : `${n(p.cantidad)} pzas, completo (vendidas o no)`} />
            );
          })}
          {u.productos.filter((p) => p.quien_puso_costo !== "Socio").length > 1 && (
            <button className="text-amber-300 underline" onClick={() => loPagoElSocio(u.productos.filter((p) => p.quien_puso_costo !== "Socio").map((p) => p.id_producto))}>
              Todo el lote lo pagó {u.socio}
            </button>
          )}
          <div className="flex justify-between border-t border-white/10 pt-1 font-semibold"><span>Total</span><span>{mxn(debe)}</span></div>
          <p className="text-white/40">Se regresa completo (producto + tax), se haya vendido o no. El cruce y la aduana los pagas tú.</p>
          {bloqueTraza(u.productos.filter((p) => p.quien_puso_costo === "Socio"), true)}
        </div>
      );
    }
    const gTotal = u.productos.reduce((t, p) => t + n(p.ganancia_real), 0);
    const costoLote = u.productos.reduce((t, p) => t + n(p.venta_total) - n(p.ganancia_real), 0);
    return (
      <div className="mt-2 space-y-2 text-xs">
        {u.productos.map((p) => {
          const extra = p.categoria === "Costo extra";
          const vend = n(p.vendidas);
          const costoVend = n(p.venta_total) - n(p.ganancia_real);
          return (
            <Fila key={p.id_producto} titulo={p.nombre} v={n(p.ganancia_real)} toca={n(p.ganancia_real) * u.pct} toca_a={u.socio} rojo={n(p.ganancia_real) < -0.005} ventas={extra ? null : ventasPor[p.id_producto]}
              sub={extra ? "costo extra, resta a la ganancia" : vend === 0 ? "sin ventas aún" : `vendiste ${vend} de ${n(p.cantidad)} por ${mxn(p.venta_total)} − costo de lo vendido ${mxn(costoVend)}${pctG(n(p.ganancia_real), costoVend)}`} />
          );
        })}
        <div className="border-t border-white/10 pt-1">
          <div className="flex justify-between"><span>Ganancia del lote (ventas − costo de lo vendido)</span><span>{mxn(gTotal)}</span></div>
          {pctG(gTotal, costoLote).length > 0 && <div className="text-white/40">{pctG(gTotal, costoLote).replace(" · ", "")}</div>}
        </div>
        <div className="space-y-0.5">
          <div className="text-white/50">Reparto de la ganancia del lote</div>
          <div className="flex justify-between font-semibold"><span>Le toca a {u.socio} ({pctTxt(u.pct)})</span><span>{mxn(debe)}</span></div>
          <div className="flex justify-between text-white/60"><span>Yo ({pctTxt(miPct(u.pct, kU(u)))})</span><span>{mxn(gTotal * miPct(u.pct, kU(u)))}</span></div>
          <div className="flex justify-between text-white/60"><span>Impuestos ({pctTxt(impEf(kU(u)))})</span><span>{mxn(gTotal * impEf(kU(u)))}</span></div>
        </div>
      </div>
    );
  }

  const cajaBloqueo = (a) => (
    <div className="mt-2 flex items-start gap-2 rounded-lg border border-white/10 bg-white/5 p-2 text-xs text-white/60">
      <Candado className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
      <span>Ganancia bloqueada: {a ? motivoBloqueo(a) : "este lote no tiene piezas por vender"}. Se reparte cuando el lote está vendido al 100% y sus ventas cuadradas con el reporte.</span>
    </div>
  );

  function linea({ u, tipo, debe, pagado, falta }) {
    const clave = u.k + tipo;
    const ok = Math.abs(falta) <= TOL;
    const lleva = falta > TOL;
    const gTot = u.productos.reduce((t, p) => t + n(p.ganancia_real), 0);
    const sinVentas = u.productos.every((p) => n(p.vendidas) === 0); // nada vendido aún: el pago no tiene contra qué compararse
    const mios = u.pagos.filter((g) => (tipo === "Costo" ? g.tipo === "Costo" : g.tipo !== "Costo")).sort((a, b) => String(b.id_pago).localeCompare(String(a.id_pago)));
    const montoEscrito = Number(montos[clave]) || 0;
    return (
      <div key={clave} className="rounded-lg border border-white/10 p-2 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-white/70">{tipo === "Costo" ? "Inversión" : "Ganancia"}</span>
          <span className={ok ? "text-emerald-400" : lleva ? "font-semibold text-amber-400" : sinVentas ? "text-white/50" : "text-sky-300"}>
            {ok ? "✔ al corriente" : lleva ? `Falta ${mxn(falta)}` : sinVentas ? "Sin ventas capturadas aún" : `Pagado de más ${mxn(-falta)}`}
          </span>
        </div>
        {tipo !== "Costo" && <div className="mt-1 text-xs text-white/50">Reparto de la ganancia ({mxn(gTot)}): {u.socio} {pctTxt(u.pct)} {mxn(debe)} · yo {pctTxt(miPct(u.pct, kU(u)))} {mxn(gTot * miPct(u.pct, kU(u)))} · impuestos {pctTxt(impEf(kU(u)))} {mxn(gTot * impEf(kU(u)))}</div>}
        <div className="mt-1 text-xs text-white/50">Corresponde {mxn(debe)} · pagado {mxn(pagado)}</div>
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer text-amber-300/80">Ver de dónde sale</summary>
          {desglose(u, tipo, debe)}
        </details>
        {mios.length > 0 && (
          <div className="mt-2 space-y-1 border-t border-white/10 pt-2 text-xs">
            {mios.map((g) => (
              <div key={g.id_pago} className="flex items-center justify-between gap-3 text-white/60">
                <span>Pago del {fechaCorta(g.fecha)}</span>
                <span>{mxn(g.monto)} <button className="ml-2 text-red-400 underline" onClick={() => deshacerPago(g)}>Quitar</button></span>
              </div>
            ))}
          </div>
        )}
        {lleva && pagoBloqueado(u, tipo) && cajaBloqueo(avDe(u))}
        {lleva && !pagoBloqueado(u, tipo) && (
          <div className="mt-2 grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-2">
            <input className="input !py-2" type="number" inputMode="decimal" step="any" placeholder="Otro monto" value={montos[clave] ?? ""}
              onChange={(e) => setMontos((m) => ({ ...m, [clave]: e.target.value }))} />
            <button disabled={ocupado === clave} onClick={() => pagar(u, tipo, montoEscrito > 0 ? montoEscrito : falta, falta)}
              className="rounded-lg border border-amber-500/60 px-2 py-3 text-sm leading-tight text-amber-300 active:bg-amber-500/10">
              {montoEscrito > 0 ? `Registrar pago de ${mxn(montoEscrito)}` : `Monto por pagar: ${mxn(falta)}`}
            </button>
          </div>
        )}
      </div>
    );
  }

  function lineaYo({ u, l, tipo, debe, pagado, falta }) {
    const clave = u.k + tipo;
    const ok = Math.abs(falta) <= TOL, lleva = falta > TOL;
    const mios = l.pagos.filter((g) => (tipo === "Costo" ? g.tipo === "Costo" : g.tipo !== "Costo")).sort((a, b) => String(b.id_pago).localeCompare(String(a.id_pago)));
    const montoEscrito = Number(montos[clave]) || 0;
    return (
      <div key={clave} className="rounded-lg border border-white/10 p-2 text-sm">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-white/70">{tipo === "Costo" ? "Inversión" : "Ganancia"}</span>
          <span className={ok ? "text-emerald-400" : lleva ? "font-semibold text-amber-400" : "text-sky-300"}>
            {ok ? "✔ al corriente" : lleva ? `Falta ${mxn(falta)}` : `Pagado de más ${mxn(-falta)}`}
          </span>
        </div>
        {tipo !== "Costo" && <div className="mt-1 text-xs text-white/50">{`Reparto de la ganancia: ${repartoTxt(l)}`}</div>}
        <div className="mt-1 text-xs text-white/50">{tipo === "Costo" ? `Costo del lote ${mxn(debe)} · pagado ${mxn(pagado)}` : `Me toca ${mxn(debe)} · me pagué ${mxn(pagado)}`}</div>
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer text-amber-300/80">Ver de dónde sale</summary>
          <div className="mt-2 space-y-2">
            {l.productos.filter((p) => (tipo === "Costo" ? p.quien_puso_costo !== "Socio" : true)).map((p) => {
              const extra = p.categoria === "Costo extra";
              const vend = n(p.vendidas);
              return tipo === "Costo" ? (
                <Fila key={p.id_producto} titulo={p.nombre} v={n(p.costo_total)} detalle={trazaTxt(p.id_producto)}
                  sub={extra ? "costo extra" : `${n(p.cantidad)} pzas × ${mxn(p.costo_unitario)} c/u, completo (vendidas o no)`} />
              ) : (
                <Fila key={p.id_producto} titulo={p.nombre} v={n(p.ganancia_real)} toca={p.mia} tocaTxt="Me toca" rojo={n(p.ganancia_real) < -0.005}
                  ventas={extra ? null : ventasPor[p.id_producto]}
                  sub={extra ? "costo extra, resta a la ganancia" : vend === 0 ? "sin ventas aún" : `vendiste ${vend} de ${n(p.cantidad)} por ${mxn(p.venta_total)} − costo de lo vendido ${mxn(n(p.venta_total) - n(p.ganancia_real))}${pctG(n(p.ganancia_real), n(p.venta_total) - n(p.ganancia_real))}`} />
              );
            })}
            {tipo === "Costo" && bloqueTraza(l.productos.filter((p) => p.quien_puso_costo !== "Socio"))}
          </div>
        </details>
        {mios.length > 0 && (
          <div className="mt-2 space-y-1 border-t border-white/10 pt-2 text-xs">
            {mios.map((g) => (
              <div key={g.id_pago} className="flex items-center justify-between gap-3 text-white/60">
                <span>Pago del {fechaCorta(g.fecha)}</span>
                <span>{mxn(g.monto)} <button className="ml-2 text-red-400 underline" onClick={() => deshacerPago(g)}>Quitar</button></span>
              </div>
            ))}
          </div>
        )}
        {lleva && pagoBloqueado(u, tipo) && cajaBloqueo(avDe(u))}
        {lleva && !pagoBloqueado(u, tipo) && (
          <div className="mt-2 grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-2">
            <input className="input !py-2" type="number" inputMode="decimal" step="any" placeholder="Otro monto" value={montos[clave] ?? ""}
              onChange={(e) => setMontos((m) => ({ ...m, [clave]: e.target.value }))} />
            <button disabled={ocupado === clave} onClick={() => pagar(u, tipo, montoEscrito > 0 ? montoEscrito : falta, falta)}
              className="rounded-lg border border-amber-500/60 px-2 py-3 text-sm leading-tight text-amber-300 active:bg-amber-500/10">
              {tipo === "Costo" ? (montoEscrito > 0 ? `Pagué ${mxn(montoEscrito)}` : `Pagué: ${mxn(falta)}`) : (montoEscrito > 0 ? `Me pagué ${mxn(montoEscrito)}` : `Me pagué: ${mxn(falta)}`)}
            </button>
          </div>
        )}
      </div>
    );
  }

  // tarjeta de un lote con un socio
  const tarjetaSocio = (u) => {
          const l = lineas(u);
          const sinV = sinVentasU(u);
          const ver = verPagado || sinV; // un lote sin ventas muestra todo, aunque esté al corriente
          const verCosto = l.tieneCosto && (ver || l.falCosto > TOL), verGan = l.tieneGan && (ver || l.falGan > TOL);
          return (
            <div key={u.k} className="card space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate">{u.nombre}</div>
                  <div className="text-xs text-white/50">{u.socio}{u.productos.length > 1 ? ` · ${u.productos.length} productos` : ""}{sinV ? " · sin ventas aún" : ""}</div>
                </div>
                {chipPct(u.productos)}
              </div>
              <BarraAvance a={avDe(u)} />
              <RepartoPct socios={[{ nombre: u.socio, pct: u.pct }]} imp={imp} share={partes[kU(u)] ?? 1} hayVentas={(avDe(u)?.ventas || 0) > 0} yo={miPct(u.pct, kU(u))} canales={[...gravados].join(" y ") || "ningún canal"} />
              {verCosto && linea({ u, tipo: "Costo", debe: u.debeCosto, pagado: u.pagCosto, falta: l.falCosto })}
              {verGan && linea({ u, tipo: "Ganancia", debe: u.parte, pagado: u.pagGan, falta: l.falGan })}
              {!verCosto && !verGan && <p className="text-xs text-white/40">{sinV ? "Sin ventas aún. El costo lo pagaste tú, no hay nada que regresar." : "Nada pendiente."}</p>}
            </div>
          );
  };

  // tarjeta de un lote mío (Yo): inversión y ganancia propias
  const tarjetaYo = (l) => {
    const u = { k: `Y|${l.k}`, socio: "Yo", lote: l.idLote, idProducto: l.idLote ? null : l.idProd, productos: l.productos, pagos: l.pagos };
              const falInv = r2(l.puse - l.pagCosto), falGan = r2(l.mia - l.pagGan);
              const tieneInv = l.puse > TOL || l.pagCosto > TOL, tieneGan = Math.abs(l.mia) > TOL || l.pagGan > TOL;
              if (!tieneInv && !tieneGan) return null;
              if (!coincide(l.nombre, l.idLote || "", [...l.socios], txtProds(l.productos))) return null;
              const sinV = n(l.vend) === 0;
              if (conVentas === "con" && sinV) return null;
              if (conVentas === "sin" && !sinV) return null;
              if (conVentas === "listos" && !listoYo(l)) return null;
              if (!verPagado && !sinV && !((tieneInv && falInv > TOL) || (tieneGan && falGan > TOL))) return null;
              return (
                <div key={l.k} className="card space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate">{l.nombre}</div>
                      <div className="text-xs text-white/50">{l.socios.size ? `Con ${[...l.socios].join(", ")}` : "Solo mío"} · reparto: {repartoTxt(l)}{l.productos.length > 1 ? ` · ${l.productos.length} productos` : ""}</div>
                    </div>
                    {chipPct(l.productos)}
                  </div>
                  <BarraAvance a={avances[l.idLote || `P|${l.idProd}`]} />
                  <RepartoPct socios={[...l.porSocio.entries()].map(([nombre, x]) => ({ nombre, pct: x.pct }))} imp={imp} share={partes[l.k] ?? 1} hayVentas={(avances[l.idLote || `P|${l.idProd}`]?.ventas || 0) > 0}
                    yo={l.porSocio.size === 0 ? miPct(0, l.k) : l.porSocio.size === 1 && l.productos.every((p) => esSocio(p.socio)) ? miPct([...l.porSocio.values()][0].pct, l.k) : null} canales={[...gravados].join(" y ") || "ningún canal"} />
                  {tieneInv && (verPagado || sinV || falInv > TOL) && lineaYo({ u, l, tipo: "Costo", debe: l.puse, pagado: l.pagCosto, falta: falInv })}
                  {tieneGan && (verPagado || sinV || falGan > TOL) && lineaYo({ u, l, tipo: "Ganancia", debe: l.mia, pagado: l.pagGan, falta: falGan })}
                </div>
              );
  };

  const numLote = (id) => { const m = String(id || "").match(/\d+/); return m ? Number(m[0]) : -1; };
  const lista = (() => {
    const out = filas.map((u) => ({ o: numLote(u.lote), t: 0, el: tarjetaSocio(u) }));
    if (filtro === "Todos") yo.lotesYo.forEach((l) => { if (l.socios.size > 0 && l.puse <= TOL && l.pagCosto <= TOL) return; /* mi ganancia de lotes con socio está en "Mis lotes (Yo)" */ const el = tarjetaYo(l); if (el) out.push({ o: numLote(l.idLote), t: 1, el }); });
    return out.sort((a, b) => b.o - a.o || a.t - b.t);
  })();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Socios</h1>
        <span className="flex gap-4 text-sm"><button className="text-sky-300" onClick={() => setFiltro(filtro === "Yo" ? "Todos" : "Yo")}>{filtro === "Yo" ? "← Socios" : "Mis lotes (Yo) →"}</button><Link href="/pagarme" className="text-emerald-400">Ya me puedo pagar →</Link><Link href="/datos/pagos_socios" className="text-amber-400">Editar pagos →</Link></span>
      </div>
      <div className="-mt-3 flex items-center justify-between text-xs text-white/40">
        <span>{hora ? `Actualizado ${hora.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}` : "Cargando…"}</span>
        <button className="text-amber-300 underline" onClick={cargar}>Actualizar</button>
      </div>

      {nuevo ? (
        <div className="card space-y-2">
          <div className="font-semibold">Agregar socio</div>
          <input className="input" placeholder="Nombre del socio" autoFocus value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          <label className="flex items-center justify-between text-sm text-white/70">
            Reparto: % de la ganancia que se lleva él
            <span className="flex items-center gap-1">
              <input className="input !w-20 text-right" type="number" min="0" max="100" placeholder={String(Math.round(pctBase * 100))}
                value={nuevo.pct} onChange={(e) => setNuevo({ ...nuevo, pct: e.target.value })} />%
            </span>
          </label>
          <div className="flex gap-2">
            <button className="btn flex-1" onClick={agregarSocio}>Guardar socio</button>
            <button className="rounded-lg border border-white/15 px-4 text-white/70" onClick={() => setNuevo(null)}>Cancelar</button>
          </div>
        </div>
      ) : (
        <button className="btn w-full" onClick={() => { setMsg(null); setNuevo({ nombre: "", pct: "" }); }}>+ Agregar socio</button>
      )}
      {msg && <p className="text-sm text-red-300">{msg}</p>}

      <label className="card flex items-center justify-between text-sm text-white/70">
        Reparto por defecto: % de la ganancia que se lleva el socio
        <span className="flex items-center gap-1">
          <input className="input !w-20 text-right" type="number" min="0" max="100" value={Math.round(pctBase * 100)}
            onChange={(e) => setPctBase(Number(e.target.value) / 100)} onBlur={(e) => guardarPctBase(Number(e.target.value) / 100)} />%
        </span>
      </label>

      <div className="card space-y-2 text-sm text-white/70">
        <label className="flex items-center justify-between">
          Impuestos: % de la ganancia que se aparta
          <span className="flex items-center gap-1">
            <input className="input !w-20 text-right" type="number" min="0" max="100" step="any" value={Math.round(imp * 10000) / 100}
              onChange={(e) => setImp(Number(e.target.value) / 100)}
              onBlur={async (e) => { await sb.from("config").upsert({ clave: "porcentaje_impuestos", valor: Number(e.target.value) / 100 }); cargar(); }} />%
          </span>
        </label>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="text-white/50">Solo se aparta de las ventas de:</span>
          {CANALES_IMP.map((c) => (
            <label key={c} className="flex items-center gap-1.5">
              <input type="checkbox" checked={gravados.has(c)}
                onChange={async (e) => { await sb.from("config").upsert({ clave: PREFIJO_IMP + c, valor: e.target.checked ? 1 : 0 }); cargar(); }} />{c}
            </label>
          ))}
        </div>
        <p className="text-xs text-white/45">
          Resumen: socio {pctTxt(pctBase)} por defecto{Object.keys(pcts).length ? ` (${Object.entries(pcts).map(([nom, v]) => `${nom} ${pctTxt(v)}`).join(", ")})` : ""} · yo lo que queda · impuestos {pctTxt(imp)} solo en ventas de {[...gravados].join(" y ") || "ningún canal"}, el resto de canales paga 0%.
          En un lote con ventas de varios canales el impuesto se combina: {pctTxt(imp)} × la parte de las ventas que viene de esos canales.
        </p>
      </div>

      {avisos.length > 0 && (
        <details className="card border-amber-500/40">
          <summary className="cursor-pointer text-sm text-amber-300">{avisos.length} avisos sobre los datos</summary>
          <ul className="mt-3 space-y-2 text-sm text-white/70">
            {avisos.map((a, i) => (
              <li key={i}>{a.t} {a.a && <Link href={a.a} className="text-amber-400 underline">Corregir</Link>}</li>
            ))}
          </ul>
        </details>
      )}

      <section className="space-y-2">
        {resumen.length > 0 && <p className="text-xs text-white/40">Toca un socio para ver solo sus lotes.</p>}
        {resumen.map((s) => (
          <div key={s.socio} className={`card cursor-pointer transition-colors hover:border-amber-500/50 ${filtro === s.socio ? "!border-amber-500 bg-amber-500/10" : ""}`}
            onClick={(e) => { if (e.target.closest("input,label,button,a")) return; setFiltro(filtro === s.socio ? "Todos" : s.socio); }}>
            <div className="flex items-baseline justify-between">
              <span className="font-semibold">{s.socio}</span>
              <span className={s.debo > TOL ? "font-bold text-amber-400" : s.debo < -TOL ? "text-sky-300" : "text-emerald-400"}>
                {s.debo > TOL ? `Debo ${mxn(s.debo)}` : s.debo < -TOL ? `Pagado de más ${mxn(-s.debo)}` : "Al corriente"}
              </span>
            </div>
            <label className="mt-1 flex items-center justify-between text-xs text-white/50">
              Reparto: % de la ganancia que se lleva {s.socio}
              <span className="flex items-center gap-1">
                <input className="input !w-16 !py-1 text-right" type="number" min="0" max="100" value={Math.round(pctDe(s.socio) * 100)}
                  onChange={(e) => setPcts({ ...pcts, [s.socio]: Number(e.target.value) / 100 })}
                  onBlur={(e) => guardarPctSocio(s.socio, Number(e.target.value) / 100)} />%
              </span>
            </label>
            <div className="mt-2 space-y-1 text-sm">
              <div className="flex items-baseline justify-between">
                <span className="text-white/70">Utilidad que le toca</span>
                <span><b>{mxn(s.parte)}</b> <span className="text-xs text-white/50">· pagado {mxn(s.pagGan)} · falta </span><b className="text-amber-400">{mxn(Math.max(s.parte - s.pagGan, 0))}</b></span>
              </div>
              {(Math.abs(s.cpr) > TOL || s.pagCosto > TOL) && (
                <div className="flex items-baseline justify-between">
                  <span className="text-white/70">Inversión</span>
                  <span><b>{mxn(s.cpr)}</b> <span className="text-xs text-white/50">· pagado {mxn(s.pagCosto)} · falta </span><b className="text-amber-400">{mxn(Math.max(s.cpr - s.pagCosto, 0))}</b></span>
                </div>
              )}
            </div>
          </div>
        ))}
        {resumen.length === 0 && <p className="text-sm text-white/50">Aún no hay productos con socio.</p>}
      </section>

      <section className="space-y-3">
        {nombres.includes(filtro) && filtro !== "Todos" && filtro !== "Yo" && (
          <div className="flex items-center justify-between rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
            <span>Mostrando solo los lotes de <b>{filtro}</b></span>
            <button className="text-amber-300 underline" onClick={() => setFiltro("Todos")}>Ver todos</button>
          </div>
        )}
        <div className="relative">
          <input className="input !pr-9" type="search" placeholder="Buscar lote, producto o socio…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          {busca && <button aria-label="Borrar búsqueda" onClick={() => setBusca("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50">✕</button>}
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-white/50">Lotes:</span>
          <div className="flex flex-wrap gap-px rounded-md border border-white/15 p-0.5">
            {[["todos", "Todos"], ["listos", `Listos para repartir (${cuentaVentas.listos})`], ["con", `Con ventas (${cuentaVentas.con})`], ["sin", `Sin ventas (${cuentaVentas.sin})`]].map(([v, l]) => (
              <button key={v} onClick={() => setConVentas(v)} className={`rounded-[3px] px-3 py-1 ${conVentas === v ? "bg-amber-500/25 text-white" : "text-white/60"}`}>{l}</button>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm text-white/60">
          <input type="checkbox" checked={alCorriente} onChange={(e) => setAlCorriente(e.target.checked)} /> Mostrar también lo que ya está pagado
        </label>
        {filtro === "Yo" && (
          <>
            <div className="card space-y-1 text-sm">
              <div className="flex items-baseline justify-between">
                <span className="text-white/70">Ganancia que me toca</span>
                <span><b>{mxn(yo.totYo.gan)}</b> <span className="text-xs text-white/50">· me pagué {mxn(yo.totYo.pagGan)} · falta </span><b className="text-amber-400">{mxn(yo.totYo.gan - yo.totYo.pagGan)}</b></span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-white/70">Impuestos a apartar ({pctTxt(imp)} solo de ventas {[...gravados].join(" y ") || "—"})</span>
                <b className="text-sky-300">{mxn(yo.totYo.imp)}</b>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-white/70">Inversión (costo de mis lotes)</span>
                <span><b>{mxn(yo.totYo.inv)}</b> <span className="text-xs text-white/50">· pagué {mxn(yo.totYo.pagInv)} · falta </span><b className="text-amber-400">{mxn(yo.totYo.inv - yo.totYo.pagInv)}</b></span>
              </div>
            </div>
            {yo.lotesYo.map(tarjetaYo)}
          </>
        )}
        {filtro !== "Yo" && lista.map((it) => it.el)}
        {filtro !== "Yo" && lista.length === 0 && <p className="text-sm text-white/50">{q ? `No encontré nada con “${busca}”.` : "Nada pendiente con este filtro."}</p>}
        <p className="text-xs text-white/40">
          Lo que corresponde se calcula con las ventas capturadas. Si capturas una venta después de haber pagado, solo te muestra lo que falta; nada se duplica.
        </p>
      </section>

      {pagos.length > 0 && (
        <button onClick={borrarTodos} className="w-full rounded-lg border border-red-500/50 py-3 text-sm text-red-300 active:bg-red-500/10">
          Borrar todos los pagos ({pagos.length})
        </button>
      )}
    </div>
  );
}
