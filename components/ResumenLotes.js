"use client";
import { useEffect, useMemo, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { mxn } from "@/lib/format";
import { useRefrescar } from "@/lib/useRefrescar";
import FotoLote from "@/components/FotoLote";
import PagoLote from "@/components/PagoLote";
import { desgloseLote } from "@/lib/traza";
import { PREFIJO_PCT } from "@/lib/socios";
import { canalesGravados, parteGravada } from "@/lib/impuesto";
import RepartoPct from "@/components/RepartoPct";

const n = (x) => Number(x || 0);
const r2 = (x) => Math.round(x * 100) / 100;

// Una tarjeta por lote con lo que importa del inventario: cuántas piezas quedan, a cuánto, y qué ganancia dejaría.
export default function ResumenLotes({ onVerLote, soloLote, onBorrado, onCambio }) {
  const sb = useMemo(() => supabaseBrowser(), []);
  const [datos, setDatos] = useState(null);
  const [q, setQ] = useState("");
  const [todos, setTodos] = useState(false);
  const [editando, setEditando] = useState(null); // id del lote que se está renombrando
  const [nombreNuevo, setNombreNuevo] = useState("");
  const [err, setErr] = useState("");
  const [borrando, setBorrando] = useState(null); // { id, nombre, prods, ventas, monto, pagos } esperando confirmación
  const [ocupado, setOcupado] = useState(false);
  // ajustar costos del lote (tipo de cambio o monto extra repartido)
  const [ajustando, setAjustando] = useState(null); // id del lote
  const [modo, setModo] = useState("tc");           // "tc" | "monto"
  const [tcViejo, setTcViejo] = useState("");
  const [tcNuevo, setTcNuevo] = useState("");
  const [incluirExtras, setIncluirExtras] = useState(true);
  const [monto, setMonto] = useState("");
  const [aviso, setAviso] = useState("");

  const cargar = async () => {
    const [p, l, lc, po, vt, cf] = await Promise.all([
      sb.from("v_productos").select("id_producto,id_lote,categoria,socio,cantidad,inventario,vendidas,costo_total,costo_inventario,costo_unitario,reventa,venta_total").range(0, 4999),
      sb.from("v_lotes").select("id_lote,nombre,fecha,venta").order("id_lote", { ascending: false }).range(0, 4999),
      sb.from("lotes").select("id_lote,compra").range(0, 4999), // si aún no existe la columna se ignora
      sb.from("productos").select("id_producto,precio_origen").range(0, 4999),
      sb.from("ventas").select("id_producto,canal,monto_neto,estado").not("id_producto", "is", null).neq("estado", "Reembolso").range(0, 4999), // para saber qué parte de cada lote se vendió por TikTok y qué parte por fuera
      sb.from("config").select("clave,valor"),
    ]);
    const ventasPor = {};
    (vt.data || []).forEach((v) => { (ventasPor[v.id_producto] ||= []).push(v); });
    setDatos({
      cfg: cf.data || [], ventasPor,
      prods: p.data || [], lotes: l.data || [],
      compras: lc.error ? {} : Object.fromEntries((lc.data || []).filter((x) => x.compra).map((x) => [x.id_lote, x.compra])),
      origen: po.error ? {} : Object.fromEntries((po.data || []).filter((x) => x.precio_origen != null).map((x) => [x.id_producto, Number(x.precio_origen)])),
    });
  };
  useEffect(() => { cargar(); }, [sb]);
  useRefrescar(() => { if (!editando) cargar(); });

  // porcentajes del reparto de la ganancia del lote: socio, yo e impuestos (el impuesto solo va sobre lo vendido por TikTok)
  const repartoDe = (ps, idLote) => {
    const cfg = datos.cfg || [], val = (k) => cfg.find((c) => c.clave === k)?.valor;
    const imp = val("porcentaje_impuestos") != null ? n(val("porcentaje_impuestos")) : 0.1;
    const base = val("porcentaje_socio") != null ? n(val("porcentaje_socio")) : 0.5;
    const gravados = canalesGravados(cfg);
    const reales = ps.filter((p) => p.categoria !== "Costo extra");
    const esSocio = (x) => x && !["Yo", "—", ""].includes(x);
    const nombres = [...new Set(reales.map((p) => p.socio).filter(esSocio))];
    const socios = nombres.map((nombre) => ({ nombre, pct: val(PREFIJO_PCT + nombre) != null ? n(val(PREFIJO_PCT + nombre)) : base }));
    const share = parteGravada(ps, datos.ventasPor || {}, gravados)[idLote] ?? 1;
    const ef = imp * share;
    const hayVentas = ps.some((p) => (datos.ventasPor?.[p.id_producto] || []).length > 0);
    const yo = socios.length === 0 ? 1 - ef : socios.length === 1 && reales.every((p) => esSocio(p.socio)) ? Math.max(1 - socios[0].pct - ef, 0) : null;
    return { socios, imp, share, hayVentas, yo, canales: [...gravados].join(" y ") || "ningún canal" };
  };

  const filas = useMemo(() => {
    if (!datos) return [];
    return datos.lotes.map((l) => {
      const ps = datos.prods.filter((p) => p.id_lote === l.id_lote);
      const reales = ps.filter((p) => p.categoria !== "Costo extra");
      const disp = reales.reduce((t, p) => t + n(p.inventario), 0);
      const costoLote = ps.reduce((t, p) => t + n(p.costo_total), 0);
      const reventaDisp = reales.reduce((t, p) => t + n(p.inventario) * n(p.reventa || p.costo_unitario), 0);
      const sinPrecio = reales.filter((p) => n(p.inventario) > 0 && !n(p.reventa)).length;
      const vendido = n(l.venta);
      return {
        id: l.id_lote, nombre: l.nombre, productos: reales.length,
        piezas: reales.reduce((t, p) => t + n(p.cantidad), 0), disp,
        vendidas: reales.reduce((t, p) => t + n(p.vendidas), 0),
        costoLote, vendido, costoDisp: reales.reduce((t, p) => t + n(p.costo_inventario), 0),
        reventaDisp, sinPrecio, ganEstimada: vendido + reventaDisp - costoLote,
        desg: desgloseLote(ps, datos.compras?.[l.id_lote], datos.origen || {}),
        rep: repartoDe(ps, l.id_lote),
      };
    });
  }, [datos]);

  async function renombrar(id) {
    const nombre = nombreNuevo.trim();
    if (!nombre) return setErr("Escribe un nombre");
    setErr("");
    const { error } = await sb.from("lotes").update({ nombre }).eq("id_lote", id);
    if (error) return setErr(error.message);
    setDatos((d) => ({ ...d, lotes: d.lotes.map((l) => (l.id_lote === id ? { ...l, nombre } : l)) }));
    setEditando(null);
  }
  // Qué le pasaría a cada producto del lote con el ajuste escrito (sin guardar nada todavía)
  function calcularAjuste(id) {
    const ps = datos.prods.filter((p) => p.id_lote === id);
    const antes = ps.reduce((t, p) => t + n(p.costo_total), 0);
    let cambios;
    if (modo === "tc") {
      const a = Number(tcViejo), b = Number(tcNuevo);
      if (!(a > 0 && b > 0)) return { error: "Escribe el tipo de cambio que pusiste y el correcto" };
      cambios = ps.filter((p) => incluirExtras || p.categoria !== "Costo extra").map((p) => ({ id: p.id_producto, nuevo: r2((n(p.costo_total) * b) / a) }));
    } else {
      const m = Number(monto);
      if (!m) return { error: "Escribe cuánto sumar (o restar, con signo −)" };
      const base = ps.filter((p) => p.categoria !== "Costo extra" && n(p.costo_total) > 0);
      const suma = base.reduce((t, p) => t + n(p.costo_total), 0);
      if (!suma) return { error: "Este lote no tiene productos con costo para repartir" };
      let resto = m;
      cambios = base.map((p, i) => {
        const parte = i === base.length - 1 ? resto : r2((m * n(p.costo_total)) / suma);
        resto = r2(resto - parte);
        return { id: p.id_producto, nuevo: r2(n(p.costo_total) + parte) };
      });
    }
    if (cambios.some((c) => c.nuevo < 0)) return { error: "Con ese ajuste algún producto quedaría con costo negativo" };
    const delta = cambios.reduce((t, c) => t + c.nuevo - n(ps.find((p) => p.id_producto === c.id).costo_total), 0);
    return { cambios, antes, despues: r2(antes + delta), n: cambios.length };
  }
  async function aplicarAjuste(id) {
    const calc = calcularAjuste(id);
    if (calc.error) return setErr(calc.error);
    setOcupado(true); setErr("");
    const rs = await Promise.all(calc.cambios.map((c) => sb.from("productos").update({ costo_total: c.nuevo }).eq("id_producto", c.id)));
    setOcupado(false);
    const fallo = rs.find((r) => r.error);
    await cargar(); onCambio?.();
    if (fallo) return setErr("Algunos productos no se actualizaron: " + fallo.error.message + ". Revisa los costos.");
    setAjustando(null); setTcViejo(""); setTcNuevo(""); setMonto("");
    setAviso(`${id}: el costo del lote pasó de ${mxn(calc.antes)} a ${mxn(calc.despues)}.`);
  }

  // Cuenta qué se llevaría el lote antes de borrarlo
  async function pedirBorrar(x) {
    setErr(""); setOcupado(true);
    const ids = (datos.prods.filter((p) => p.id_lote === x.id)).map((p) => p.id_producto);
    const ventasQ = [sb.from("ventas").select("id_venta,monto_neto").eq("id_lote", x.id).range(0, 4999)];
    const pagosQ = [sb.from("pagos_socios").select("id_pago").eq("id_lote", x.id).range(0, 4999)];
    if (ids.length) {
      ventasQ.push(sb.from("ventas").select("id_venta,monto_neto").in("id_producto", ids).range(0, 4999));
      pagosQ.push(sb.from("pagos_socios").select("id_pago").in("id_producto", ids).range(0, 4999));
    }
    const rs = await Promise.all([...ventasQ, ...pagosQ]);
    setOcupado(false);
    const fallo = rs.find((r) => r.error);
    if (fallo) return setErr(fallo.error.message);
    const vs = new Map(), pg = new Set();
    rs.slice(0, ventasQ.length).forEach((r) => (r.data || []).forEach((v) => vs.set(v.id_venta, n(v.monto_neto))));
    rs.slice(ventasQ.length).forEach((r) => (r.data || []).forEach((g) => pg.add(g.id_pago)));
    setBorrando({ id: x.id, nombre: x.nombre, ids, ventas: vs.size, monto: [...vs.values()].reduce((a, b) => a + b, 0), pagos: pg.size });
  }
  async function borrarLote() {
    const b = borrando; if (!b) return;
    setOcupado(true); setErr("");
    // orden: primero lo que depende (ventas, pagos), luego productos, al final el lote
    const pasos = [
      () => sb.from("ventas").delete().eq("id_lote", b.id),
      () => sb.from("pagos_socios").delete().eq("id_lote", b.id),
      ...(b.ids.length ? [
        () => sb.from("ventas").delete().in("id_producto", b.ids),
        () => sb.from("pagos_socios").delete().in("id_producto", b.ids),
        () => sb.from("productos").delete().in("id_producto", b.ids),
      ] : []),
      () => sb.from("lotes").delete().eq("id_lote", b.id),
    ];
    for (const paso of pasos) {
      const { error } = await paso();
      if (error) { setOcupado(false); setErr("No se pudo borrar: " + error.message + ". Puede que haya quedado a medias; recarga y revisa."); await cargar(); return; }
    }
    setOcupado(false); setBorrando(null); await cargar(); onBorrado?.();
  }
  const sinNombre = (x) => !x.nombre || x.nombre.trim() === x.id || /^lote\s*[a-z]?\d*$/i.test(x.nombre.trim());

  const t = (txt) => (txt || "").toLowerCase();
  const vistas = soloLote ? filas.filter((x) => x.id === soloLote) : filas.filter((x) => (todos || x.disp > 0) && (!q.trim() || t(x.nombre).includes(t(q.trim())) || t(x.id).includes(t(q.trim()))));
  const tot = vistas.reduce((a, x) => ({ disp: a.disp + x.disp, piezas: a.piezas + x.piezas, costoDisp: a.costoDisp + x.costoDisp, reventaDisp: a.reventaDisp + x.reventaDisp }), { disp: 0, piezas: 0, costoDisp: 0, reventaDisp: 0 });

  if (!datos) return <p className="text-white/50">Cargando…</p>;
  const Dato = ({ l, v, cls = "" }) => (<div><div className="text-[0.6875rem] uppercase tracking-wide text-white/50">{l}</div><div className={`font-semibold ${cls}`}>{v}</div></div>);

  // se llama como función (no como componente) para no perder el foco al escribir
  const PanelAjuste = ({ x }) => {
    const calc = calcularAjuste(x.id);
    const chipM = (m, t) => (
      <button className={`flex-1 rounded-lg border py-2 text-sm ${modo === m ? "border-amber-500 bg-amber-500/20 text-amber-300" : "border-white/15 text-white/60"}`} onClick={() => { setModo(m); setErr(""); }}>{t}</button>
    );
    return (
      <div className="space-y-3 border-t border-white/10 pt-3 text-sm">
        <div className="flex gap-2">{chipM("tc", "Tipo de cambio")}{chipM("monto", "Sumar / restar monto")}</div>
        {modo === "tc" ? (
          <>
            <p className="text-xs text-white/50">Corrige el tipo de cambio de este lote: el costo de cada producto se recalcula con el correcto (incluye aduana y tax, porque van sobre el mismo precio).</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-white/60">Puse
                <input className="input mt-1 !py-2" type="number" step="any" inputMode="decimal" placeholder="18" value={tcViejo} onChange={(e) => setTcViejo(e.target.value)} />
              </label>
              <label className="text-xs text-white/60">Debió ser
                <input className="input mt-1 !py-2" type="number" step="any" inputMode="decimal" placeholder="17.3" value={tcNuevo} onChange={(e) => setTcNuevo(e.target.value)} />
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs text-white/60">
              <input type="checkbox" checked={incluirExtras} onChange={(e) => setIncluirExtras(e.target.checked)} /> Aplicar también a los costos extra del lote (Tax, aduana…)
            </label>
          </>
        ) : (
          <>
            <p className="text-xs text-white/50">Por ejemplo, la aduana cobró más. El monto se reparte entre los productos según lo que cuesta cada uno, así sube su costo por pieza. Con signo − resta.</p>
            <input className="input !py-2" type="number" step="any" inputMode="decimal" placeholder="Monto en MXN (ej. 1800 o −300)" value={monto} onChange={(e) => setMonto(e.target.value)} />
          </>
        )}
        {calc.error
          ? <p className="text-xs text-white/40">{calc.error}</p>
          : <p className="rounded-lg bg-white/5 p-2 text-xs text-white/70">Costo del lote: <b>{mxn(calc.antes)}</b> → <b className="text-amber-300">{mxn(calc.despues)}</b> ({calc.despues - calc.antes >= 0 ? "+" : "−"}{mxn(Math.abs(calc.despues - calc.antes))}) · {calc.n} producto{calc.n === 1 ? "" : "s"}</p>}
        {err && <p className="text-red-300">{err}</p>}
        <div className="flex gap-2">
          <button disabled={ocupado || !!calc.error} className="btn flex-1 !py-2 disabled:opacity-40" onClick={() => aplicarAjuste(x.id)}>{ocupado ? "Guardando…" : "Aplicar ajuste"}</button>
          <button className="rounded-lg border border-white/20 px-4 text-sm" onClick={() => { setAjustando(null); setErr(""); }}>Cancelar</button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {!soloLote && <input className="input" placeholder="Buscar lote…" value={q} onChange={(e) => setQ(e.target.value)} />}
      {!soloLote && <label className="flex items-center gap-2 text-sm text-white/60">
        <input type="checkbox" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Mostrar también los lotes agotados
      </label>}
      {!soloLote && <div className="grid grid-cols-3 gap-2">
        <div className="card !p-3"><div className="text-[0.6875rem] uppercase tracking-wide text-white/50">Disponibles</div><div className="font-bold text-amber-400">{tot.disp.toLocaleString("es-MX")}</div></div>
        <div className="card !p-3"><div className="text-[0.6875rem] uppercase tracking-wide text-white/50">A costo</div><div className="font-bold text-amber-400">{mxn(tot.costoDisp)}</div></div>
        <div className="card !p-3"><div className="text-[0.6875rem] uppercase tracking-wide text-white/50">A reventa</div><div className="font-bold text-amber-400">{mxn(tot.reventaDisp)}</div></div>
      </div>}
      {!soloLote && <p className="text-xs text-white/40">{vistas.length} lotes · toca uno para ver sus productos (clic derecho para abrirlo en pestaña nueva)</p>}
      {vistas.map((x) => (
        <div key={x.id} className="card space-y-3 active:bg-transparent">
          <a href={`/inventario?lote=${x.id}`} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; e.preventDefault(); onVerLote(x.id); }} className="block w-full space-y-3 text-left">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate font-semibold">{x.nombre}</div>
                <div className="text-xs text-white/50">{x.id} · {x.productos} producto{x.productos === 1 ? "" : "s"}{sinNombre(x) && <span className="text-amber-300"> · sin nombre</span>}</div>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-2xl font-bold text-amber-400">{x.disp}</div>
                <div className="text-xs text-white/50">de {x.piezas} disponibles</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <Dato l="Costo del lote" v={mxn(x.costoLote)} />
              <Dato l="Vendido" v={mxn(x.vendido)} />
              <Dato l="Disponible a costo" v={mxn(x.costoDisp)} />
              <Dato l="Disponible a reventa" v={mxn(x.reventaDisp)} />
              <Dato l="Ganancia si vendes todo" v={`${mxn(x.ganEstimada)}${x.costoLote > 0 ? ` · ${x.ganEstimada >= 0 ? "+" : ""}${Math.round((x.ganEstimada / x.costoLote) * 100)}%` : ""}`} cls={x.ganEstimada >= 0 ? "text-emerald-400" : "text-red-400"} />
              <Dato l="Piezas vendidas" v={x.vendidas.toLocaleString("es-MX")} />
              <Dato l="Aduana (la pagas tú)" v={montoAduana(x.desg)} />
              <Dato l="Cruce USA–México (lo pagas tú)" v={montoCruce(x.desg)} />
              {x.desg.direccion && <Dato l="Enviado a" v={x.desg.direccion} />}
              {x.desg.tarjeta && <Dato l="Pagado con" v={x.desg.tarjeta} />}
            </div>
            <div className="border-t border-white/10 pt-2">
              <div className="mb-1 text-[0.6875rem] uppercase tracking-wide text-white/50">Cómo se reparte la ganancia</div>
              <RepartoPct socios={x.rep.socios} imp={x.rep.imp} share={x.rep.share} hayVentas={x.rep.hayVentas} yo={x.rep.yo} canales={x.rep.canales} />
            </div>
            {x.sinPrecio > 0 && <div className="text-xs text-amber-300/80">{x.sinPrecio} producto{x.sinPrecio === 1 ? "" : "s"} sin precio de reventa (se cuenta a costo)</div>}
          </a>
          {soloLote && <DesgloseCosto x={x} />}
          {soloLote && <PagoLote idLote={x.id} costoLote={x.costoLote} prodIds={datos.prods.filter((p) => p.id_lote === x.id).map((p) => p.id_producto)} />}
          {soloLote && <FotoLote idLote={x.id} />}
          {editando === x.id ? (
            <div className="space-y-2 border-t border-white/10 pt-3">
              <input className="input" autoFocus placeholder="Nombre del lote" value={nombreNuevo} onChange={(e) => setNombreNuevo(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") renombrar(x.id); if (e.key === "Escape") setEditando(null); }} />
              {err && <p className="text-sm text-red-300">{err}</p>}
              <div className="flex gap-2">
                <button className="btn flex-1 !py-2" onClick={() => renombrar(x.id)}>Guardar nombre</button>
                <button className="rounded-lg border border-white/20 px-4 text-sm" onClick={() => setEditando(null)}>Cancelar</button>
              </div>
            </div>
          ) : ajustando === x.id ? (
            PanelAjuste({ x })
          ) : borrando?.id === x.id ? (
            <div className="space-y-2 border-t border-red-500/30 pt-3 text-sm">
              <p className="text-red-300">
                Vas a borrar <b>{x.nombre}</b> y con él: {borrando.ids.length} producto{borrando.ids.length === 1 ? "" : "s"}
                {borrando.ventas > 0 && <>, <b>{borrando.ventas} venta{borrando.ventas === 1 ? "" : "s"} ({mxn(borrando.monto)})</b></>}
                {borrando.pagos > 0 && <>, {borrando.pagos} pago{borrando.pagos === 1 ? "" : "s"} a socios</>}. No se puede deshacer.
              </p>
              {err && <p className="text-red-300">{err}</p>}
              <div className="flex gap-2">
                <button disabled={ocupado} className="flex-1 rounded-lg border border-red-500/60 py-2 text-red-300 active:bg-red-500/10" onClick={borrarLote}>{ocupado ? "Borrando…" : "Sí, borrar todo"}</button>
                <button className="rounded-lg border border-white/20 px-4 text-sm" onClick={() => setBorrando(null)}>Cancelar</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-white/10 pt-3 text-sm">
              {err && <p className="w-full text-red-300">{err}</p>}
              {aviso && aviso.startsWith(x.id + ":") && <p className="w-full text-emerald-300">{aviso}</p>}
              <button className="text-amber-300" onClick={() => { setErr(""); setBorrando(null); setNombreNuevo(x.nombre || ""); setEditando(x.id); }}>Renombrar</button>
              <a className="font-medium text-amber-300" href={`/compras/nueva?lote=${x.id}`}>✎ Editar compra</a>
              <button className="text-amber-300/80" onClick={() => { setErr(""); setAviso(""); setBorrando(null); setModo("tc"); setAjustando(x.id); }}>💱 Ajuste rápido</button>
              <button disabled={ocupado} className="text-red-400" onClick={() => pedirBorrar(x)}>🗑 Borrar lote</button>
            </div>
          )}
        </div>
      ))}
      {vistas.length === 0 && !soloLote && <p className="text-sm text-white/50">No hay lotes con inventario.</p>}
    </div>
  );
}


const montoAduana = (d) => (d.completo ? mxn(d.aduana) : d.hayCompra && d.aduanaPct > 0 ? `${d.aduanaPct}% · falta el monto` : d.hayCompra ? "$0" : "sin registrar");
const montoCruce = (d) => (d.completo || d.hayCompra ? mxn(d.cruce || 0) : "sin registrar");

// De dónde sale el costo del lote, línea por línea (misma fórmula que Compra y Socios)
function DesgloseCosto({ x }) {
  const d = x.desg;
  const filas = d.completo
    ? [["Productos", d.producto], ["Envío", d.envio], ["Tax de USA", d.tax], ["Aduana a México", d.aduana], ["Cruce USA–México", d.cruce], ["Costos extra", d.extra], ["Ajustes a mano", d.ajuste]].filter(([, v]) => Math.abs(v) > 0.5)
    : [];
  return (
    <div className="rounded-md border border-white/10 p-4 text-sm">
      <div className="mb-2 font-semibold">De dónde sale el costo</div>
      {d.completo ? (
        <>
          <div className="space-y-1">
            {filas.map(([l, v]) => (
              <div key={l} className="flex justify-between gap-3">
                <span className={l.startsWith("Aduana") || l.startsWith("Cruce") ? "text-amber-300" : "text-white/70"}>{l}{l.startsWith("Aduana") || l.startsWith("Cruce") ? " · la pagas tú" : ""}</span>
                <span className="tabular-nums">{mxn(v)}</span>
              </div>
            ))}
            <div className="flex justify-between gap-3 border-t border-white/10 pt-1 font-semibold"><span>Costo del lote</span><span className="tabular-nums">{mxn(d.total)}</span></div>
          </div>
          <p className="mt-2 text-xs text-white/50">A los socios solo se les regresa producto + envío + tax. La aduana y el cruce los pagas tú en efectivo y no cuentan como "por pagar".</p>
        </>
      ) : (
        <div className="space-y-1 text-white/70">
          <p>Este lote no tiene el desglose completo guardado, por eso no se puede separar la aduana del resto del costo.</p>
          {d.hayCompra && <p>Lo que sí tiene la compra: cruce {mxn(d.cruce || 0)}{d.aduanaPct > 0 ? `, aduana de ${d.aduanaPct}% (sobre producto + envío)` : ""}.</p>}
          <p>Costo del lote: <b className="text-white">{mxn(d.total)}</b>.</p>
          <a className="font-medium text-amber-300 underline" href={`/compras/nueva?lote=${x.id}`}>✎ Editar compra</a> y pon el precio original de cada producto, la aduana y el cruce para que aparezca aquí.
        </div>
      )}
    </div>
  );
}
