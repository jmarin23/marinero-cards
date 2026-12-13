"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { mxn, compacto } from "@/lib/format";
import { T } from "@/components/Resumen";

const Cifra = ({ l, v, color, sub }) => (
  <div className="rounded-md border border-white/10 px-3 py-2.5" style={{ background: "rgba(244,243,241,0.02)" }}>
    <div className="text-[0.6875rem] uppercase tracking-wide" style={{ color: T.apagado }}>{l}</div>
    <div className="mt-0.5 text-lg font-semibold tabular-nums" style={{ color: color || T.tinta }}>{v}</div>
    {sub && <div className="text-[0.6875rem]" style={{ color: T.apagado }}>{sub}</div>}
  </div>
);

export default function Reinversion({ r }) {
  const [futuras, setFuturas] = useState(r.futuras ? String(r.futuras) : "");
  const [msg, setMsg] = useState("");
  const F = Math.max(Number(futuras) || 0, 0);
  const disp = Math.max(r.disponible, 0);
  const aCompras = Math.min(F, disp);
  const libre = Math.max(disp - F, 0);
  const falta = Math.max(F - disp, 0);
  const total = Math.max(disp, F) || 1;
  const reinvertir = r.inv + F; // lo que ya está puesto en bodega + lo que vas a volver a meter
  const pctDe = (x) => Math.round((x / total) * 100);

  async function guardar() {
    setMsg("");
    const { error } = await supabaseBrowser().from("config").upsert({ clave: "compras_futuras", valor: F });
    setMsg(error ? error.message : "Guardado");
    if (!error) setTimeout(() => setMsg(""), 2000);
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Cifra l="Ganancia total" v={mxn(r.gan)} sub={`− socios ${compacto(r.socios)} − impuestos ${compacto(r.impuestos)}`} />
        <Cifra l="Mi ganancia neta" v={mxn(r.neta)} color={r.neta >= 0 ? T.bueno : T.rojo} />
        <Cifra l="Ya me pagué" v={mxn(r.mePague)} />
        <Cifra l="Ganancia disponible" v={mxn(r.disponible)} color={r.disponible >= 0 ? T.azul : T.rojo} sub="neta − lo que ya saqué" />
      </div>

      <div>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[0.8125rem] font-semibold" style={{ color: T.tinta }}>A dónde se va la ganancia disponible</div>
            <div className="text-[0.6875rem]" style={{ color: T.apagado }}>Escribe cuánto piensas comprar (compras futuras o stock que quieres reponer)</div>
          </div>
          <label className="flex items-center gap-2 text-sm" style={{ color: T.tinta2 }}>
            Compras futuras $
            <input className="input !w-32 !py-1.5 text-right" type="number" inputMode="decimal" step="any" value={futuras} placeholder="0"
              onChange={(e) => setFuturas(e.target.value)} onBlur={guardar} />
          </label>
        </div>
        {msg && <div className="mt-1 text-right text-[0.6875rem]" style={{ color: T.apagado }}>{msg}</div>}
        <div className="mt-2.5 flex h-3 overflow-hidden rounded-sm" style={{ background: T.base }}>
          <div style={{ width: `${pctDe(aCompras)}%`, background: T.naranja }} />
          <div style={{ width: `${pctDe(libre)}%`, background: T.aqua }} />
          {falta > 0 && <div style={{ width: `${pctDe(falta)}%`, background: T.rojo }} />}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs tabular-nums">
          <span style={{ color: T.naranja }}>Se va a compras {mxn(aCompras)}</span>
          <span style={{ color: T.aqua }}>Libre {mxn(libre)}</span>
          {falta > 0 && <span style={{ color: T.rojo }}>Faltan {mxn(falta)} (no alcanza con la ganancia)</span>}
        </div>
      </div>

      <div>
        <div className="text-[0.8125rem] font-semibold" style={{ color: T.tinta }}>Lo que ya está puesto en bodega</div>
        <div className="mt-2 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <Cifra l="Inventario a costo" v={mxn(r.inv)} />
          <Cifra l="Stock parado" v={mxn(r.parado)} color={r.parado > 0 ? T.rojo : T.tinta} sub="+30 días sin venderse" />
          <Cifra l="Stock sano" v={mxn(r.sano)} />
          <Cifra l="Bodega + compras futuras" v={mxn(reinvertir)} sub={r.neta > 0 ? `${Math.round((reinvertir / r.neta) * 100)}% de tu ganancia neta` : undefined} />
        </div>
      </div>
    </div>
  );
}
