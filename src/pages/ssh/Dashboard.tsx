import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase, mensajeError } from '../../lib/supabase';
import { desdeIso, fechaLarga, hoyIso, iso, sumarDias } from '../../lib/calendario';
import { diasEntre, fmt, type Datos, type Dia } from '../../lib/carga';
import { useDatos, Cargando } from './comun';
import { useAlertasRecientes } from './Alertas';
import { DISP, TextoRechequeo, vencido, PillEstado, PillPartido, dispDe, usePartes, vigentes, type Disp, type Parte } from './Fisio';
import Dialogo from '../../components/Dialogo';
import FichaJugador from './Ficha';

// Dashboard del Sports Science Hub: una sola vista que junta Wellness, Sesión, Semana y Jugador.
// · Se filtra por jugadores (casillas: todos, grupos o nombres) y todo se recalcula con esa selección.
// · Cada valor se compara con la media del propio jugador en los últimos N días (7 por defecto).
// · Escala del staff para todo el wellness: 5 = mejor.
// · Un dato que falta nunca cuenta como cero.

type Comp = 'sueno' | 'fatiga' | 'estres' | 'dolor';
const COMPONENTES: { k: Comp; nombre: string; escala: string }[] = [
  { k: 'sueno', nombre: 'Sueño', escala: '5 = durmió bien' },
  { k: 'fatiga', nombre: 'Fatiga', escala: '5 = fresco' },
  { k: 'estres', nombre: 'Estrés', escala: '5 = relajado' },
  { k: 'dolor', nombre: 'Dolor', escala: '5 = sin dolor' },
];
// lib/carga ya entrega todo el wellness con 5 = mejor
const bueno = (d: Dia, k: Comp | 'preparacion'): number | null => d[k];
const prom = (xs: (number | null | undefined)[]) => { const v = xs.filter((x): x is number => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const COLORES = ['#1D5BD8', '#E07A10', '#2A9D8F', '#9B3FB5', '#D23C77', '#8C5A2B', '#16307A', '#6E7F10', '#0C8DB0', '#3F444D'];
const ddmm = (f: string) => { const d = desdeIso(f); return `${d.getDate()}/${d.getMonth() + 1}`; };
const inicioTemporada = (hoy: string) => { const d = desdeIso(hoy); return `${d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1}-08-01`; };

// Diferencia contra su media → color de celda
function tono(dif: number | null): [string, string] {
  if (dif == null) return ['#FAFAF8', '#9A978F'];
  if (dif <= -1) return ['#F4C7CE', '#7A0E1F'];
  if (dif <= -0.5) return ['#FBE2C2', '#7A4100'];
  if (dif >= 0.5) return ['#D6E3FA', '#1D3F8F'];
  return ['#E2F2E7', '#1F5130'];
}
const difTexto = (h: number | null, m: number | null) => {
  if (h == null || m == null) return '';
  const d = h - m;
  return Math.abs(d) < 0.05 ? '= su media' : `${d < 0 ? '↓' : '↑'} ${fmt(Math.abs(d), 1)} vs su media`;
};

export default function PestanaDashboard({ edita }: { edita: boolean }) {
  const hoy = hoyIso();
  const [periodo, setPeriodo] = useState<'7' | '14' | '28' | 'temp' | 'fechas'>('14');
  const [rango, setRango] = useState({ desde: iso(sumarDias(desdeIso(hoy), -13)), hasta: hoy });
  const [ventana, setVentana] = useState<number>(7);
  const [otraVentana, setOtraVentana] = useState(false);
  // Día que se mira (como en «Día»): con las flechas se ve cómo estaba el dashboard otro día
  const [ancla, setAncla] = useState(hoy);
  const fin = ancla > hoy ? hoy : ancla;
  const desde = periodo === 'fechas' ? rango.desde : periodo === 'temp' ? inicioTemporada(fin) : iso(sumarDias(desdeIso(fin), -(Number(periodo) - 1)));
  const hasta = periodo === 'fechas' ? rango.hasta : fin;
  const mover = (n: number) => { const f = iso(sumarDias(desdeIso(fin), n)); setAncla(f > hoy ? hoy : f); };
  // Se cargan 90 días antes del período: alcanza para las medias, la carga de 7 semanas y el ACWR.
  const { datos, error } = useDatos(desde, hasta);
  const [sel, setSel] = useState<string[] | null>(null);   // null = todos
  const [resaltado, setResaltado] = useState<string | null>(null);
  const { lista: alertas } = useAlertasRecientes(120);
  const { lista: partes, cargar: cargarPartes } = usePartes(iso(sumarDias(desdeIso(hoy), -365)));
  const [lista, setLista] = useState<null | Disp>(null);

  const todos = datos?.jugadores ?? [];
  const elegidos = sel == null ? todos : todos.filter((j) => sel.includes(j.id));
  const idsElegidos = new Set(elegidos.map((j) => j.id));

  return (
    <div className="stack" style={{ gap: 16 }}>
      {periodo !== 'fechas' && (
        <div className="row" style={{ justifyContent: 'space-between', gap: 10 }}>
          <strong style={{ fontSize: 16 }}>{fin === hoy ? 'Hoy · ' : ''}{fechaLarga(fin)}</strong>
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="btn" style={{ width: 44, padding: 0 }} aria-label="Día anterior" onClick={() => mover(-1)}>‹</button>
            <label><span className="sr-only">Fecha</span><input id="dash-fecha" className="input" type="date" value={fin} max={hoy} onChange={(e) => e.target.value && setAncla(e.target.value)} style={{ width: 170 }} /></label>
            <button type="button" className="btn" style={{ width: 44, padding: 0 }} aria-label="Día siguiente" disabled={fin >= hoy} onClick={() => mover(1)}>›</button>
            <button type="button" className="btn" disabled={fin === hoy} onClick={() => setAncla(hoy)}>Hoy</button>
          </div>
        </div>
      )}
      <section className="card" aria-label="Filtros" style={{ padding: '12px 14px', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 14, position: 'relative', zIndex: 5 }}>
        <SelectorJugadores datos={datos} sel={sel} onCambio={(s) => { setSel(s); setResaltado(null); }} />
        <div className="field" style={{ gap: 4 }}>
          <span>Período</span>
          <div className="row" role="group" aria-label="Período" style={{ gap: 4 }}>
            {([['7', '7 días'], ['14', '14 días'], ['28', '28 días'], ['temp', 'Temporada'], ['fechas', 'Fechas…']] as const).map(([k, t]) => (
              <button key={k} type="button" className="chip" aria-pressed={periodo === k} onClick={() => setPeriodo(k)}>{t}</button>
            ))}
          </div>
        </div>
        {periodo === 'fechas' && (
          <div className="row" style={{ gap: 6 }}>
            <label className="field"><span>Desde</span><input className="input" type="date" value={rango.desde} max={rango.hasta} onChange={(e) => e.target.value && setRango({ ...rango, desde: e.target.value })} style={{ width: 160 }} /></label>
            <label className="field"><span>Hasta</span><input className="input" type="date" value={rango.hasta} min={rango.desde} max={hoy} onChange={(e) => e.target.value && setRango({ ...rango, hasta: e.target.value })} style={{ width: 160 }} /></label>
          </div>
        )}
        <label className="field"><span>Comparar con su media de</span>
          <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
            <select className="select" style={{ height: 40, width: 'auto' }} value={otraVentana ? 'otra' : String(ventana)}
              onChange={(e) => { if (e.target.value === 'otra') setOtraVentana(true); else { setOtraVentana(false); setVentana(Number(e.target.value)); } }}>
              <option value="7">7 días (por defecto)</option><option value="14">14 días</option><option value="28">28 días</option><option value="otra">Otra…</option>
            </select>
            {otraVentana && <><input className="input" aria-label="Cantidad de días" type="number" min={3} max={60} value={ventana} onChange={(e) => setVentana(Math.min(60, Math.max(3, Number(e.target.value) || 7)))} style={{ width: 72, height: 40 }} /><span className="small muted">días</span></>}
          </span>
        </label>
      </section>

      {!datos ? <Cargando error={error} /> : !todos.length ? <p className="muted">Todavía no hay jugadores.</p> : (
        <Contenido datos={datos} hoy={hoy} desde={desde} hasta={hasta} ventana={ventana} elegidos={elegidos} todos={todos}
          idsElegidos={idsElegidos} alertas={alertas} partes={partes ?? []} resaltado={resaltado} setResaltado={setResaltado}
          abrirLista={setLista} soloUno={(id) => setSel([id])} />
      )}

      {lista && datos && (
        <ListaDisponibilidad tipo={lista} hoy={hasta < hoy ? hasta : hoy} edita={edita} partes={partes ?? []} elegidos={elegidos} todosElegidos={sel == null}
          onCerrar={() => setLista(null)} onCambio={cargarPartes} />
      )}
    </div>
  );
}

// ---------- Filtro de jugadores con casillas ----------
function SelectorJugadores({ datos, sel, onCambio }: { datos: Datos | null; sel: string[] | null; onCambio: (s: string[] | null) => void }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    document.addEventListener('mousedown', fuera); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', esc); };
  }, [abierto]);
  const todos = datos?.jugadores ?? [];
  const ids = todos.map((j) => j.id);
  const actual = sel ?? ids;
  const fijar = (s: string[]) => onCambio(s.length === ids.length ? null : s);
  const resumen = !datos ? 'Cargando…' : actual.length === ids.length ? `Todos (${ids.length})` : actual.length === 0 ? 'Ninguno' : actual.length === 1 ? (todos.find((j) => j.id === actual[0])?.nombre ?? '1 jugador') : `${actual.length} jugadores`;
  return (
    <div ref={caja} className="field" style={{ gap: 4, position: 'relative' }}>
      <span>Jugadores</span>
      <button type="button" id="dash-jugadores" aria-expanded={abierto} disabled={!datos} onClick={() => setAbierto(!abierto)}
        className="select" style={{ height: 40, minWidth: 230, textAlign: 'left', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, cursor: 'pointer' }}>
        {resumen}<span aria-hidden="true">▾</span>
      </button>
      {abierto && datos && (
        <div role="dialog" aria-label="Elegir jugadores" style={{ position: 'absolute', top: '100%', left: 0, marginTop: 6, width: 330, maxHeight: 440, overflowY: 'auto', background: '#fff', border: '1px solid var(--line)', borderRadius: 14, boxShadow: '0 12px 32px rgba(22,24,29,.18)', padding: 10, display: 'flex', flexDirection: 'column', gap: 2, zIndex: 20 }}>
          <span className="xs muted" style={{ fontWeight: 700, padding: '4px 6px', letterSpacing: 0.5 }}>GRUPOS</span>
          <Casilla texto="Todos" extra={String(ids.length)} fuerte marcado={actual.length === ids.length} onCambio={() => fijar(actual.length === ids.length ? [] : ids)} />
          {datos.grupos.map((g) => {
            const miembros = todos.filter((j) => j.grupos.includes(g.id)).map((j) => j.id);
            if (!miembros.length) return null;
            const dentro = miembros.every((m) => actual.includes(m));
            return <Casilla key={g.id} texto={g.nombre} extra={String(miembros.length)} fuerte marcado={dentro} onSolo={() => { fijar(miembros); setAbierto(false); }}
              onCambio={() => fijar(dentro ? actual.filter((a) => !miembros.includes(a)) : [...actual, ...miembros.filter((m) => !actual.includes(m))])} />;
          })}
          <span className="xs muted" style={{ fontWeight: 700, padding: '8px 6px 4px', letterSpacing: 0.5, borderTop: '1px solid var(--line-soft)', marginTop: 4 }}>JUGADORES</span>
          {todos.map((j) => {
            const on = actual.includes(j.id);
            return <Casilla key={j.id} texto={j.nombre} marcado={on} onSolo={() => { fijar([j.id]); setAbierto(false); }} onCambio={() => fijar(on ? actual.filter((a) => a !== j.id) : [...actual, j.id])} />;
          })}
        </div>
      )}
    </div>
  );
}
// Casilla para ir sumando + botón «solo» para quedarse únicamente con ese jugador (o grupo)
function Casilla({ texto, extra, marcado, fuerte, onCambio, onSolo }: { texto: string; extra?: string; marcado: boolean; fuerte?: boolean; onCambio: () => void; onSolo?: () => void }) {
  return (
    <div className="casilla-fila" style={{ display: 'flex', alignItems: 'center', gap: 6, borderRadius: 8 }}>
      <label style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, minHeight: 36, padding: '0 6px', fontWeight: fuerte ? 600 : 400, cursor: 'pointer' }}>
        <input type="checkbox" checked={marcado} onChange={onCambio} style={{ width: 18, height: 18, flex: 'none' }} />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{texto}</span>
        {extra && <span className="xs muted" style={{ marginLeft: 'auto', fontWeight: 400 }}>{extra}</span>}
      </label>
      {onSolo && <button type="button" className="btn-solo" onClick={onSolo} aria-label={`Ver solo ${texto}`} title={`Ver solo ${texto}`}>solo</button>}
    </div>
  );
}

// ---------- Contenido ----------
function Contenido({ datos, hoy, desde, hasta, ventana, elegidos, todos, idsElegidos, alertas, partes, resaltado, setResaltado, abrirLista, soloUno }: {
  datos: Datos; hoy: string; desde: string; hasta: string; ventana: number; elegidos: Datos['jugadores']; todos: Datos['jugadores'];
  idsElegidos: Set<string>; alertas: { perfil_id: string; fecha: string; detalle: string }[]; partes: Parte[];
  resaltado: string | null; setResaltado: (s: string | null) => void; abrirLista: (t: Disp) => void; soloUno: (id: string) => void;
}) {
  // El «hoy» del dashboard es el último día del período
  const dia = hasta < hoy ? hasta : hoy;
  const antes = (n: number, f = dia) => Array.from({ length: n }, (_, i) => iso(sumarDias(desdeIso(f), -(i + 1))));
  const media = (p: string, k: Comp | 'preparacion') => { const xs = antes(ventana).map((f) => bueno(datos.dia(p, f), k)).filter((x): x is number => x != null); return xs.length >= 3 ? xs.reduce((a, b) => a + b, 0) / xs.length : null; };
  const suma = (p: string, fechas: string[]) => { const xs = fechas.map((f) => datos.dia(p, f).esfuerzo).filter((x): x is number => x != null); return xs.length ? xs.reduce((a, b) => a + b, 0) : null; };

  const uno = elegidos.length === 1 ? elegidos[0] : null;   // un solo jugador: el dashboard es su ficha
  const fila = useMemo(() => elegidos.map((j) => {
    const d = datos.dia(j.id, dia);
    const comps = COMPONENTES.map((c) => ({ hoy: bueno(d, c.k), media: media(j.id, c.k) }));
    const carga7 = suma(j.id, [dia, ...antes(6)]);
    const carga28 = suma(j.id, [dia, ...antes(27)]);
    const acwr = carga7 != null && carga28 ? carga7 / (carga28 / 4) : null;
    return { j, prep: { hoy: bueno(d, 'preparacion'), media: media(j.id, 'preparacion') }, comps, rpeHoy: d.rpe, esfuerzoHoy: d.esfuerzo, carga7, carga28, acwr, aplica: d.wAplica };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [datos, elegidos, dia, ventana]);

  const conDato = fila.filter((f) => f.prep.hoy != null);
  const aplica = fila.filter((f) => f.aplica).length;
  const prepHoy = prom(conDato.map((f) => f.prep.hoy));
  const prepMedia = prom(conDato.map((f) => f.prep.media));
  // Cómo está el grupo hoy (preparación contra la media de cada uno)
  const reparto = [
    { k: 'muy', nombre: 'Muy por debajo de su media', color: '#F2546E', js: [] as string[] },
    { k: 'algo', nombre: 'Algo por debajo', color: '#F5A65B', js: [] as string[] },
    { k: 'media', nombre: 'En su media', color: '#7BC99A', js: [] as string[] },
    { k: 'mejor', nombre: 'Mejor que su media', color: '#7FA8FF', js: [] as string[] },
    { k: 'sin', nombre: 'No contestó', color: '#4A4E57', js: [] as string[] },
  ];
  fila.forEach((f) => {
    const h = f.prep.hoy, m = f.prep.media;
    const g = h == null ? (f.aplica ? 'sin' : null) : m == null ? 'media' : h - m <= -1 ? 'muy' : h - m <= -0.5 ? 'algo' : h - m >= 0.5 ? 'mejor' : 'media';
    if (g) reparto.find((r) => r.k === g)!.js.push(f.j.nombre);
  });
  // Preparación media del grupo en los últimos 14 días, con cuántos contestaron cada día
  const ultimos14 = [...antes(13).reverse(), dia].map((f) => {
    const vs = elegidos.map((j) => bueno(datos.dia(j.id, f), 'preparacion')).filter((x): x is number => x != null);
    return { f, v: vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null, n: vs.length };
  });
  const cargaMedia = prom(fila.map((f) => f.carga7));
  // ACWR del grupo: carga de los últimos 7 días contra el promedio semanal de las últimas 4 semanas (medias por jugador)
  const cronicaMedia = prom(fila.map((f) => (f.carga28 == null ? null : f.carga28 / 4)));
  const acwrGrupo = cargaMedia != null && cronicaMedia ? cargaMedia / cronicaMedia : null;
  const zona = acwrGrupo == null ? null : ZONAS.find((z) => acwrGrupo < z.hasta) ?? ZONAS[ZONAS.length - 1];
  const miles = (n: number | null) => (n == null ? '—' : Math.round(n).toLocaleString('es-ES'));
  const semanas = Array.from({ length: 7 }, (_, s) => prom(elegidos.map((j) => suma(j.id, Array.from({ length: 7 }, (_, i) => iso(sumarDias(desdeIso(dia), -(s * 7 + i)))))))).reverse();

  // Disponibilidad del día
  const vig = vigentes(partes, dia);
  const estadoDe = (id: string) => { const p = vig.find((x) => x.perfil_id === id); return p ? dispDe(p) : 'disponible'; };
  const cuantos = (t: Disp) => vig.filter((p) => dispDe(p) === t && (p.perfil_id ? idsElegidos.has(p.perfil_id) : elegidos.length === todos.length)).length;
  const disponibles = elegidos.filter((j) => estadoDe(j.id) === 'disponible');
  const cajas: [Disp, number][] = [['disponible', disponibles.length], ['adaptado_partido', cuantos('adaptado_partido')], ['adaptado_sin', cuantos('adaptado_sin')], ['fuera', cuantos('fuera')]];

  // A quién mirar hoy: solo lo de este día. Arriba, todas las alertas de tus reglas; abajo, los que se alejan de su propia media.
  const alertasHoy = alertas.filter((a) => a.fecha === dia && idsElegidos.has(a.perfil_id));
  const conAlerta = elegidos.map((j) => ({ j, als: alertasHoy.filter((a) => a.perfil_id === j.id).map((a) => a.detalle.split(': ').slice(1).join(': ') || a.detalle) }))
    .filter((x) => x.als.length);
  type Chip = { texto: string; muy: boolean };
  const desvios = fila.map((f) => {
    const chips: Chip[] = []; let peor = 0;
    f.comps.forEach((c, i) => { if (c.hoy != null && c.media != null && c.hoy - c.media <= -0.5) { chips.push({ texto: `${COMPONENTES[i].nombre} ${fmt(c.hoy, 0)} (media ${fmt(c.media, 1)})`, muy: c.hoy - c.media <= -1 }); peor = Math.min(peor, c.hoy - c.media); } });
    if (f.rpeHoy != null && f.rpeHoy >= 9) { chips.push({ texto: `RPE ${f.rpeHoy}`, muy: true }); peor = Math.min(peor, -1); }
    return { j: f.j, chips, peor };
  }).filter((m) => m.chips.length).sort((a, b) => a.peor - b.peor);
  const [todosDesvios, setTodosDesvios] = useState(false);
  const desviosVisibles = todosDesvios ? desvios : desvios.slice(0, 8);
  const vencidos = vig.filter((p) => vencido(p, dia) && (p.perfil_id ? idsElegidos.has(p.perfil_id) : elegidos.length === todos.length)).length;

  // Rombo: equipo entero de fondo; de 1 a 10 elegidos, una línea cada uno; más, un rombo con su promedio
  const equipo = COMPONENTES.map((c) => prom(todos.map((j) => bueno(datos.dia(j.id, dia), c.k))));
  const elegidosConDato = fila.filter((f) => f.comps.some((c) => c.hoy != null));
  const series = elegidosConDato.length <= 10
    ? elegidosConDato.map((f, i) => ({ id: f.j.id, nombre: f.j.nombre, color: COLORES[i], vals: f.comps.map((c) => c.hoy) }))
    : [{ id: 'prom', nombre: `Promedio de tu selección (${elegidosConDato.length})`, color: '#B3122E', vals: COMPONENTES.map((_, i) => prom(elegidosConDato.map((f) => f.comps[i].hoy))) }];

  // Carga del período
  const diasP = diasEntre(desde, dia);
  const barras = diasP.map((f) => ({ f, v: prom(elegidos.map((j) => datos.dia(j.id, f).esfuerzo)), partido: datos.partidos.includes(f) }));
  const maxB = Math.max(1, ...barras.map((b) => b.v ?? 0));

  const Tarjeta = ({ c, i }: { c: typeof COMPONENTES[number]; i: number }) => {
    const h = prom(conDato.map((f) => f.comps[i].hoy)), m = prom(conDato.map((f) => f.comps[i].media));
    const malo = h != null && m != null && h - m <= -0.05;
    return (
      <div style={{ background: '#2A2D33', borderRadius: 12, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 6, fontSize: 13, fontWeight: 600, color: '#E4E5E8' }}>{c.nombre}<span style={{ fontWeight: 400, fontSize: 11, color: '#9DA1A8' }}>{c.escala}</span></span>
        <span style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}><span className="display" style={{ fontSize: 28, color: '#fff' }}>{fmt(h, 1)}</span><span style={{ fontSize: 12.5, fontWeight: 600, color: malo ? '#FF8A9B' : '#9DC0FF' }}>{difTexto(h, m)}</span></span>
      </div>
    );
  };

  return (
    <>
      {dia !== hoy && <p className="small muted" style={{ margin: 0 }}>Mostrando el estado del {ddmm(dia)} (último día del período elegido).</p>}
      <div className="row" style={{ gap: 12, alignItems: 'stretch' }}>
        <section aria-label="Preparación" style={{ flex: '999 1 560px', minWidth: 0, background: '#16181D', color: '#fff', borderRadius: 18, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: 1, color: '#F2546E' }}>PREPARACIÓN</span>
              <span style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
                <span className="display" style={{ fontSize: 60, lineHeight: 1 }}>{fmt(prepHoy, 1)}</span><span style={{ color: '#C9CBD0' }}>/ 5</span>
                <span style={{ fontSize: 13, fontWeight: 600, color: prepHoy != null && prepMedia != null && prepHoy - prepMedia <= -0.05 ? '#FF8A9B' : '#9DC0FF' }}>{difTexto(prepHoy, prepMedia)}</span>
              </span>
              <span style={{ fontSize: 12, color: '#C9CBD0' }}>{conDato.length} de {aplica || elegidos.length} respondieron · promedio de sueño, fatiga, estrés y dolor</span>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
            {COMPONENTES.map((c, i) => <Tarjeta key={c.k} c={c} i={i} />)}
          </div>
          <div className="prep-abajo" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 18, alignItems: 'stretch', marginTop: 4, paddingTop: 12, borderTop: '1px solid #2E3138' }}>
            <Reparto grupos={reparto} titulo={uno ? `CÓMO ESTÁ ${uno.nombre.toUpperCase()} ${dia === hoy ? 'HOY' : ddmm(dia)}` : `CÓMO ESTÁ EL GRUPO ${dia === hoy ? 'HOY' : ddmm(dia)}`} />
            <Tendencia14 dias={ultimos14} hoyLabel={dia === hoy ? 'hoy' : ddmm(dia)} />
          </div>
        </section>
        <section aria-label="Carga semana" style={{ flex: '1 1 260px', minWidth: 0, background: '#B3122E', color: '#fff', borderRadius: 18, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: 1, color: '#FFD9DF' }}>CARGA SEMANA</span>
          <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}><span className="display" style={{ fontSize: 60, lineHeight: 1 }}>{miles(cargaMedia)}</span><span style={{ fontSize: 13, color: '#FFD9DF' }}>RPE × min</span></span>
          <span style={{ fontSize: 13, color: '#FFE7EA' }}>Media por jugador, últimos 7 días</span>
          <BarrasSemanas vals={semanas} fin={dia} />
          <div style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid rgba(255,255,255,.28)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <span style={{ fontSize: 13 }}>ACWR <strong style={{ fontSize: 18 }}>{fmt(acwrGrupo, 2)}</strong></span>
              {zona && <span className="pill acwr-zona" style={{ background: zona.color, color: zona.texto, fontSize: 12, fontWeight: 700 }}>{zona.nombre}</span>}
            </span>
            <BarraZonas valor={acwrGrupo} />
            <span style={{ fontSize: 12.5, color: '#FFE7EA' }}>
              Esta semana <strong style={{ color: '#fff' }}>{miles(cargaMedia)}</strong> vs promedio de 4 semanas <strong style={{ color: '#fff' }}>{miles(cronicaMedia)}</strong>
              {cargaMedia != null && cronicaMedia ? <strong style={{ color: '#fff' }}> ({cargaMedia >= cronicaMedia ? '+' : '−'}{Math.round(Math.abs(cargaMedia / cronicaMedia - 1) * 100)} %)</strong> : null}
            </span>
            <span style={{ fontSize: 11, color: '#FFD9DF' }}>Cortes de referencia 0,8 · 1,3 · 1,5: son orientativos. Los días sin entrenar cuentan como cero.</span>
          </div>
        </section>
      </div>

      <div className="row" style={{ gap: 12, alignItems: 'stretch' }}>
        <section className="card" aria-label="Perfil de wellness" style={{ flex: '1 1 500px', minWidth: 0, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}><strong style={{ fontSize: 17 }}>Perfil de wellness · {dia === hoy ? 'hoy' : ddmm(dia)}</strong><span className="xs muted">1 a 5 · más afuera = mejor</span></div>
          <div className="row" style={{ gap: 14, alignItems: 'center' }}>
            <Rombo equipo={equipo} series={series} resaltado={resaltado} />
            <div style={{ flex: '1 1 180px', display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span className="row small" style={{ gap: 8, minHeight: 30, flexWrap: 'nowrap' }}><span style={{ width: 18, height: 12, borderRadius: 3, background: 'rgba(95,99,107,.25)', border: '2px solid #9A9DA4', flex: 'none' }} />Promedio del equipo</span>
              {series.map((s) => (
                <button key={s.id} type="button" className="rombo-leyenda" aria-pressed={resaltado === s.id} onClick={() => setResaltado(resaltado === s.id ? null : s.id)}
                  style={{ minHeight: 30, display: 'flex', alignItems: 'center', gap: 8, border: 0, borderRadius: 8, padding: '0 6px', textAlign: 'left', cursor: 'pointer', fontSize: 13,
                    background: resaltado === s.id ? '#F1EFEA' : 'transparent', color: resaltado == null || resaltado === s.id ? 'var(--ink)' : '#9A9DA4', fontWeight: resaltado === s.id ? 700 : 500 }}>
                  <span style={{ width: 18, height: 3, borderRadius: 2, background: s.color, flex: 'none' }} />{s.nombre}
                </button>
              ))}
              <span className="xs muted" style={{ paddingTop: 4 }}>
                {!elegidosConDato.length ? 'Nadie de tu selección contestó el wellness este día.' : series.length === 1 && series[0].id === 'prom' ? 'Con más de 10 jugadores se dibuja un solo rombo con su promedio. Elegí hasta 10 para ver una línea por jugador.' : 'Tocá un nombre para resaltarlo.'}
              </span>
            </div>
          </div>
        </section>

        <div style={{ flex: '1 1 380px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <section className="card" aria-label="A quién mirar hoy" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 17 }}>A quién mirar {dia === hoy ? 'hoy' : `el ${ddmm(dia)}`}</strong>
            <span className="xs muted" style={{ fontWeight: 700, letterSpacing: 0.5 }}>⚠ ALERTAS DE {dia === hoy ? 'HOY' : ddmm(dia)}</span>
            {!conAlerta.length && <span className="small muted">No saltó ninguna de tus alertas.</span>}
            {conAlerta.map((m) => (
              <div key={m.j.id} className="row mirar-alerta" style={{ gap: 6, padding: '8px 10px', borderRadius: 10, background: '#16181D', color: '#fff' }}>
                <button type="button" onClick={() => soloUno(m.j.id)} title="Ver solo a este jugador" style={{ border: 0, background: 'none', color: '#fff', padding: 0, font: 'inherit', fontWeight: 700, cursor: 'pointer', minWidth: 110, textAlign: 'left' }}>{m.j.nombre}</button>
                {m.als.map((a, i) => <span key={i} className="pill" style={{ background: '#B3122E', color: '#fff', fontSize: 12 }}>⚠ {a}</span>)}
              </div>
            ))}
            <span className="xs muted" style={{ fontWeight: 700, letterSpacing: 0.5, paddingTop: 6, borderTop: '1px solid var(--line-soft)' }}>LEJOS DE SU MEDIA ({ventana} DÍAS)</span>
            {!desvios.length && <span className="small muted">Nadie de tu selección se aleja de su media.</span>}
            {desviosVisibles.map((m) => (
              <div key={m.j.id} className="row mirar" style={{ gap: 6, padding: '8px 10px', borderRadius: 10, background: 'var(--bg)' }}>
                <button type="button" onClick={() => soloUno(m.j.id)} title="Ver solo a este jugador" style={{ border: 0, background: 'none', padding: 0, font: 'inherit', fontWeight: 600, cursor: 'pointer', minWidth: 110, textAlign: 'left' }}>{m.j.nombre}</button>
                {m.chips.map((c, i) => <span key={i} className="pill" style={{ background: c.muy ? '#F4C7CE' : '#FBE2C2', color: c.muy ? '#7A0E1F' : '#7A4100', fontSize: 12 }}>{c.texto}</span>)}
              </div>
            ))}
            {desvios.length > 8 && <button type="button" className="btn btn-sm btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setTodosDesvios(!todosDesvios)}>{todosDesvios ? 'Ver menos' : `Ver todos (${desvios.length})`}</button>}
            <span className="xs muted">Las alertas de otros días quedan en ⚙ Alertas.</span>
          </section>
          <section className="card" aria-label="Disponibilidad" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}><strong style={{ fontSize: 17 }}>Disponibilidad</strong>
              {vencidos > 0 && <span className="xs" style={{ color: '#8E1022', fontWeight: 700 }}>⚠ {vencidos} con el rechequeo vencido</span>}</div>
            <div className="disp-cajas" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
              {cajas.map(([k, n]) => (
                <button key={k} type="button" className={`disp-${k}`} onClick={() => abrirLista(k)} style={{ border: 0, borderRadius: 12, padding: '10px 4px', background: DISP[k].bg, color: DISP[k].fg, cursor: 'pointer', textAlign: 'center' }}>
                  <span className="display" style={{ display: 'block', fontSize: 30 }}>{n}</span>
                  <span style={{ fontSize: 12, fontWeight: 600, textDecoration: 'underline', lineHeight: 1.2, display: 'block' }}>{DISP[k].nombre}</span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>

      <section className="card" aria-label="Carga del período" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}><strong style={{ fontSize: 17 }}>Carga del período</strong><span className="xs muted">Esfuerzo medio por jugador de tu selección (RPE × minutos)</span></div>
        <div style={{ overflowX: 'auto' }}>
          <div role="img" aria-label="Barras de esfuerzo medio por día; los partidos en rojo" style={{ display: 'flex', alignItems: 'flex-end', gap: barras.length > 40 ? 2 : 5, height: 180, minWidth: barras.length * (barras.length > 40 ? 10 : 26), paddingTop: 10, borderBottom: '1px solid var(--line)' }}>
            {barras.map((b) => (
              <div key={b.f} title={`${ddmm(b.f)}${b.partido ? ' · partido' : ''}: ${b.v == null ? 'sin datos' : fmt(b.v, 0)}`} style={{ flex: '1 1 0', minWidth: barras.length > 40 ? 6 : 18, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 3 }}>
                {barras.length <= 31 && <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>{b.v == null ? '—' : fmt(b.v, 0)}</span>}
                <div style={{ width: '100%', maxWidth: 36, borderRadius: '5px 5px 0 0', height: b.v ? Math.max(3, Math.round(b.v / maxB * 140)) : 2, background: b.v ? (b.partido ? 'var(--accent)' : '#16181D') : '#D9D6CF' }} />
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: barras.length > 40 ? 2 : 5, minWidth: barras.length * (barras.length > 40 ? 10 : 26), paddingTop: 5 }}>
            {barras.map((b, i) => <span key={b.f} style={{ flex: '1 1 0', minWidth: barras.length > 40 ? 6 : 18, textAlign: 'center', fontSize: 10.5, color: '#3F444D' }}>{barras.length <= 31 || i % 7 === 0 ? ddmm(b.f) : ''}</span>)}
          </div>
        </div>
        <div className="row xs muted" style={{ gap: 14 }}><span className="row" style={{ gap: 5 }}><span style={{ width: 11, height: 11, borderRadius: 3, background: '#16181D' }} />Entrenamiento</span><span className="row" style={{ gap: 5 }}><span style={{ width: 11, height: 11, borderRadius: 3, background: 'var(--accent)' }} />Partido</span></div>
      </section>

      {uno ? <FichaUno datos={datos} j={uno} desde={desde} dia={dia} hoy={hoy} /> : (
      <section className="card" aria-label="Jugadores" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <strong style={{ fontSize: 17 }}>Jugadores de tu selección · {dia === hoy ? 'hoy' : ddmm(dia)}</strong>
          <span className="row xs" style={{ gap: 10, color: '#3F444D' }}>
            {([['#F4C7CE', 'Muy por debajo de su media'], ['#FBE2C2', 'Algo por debajo'], ['#E2F2E7', 'En su media'], ['#D6E3FA', 'Mejor que su media']] as const).map(([c, t]) => <span key={t} className="row" style={{ gap: 5 }}><span style={{ width: 13, height: 13, borderRadius: 4, background: c }} />{t}</span>)}
          </span>
        </div>
        <div className="table-wrap">
          <table className="tbl dash-tabla" style={{ minWidth: 820, borderCollapse: 'separate', borderSpacing: '0 4px' }}>
            <thead><tr>
              <th>Jugador</th><th style={{ textAlign: 'center', color: 'var(--ink)' }}>Preparación</th>
              {COMPONENTES.map((c) => <th key={c.k} style={{ textAlign: 'center' }}>{c.nombre}</th>)}
              <th style={{ textAlign: 'center' }} title="RPE × minutos del día; se llena a medida que cargan el RPE">Esfuerzo</th><th style={{ textAlign: 'center', color: 'var(--ink)' }}>Carga 7 días</th><th style={{ textAlign: 'center' }}>Estado</th>
            </tr></thead>
            <tbody>
              {fila.map((f) => {
                const e = estadoDe(f.j.id);
                const celda = (texto: string, t: [string, string], fuerte = false) => <td style={{ textAlign: 'center', fontVariantNumeric: 'tabular-nums', fontWeight: fuerte ? 800 : 600, background: t[0], color: t[1], borderRadius: 8 }}>{texto}</td>;
                const cargaAlta = f.carga7 != null && f.carga28 ? f.carga7 > 1.3 * (f.carga28 / 4) : false;
                return (
                  <tr key={f.j.id}>
                    <th scope="row" style={{ whiteSpace: 'nowrap' }}><button type="button" onClick={() => soloUno(f.j.id)} title="Ver solo a este jugador" style={{ border: 0, background: 'none', padding: 0, font: 'inherit', fontWeight: 600, cursor: 'pointer' }}>{f.j.nombre}</button></th>
                    {celda(fmt(f.prep.hoy, 1), tono(f.prep.hoy != null && f.prep.media != null ? f.prep.hoy - f.prep.media : f.prep.hoy == null ? null : 0), true)}
                    {f.comps.map((c, i) => <td key={i} style={{ textAlign: 'center', fontWeight: 600, background: tono(c.hoy != null && c.media != null ? c.hoy - c.media : c.hoy == null ? null : 0)[0], color: tono(c.hoy != null && c.media != null ? c.hoy - c.media : c.hoy == null ? null : 0)[1], borderRadius: 8 }}>{fmt(c.hoy, 0)}</td>)}
                    {celda(fmt(f.esfuerzoHoy, 0), tono(f.esfuerzoHoy == null ? null : f.rpeHoy != null && f.rpeHoy >= 9 ? -1 : 0))}
                    {celda(fmt(f.carga7, 0), tono(f.carga7 == null ? null : cargaAlta ? -0.6 : 0), true)}
                    <td style={{ textAlign: 'center' }}><span className="pill" style={{ fontSize: 12, whiteSpace: 'nowrap', background: DISP[e].bg, color: DISP[e].fg }}>{DISP[e].corto}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <span className="xs muted">«—» = no contestó: no cuenta como cero. Esfuerzo = RPE × minutos del día, se va llenando a medida que cargan el RPE (en rojo si el RPE es 9 o más). Todas las escalas de wellness van de 1 a 5 con 5 = mejor. La carga de 7 días se marca cuando supera en 30 % su promedio semanal de las últimas 4 semanas. Tocá un nombre para ver solo a ese jugador.</span>
      </section>
      )}
    </>
  );
}

// ---------- Un solo jugador: su evolución en el período + ficha ----------
function FichaUno({ datos, j, desde, dia, hoy }: { datos: Datos; j: Datos['jugadores'][number]; desde: string; dia: string; hoy: string }) {
  const fechas = diasEntre(desde, dia);
  const serie = (k: Comp | 'preparacion') => fechas.map((f) => ({ f, v: bueno(datos.dia(j.id, f), k) }));
  const graficos: { k: Comp | 'preparacion'; nombre: string; escala: string }[] = [{ k: 'preparacion', nombre: 'Preparación', escala: 'promedio de las cuatro' }, ...COMPONENTES];
  return (
    <>
      <section className="card" aria-label={`Evolución de ${j.nombre}`} style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
          <strong style={{ fontSize: 17 }}>Evolución de {j.nombre}</strong>
          <span className="xs muted">Del {ddmm(desde)} al {dia === hoy ? 'hoy' : ddmm(dia)} · 1 a 5, 5 = mejor</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 12 }}>
          {graficos.map((g) => <MiniSerie key={g.k} titulo={g.nombre} escala={g.escala} datos={serie(g.k)} fuerte={g.k === 'preparacion'} />)}
        </div>
        <span className="xs muted">La línea punteada es su media en el período. Los puntos rojos, los días por debajo de esa media. «—» = no contestó (no cuenta como cero).</span>
      </section>
      <FichaJugador perfil={j.id} desde={desde} hasta={dia} />
    </>
  );
}
function MiniSerie({ titulo, escala, datos, fuerte }: { titulo: string; escala: string; datos: { f: string; v: number | null }[]; fuerte?: boolean }) {
  const W = 300, H = 120, izq = 22, der = 8, arr = 16, abj = 18;
  const vals = datos.map((d) => d.v).filter((v): v is number => v != null);
  const media = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  const ult = [...datos].reverse().find((d) => d.v != null);
  const x = (i: number) => izq + (datos.length === 1 ? (W - izq - der) / 2 : i * (W - izq - der) / (datos.length - 1));
  const y = (v: number) => arr + (5 - v) / 4 * (H - arr - abj);
  const tramos: string[] = []; let act: string[] = [];
  datos.forEach((d, i) => { if (d.v != null) act.push(`${x(i).toFixed(1)},${y(d.v).toFixed(1)}`); else if (act.length) { tramos.push(act.join(' ')); act = []; } });
  if (act.length) tramos.push(act.join(' '));
  const color = fuerte ? '#B3122E' : '#16181D';
  return (
    <div style={{ border: '1px solid var(--line-soft)', borderRadius: 12, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 2, background: fuerte ? '#FFF7F8' : '#fff' }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
        <strong style={{ fontSize: 14 }}>{titulo}</strong>
        <span className="xs muted">{escala}</span>
      </div>
      <div className="row" style={{ gap: 10, alignItems: 'baseline' }}>
        <span className="display" style={{ fontSize: 26, color }}>{ult ? fmt(ult.v, 1) : '—'}</span>
        <span className="xs muted">{ult ? `último dato (${ddmm(ult.f)})` : 'sin respuestas'}{media != null ? ` · media ${fmt(media, 1)}` : ''}</span>
      </div>
      <svg role="img" aria-label={`${titulo}: ${datos.map((d) => `${ddmm(d.f)} ${d.v == null ? 'sin dato' : fmt(d.v, 1)}`).join(', ')}`} viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block' }}>
        {[1, 2, 3, 4, 5].map((v) => <g key={v}><line x1={izq} x2={W - der} y1={y(v)} y2={y(v)} stroke="#EEECE7" /><text x={izq - 6} y={y(v) + 3.5} textAnchor="end" fontSize={10} fill="#9A978F">{v}</text></g>)}
        {media != null && <line x1={izq} x2={W - der} y1={y(media)} y2={y(media)} stroke="#9A978F" strokeDasharray="4 4" />}
        {tramos.map((t, i) => <polyline key={i} points={t} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />)}
        {datos.map((d, i) => d.v != null && (
          <circle key={d.f} cx={x(i)} cy={y(d.v)} r={datos.length > 40 ? 2 : 3.2} fill={media != null && d.v - media <= -0.5 ? '#D23C4E' : color}>
            <title>{`${ddmm(d.f)}: ${fmt(d.v, 1)}`}</title>
          </circle>
        ))}
        <text x={izq} y={H - 3} fontSize={10} fill="#9A978F">{datos.length ? ddmm(datos[0].f) : ''}</text>
        <text x={W - der} y={H - 3} fontSize={10} fill="#9A978F" textAnchor="end">{datos.length ? ddmm(datos[datos.length - 1].f) : ''}</text>
      </svg>
    </div>
  );
}

// ---------- Preparación: reparto del grupo y últimos 14 días ----------
function Reparto({ grupos, titulo }: { grupos: { k: string; nombre: string; color: string; js: string[] }[]; titulo: string }) {
  const total = grupos.reduce((a, g) => a + g.js.length, 0);
  const max = Math.max(1, ...grupos.map((g) => g.js.length));
  return (
    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.8, color: '#C9CBD0' }}>{titulo}</span>
      <div role="img" aria-label={grupos.map((g) => `${g.nombre}: ${g.js.length}`).join(', ')} style={{ display: 'flex', height: 18, borderRadius: 9, overflow: 'hidden', background: '#2A2D33' }}>
        {total > 0 && grupos.filter((g) => g.js.length).map((g) => <span key={g.k} title={`${g.nombre}: ${g.js.join(', ')}`} style={{ width: `${g.js.length / total * 100}%`, background: g.color }} />)}
      </div>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-around', gap: 6 }}>
        {grupos.map((g) => (
          <div key={g.k} title={g.js.join(', ')} style={{ display: 'grid', gridTemplateColumns: '12px minmax(120px, 1.3fr) 1fr 28px', alignItems: 'center', gap: 10, fontSize: 13.5, color: g.js.length ? '#E4E5E8' : '#7D818A' }}>
            <span style={{ width: 12, height: 12, borderRadius: 3, background: g.color }} />
            <span>{g.nombre}</span>
            <span style={{ height: 8, borderRadius: 4, background: '#2A2D33', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${g.js.length / max * 100}%`, background: g.color }} /></span>
            <strong style={{ textAlign: 'right', fontSize: 16, fontVariantNumeric: 'tabular-nums', color: g.js.length ? '#fff' : '#7D818A' }}>{g.js.length}</strong>
          </div>
        ))}
      </div>
      <span style={{ fontSize: 11, color: '#9DA1A8' }}>Cada jugador comparado con su propia media. Pasá el dedo o el mouse por una fila para ver los nombres.</span>
    </div>
  );
}

// Carga media por jugador de las últimas 7 semanas, en barras con su valor (la última es esta semana)
function BarrasSemanas({ vals, fin }: { vals: (number | null)[]; fin: string }) {
  const max = Math.max(1, ...vals.map((v) => v ?? 0));
  const etiqueta = (i: number) => (i === vals.length - 1 ? 'Esta' : ddmm(iso(sumarDias(desdeIso(fin), -(vals.length - 1 - i) * 7 - 6))));
  return (
    <div style={{ flex: '1 1 auto', minHeight: 120, display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
      <span style={{ fontSize: 11.5, color: '#FFD9DF' }}>Últimas 7 semanas</span>
      <div role="img" aria-label={`Carga media de las últimas 7 semanas: ${vals.map((v) => (v == null ? 'sin datos' : Math.round(v))).join(', ')}`} style={{ flex: 1, display: 'flex', alignItems: 'flex-end', gap: 6, minHeight: 80 }}>
        {vals.map((v, i) => (
          <div key={i} style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', gap: 3 }}>
            <span style={{ fontSize: 10.5, fontWeight: i === vals.length - 1 ? 700 : 500, color: '#fff', whiteSpace: 'nowrap' }}>{v == null ? '—' : v >= 1000 ? `${fmt(v / 1000, 1)}k` : Math.round(v)}</span>
            <div style={{ width: '100%', maxWidth: 30, borderRadius: '4px 4px 0 0', height: v ? `${Math.max(4, v / max * 100)}%` : 2, background: i === vals.length - 1 ? '#FFFFFF' : 'rgba(255,255,255,.45)' }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        {vals.map((_, i) => <span key={i} style={{ flex: 1, textAlign: 'center', fontSize: 10, color: i === vals.length - 1 ? '#fff' : '#FFD9DF', fontWeight: i === vals.length - 1 ? 700 : 400 }}>{etiqueta(i)}</span>)}
      </div>
    </div>
  );
}
function Tendencia14({ dias, hoyLabel }: { dias: { f: string; v: number | null; n: number }[]; hoyLabel: string }) {
  const W = 400, H = 190, izq = 30, der = 12, arr = 22, abj = 30;
  const vals = dias.map((d) => d.v).filter((v): v is number => v != null);
  // Escala con zoom alrededor de los datos (de a medio punto) para que se vean las subidas y bajadas
  const lo = vals.length ? Math.max(1, Math.floor((Math.min(...vals) - 0.3) * 2) / 2) : 1;
  const hi = vals.length ? Math.min(5, Math.ceil((Math.max(...vals) + 0.3) * 2) / 2) : 5;
  const marcas: number[] = []; for (let v = lo; v <= hi + 1e-9; v += 0.5) marcas.push(Math.round(v * 2) / 2);
  const x = (i: number) => izq + i * (W - izq - der) / (dias.length - 1);
  const y = (v: number) => arr + (hi - v) / (hi - lo || 1) * (H - arr - abj);
  const media = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  const pts = dias.map((d, i) => (d.v == null ? null : [x(i), y(d.v)] as const));
  // La línea se corta en los días sin respuestas: un día sin datos no es un cero
  const tramos: string[] = []; let actual: string[] = [];
  pts.forEach((p) => { if (p) actual.push(`${p[0].toFixed(1)},${p[1].toFixed(1)}`); else if (actual.length) { tramos.push(actual.join(' ')); actual = []; } });
  if (actual.length) tramos.push(actual.join(' '));
  return (
    <div style={{ flex: '2 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0.8, color: '#C9CBD0' }}>ÚLTIMOS 14 DÍAS · PREPARACIÓN MEDIA DEL GRUPO</span>
      <svg role="img" aria-label={`Preparación media de los últimos 14 días${media != null ? `; media ${fmt(media, 1)}` : ''}`} viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', maxWidth: 460 }}>
        {marcas.map((v) => (
          <g key={v}><line x1={izq} x2={W - der} y1={y(v)} y2={y(v)} stroke="#2E3138" /><text x={izq - 6} y={y(v) + 4} textAnchor="end" fontSize={12} fill="#7D818A">{fmt(v, 1)}</text></g>
        ))}
        {media != null && <line x1={izq} x2={W - der} y1={y(media)} y2={y(media)} stroke="#9DA1A8" strokeDasharray="5 4" />}
        {tramos.map((t, i) => <polyline key={i} points={t} fill="none" stroke="#F2546E" strokeWidth={2.4} strokeLinejoin="round" />)}
        {dias.map((d, i) => {
          if (d.v == null) return <text key={d.f} x={x(i)} y={H - abj + 4} textAnchor="middle" fontSize={12} fill="#5C6069">—</text>;
          const bajo = media != null && d.v - media <= -0.15;
          const ultimo = i === dias.length - 1;
          return (
            <g key={d.f}>
              <title>{`${ddmm(d.f)}: ${fmt(d.v, 1)} (${d.n} respondieron)`}</title>
              <circle cx={x(i)} cy={y(d.v)} r={ultimo ? 5.5 : 4} fill={bajo ? '#F2546E' : '#fff'} stroke="#16181D" strokeWidth={1.5} />
              {(ultimo || (dias.length - 1 - i) % 3 === 0 || bajo) && <text x={x(i)} y={y(d.v) - 9} textAnchor="middle" fontSize={12} fontWeight={ultimo || bajo ? 700 : 500} fill={bajo ? '#FF8A9B' : '#E4E5E8'}>{fmt(d.v, 1)}</text>}
            </g>
          );
        })}
        {dias.map((d, i) => ((dias.length - 1 - i) % 3 === 0) && (
          <text key={`l${d.f}`} x={x(i)} y={H - 8} textAnchor="middle" fontSize={12} fill={i === dias.length - 1 ? '#fff' : '#9DA1A8'} fontWeight={i === dias.length - 1 ? 700 : 400}>{i === dias.length - 1 ? hoyLabel : ddmm(d.f)}</text>
        ))}
      </svg>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', fontSize: 12, color: '#C9CBD0' }}>
        {media != null && <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><svg width="22" height="4" aria-hidden="true"><line x1="0" x2="22" y1="2" y2="2" stroke="#9DA1A8" strokeWidth="2" strokeDasharray="5 4" /></svg>Media de las 2 semanas: <strong style={{ color: '#fff' }}>{fmt(media, 1)}</strong></span>}
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ width: 9, height: 9, borderRadius: '50%', background: '#F2546E' }} />Día por debajo de esa media</span>
      </span>
      <span style={{ fontSize: 11, color: '#9DA1A8' }}>Cada punto es el promedio de los que contestaron ese día (escala de 1 a 5, 5 = mejor). Tocá un punto para ver cuántos contestaron. «—» = nadie contestó.</span>
    </div>
  );
}

// ---------- Zonas del ACWR ----------
const ZONAS = [
  { hasta: 0.8, nombre: 'Carga baja', color: '#BFD3FF', texto: '#16307A' },
  { hasta: 1.3, nombre: 'Zona habitual', color: '#FFFFFF', texto: '#16181D' },
  { hasta: 1.5, nombre: 'Subida fuerte', color: '#FFC870', texto: '#5A3300' },
  { hasta: Infinity, nombre: 'Pico', color: '#16181D', texto: '#FFFFFF' },
];
function BarraZonas({ valor }: { valor: number | null }) {
  const MAX = 2;   // la barra va de 0 a 2; más de 2 queda en el borde
  const pos = valor == null ? null : Math.min(valor, MAX) / MAX * 100;
  let desde = 0;
  return (
    <div role="img" aria-label={valor == null ? 'Sin datos de ACWR' : `ACWR ${fmt(valor, 2)} en la barra de zonas`} style={{ position: 'relative', paddingTop: 9 }}>
      {pos != null && <span aria-hidden="true" style={{ position: 'absolute', top: 0, left: `calc(${pos}% - 6px)`, width: 0, height: 0, borderLeft: '6px solid transparent', borderRight: '6px solid transparent', borderTop: '8px solid #fff' }} />}
      <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(255,255,255,.35)' }}>
        {ZONAS.map((z) => { const ancho = (Math.min(z.hasta, MAX) - desde) / MAX * 100; desde = Math.min(z.hasta, MAX); return <span key={z.nombre} title={z.nombre} style={{ width: `${ancho}%`, background: z.color }} />; })}
      </div>
      <div style={{ position: 'relative', height: 14, fontSize: 10.5, color: '#FFD9DF' }}>
        {[0.8, 1.3, 1.5].map((c) => <span key={c} style={{ position: 'absolute', left: `${c / MAX * 100}%`, transform: 'translateX(-50%)' }}>{String(c).replace('.', ',')}</span>)}
      </div>
    </div>
  );
}

// ---------- Rombo (radar de 4 ejes) ----------
function Rombo({ equipo, series, resaltado }: { equipo: (number | null)[]; series: { id: string; color: string; vals: (number | null)[] }[]; resaltado: string | null }) {
  const cx = 180, cy = 160, R = 118;
  const pt = (i: number, v: number) => { const a = -Math.PI / 2 + i * Math.PI / 2; const r = (v - 1) / 4 * R; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  // Un valor que falta va al centro de ese eje solo para poder cerrar la figura; no es un cero: se marca abajo
  const poly = (vals: (number | null)[]) => vals.map((v, i) => pt(i, v ?? 1).map((n) => n.toFixed(1)).join(',')).join(' ');
  const nombres = COMPONENTES.map((c) => c.nombre);
  return (
    <svg role="img" aria-label="Rombo de wellness: el promedio del equipo en gris y los jugadores elegidos encima" viewBox="0 0 360 320" style={{ flex: '1 1 280px', maxWidth: 400, width: '100%' }}>
      {[2, 3, 4, 5].map((v) => <polygon key={v} points={poly([v, v, v, v])} fill="none" stroke="#E2DFD8" />)}
      {nombres.map((t, i) => {
        const p = pt(i, 5), l = pt(i, 5.55);
        return (
          <g key={t}>
            <line x1={cx} y1={cy} x2={p[0]} y2={p[1]} stroke="#E2DFD8" />
            <text x={l[0]} y={l[1] + (i === 0 ? -2 : i === 2 ? 12 : 4)} textAnchor={i === 1 ? 'start' : i === 3 ? 'end' : 'middle'} fontSize={13} fontWeight={600} fill="#3F444D">{t}</text>
          </g>
        );
      })}
      {equipo.every((v) => v != null) && <polygon points={poly(equipo)} fill="rgba(95,99,107,.16)" stroke="#9A9DA4" strokeWidth={2} />}
      {series.filter((s) => s.vals.some((v) => v != null)).map((s) => (
        <polygon key={s.id} points={poly(s.vals)} fill="none" stroke={s.color} strokeLinejoin="round"
          strokeWidth={resaltado === s.id ? 3.6 : 2.2} strokeOpacity={resaltado == null || resaltado === s.id ? 1 : 0.15} />
      ))}
    </svg>
  );
}

// ---------- Ventana con la lista de disponibilidad ----------
function ListaDisponibilidad({ tipo, hoy, edita, partes, elegidos, todosElegidos, onCerrar, onCambio }: {
  tipo: Disp; hoy: string; edita: boolean; partes: Parte[]; elegidos: Datos['jugadores']; todosElegidos: boolean;
  onCerrar: () => void; onCambio: () => void;
}) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const [error, setError] = useState('');
  const vig = vigentes(partes, hoy);
  const ids = new Set(elegidos.map((j) => j.id));
  const nombre = (p: Parte) => p.nombre_libre ?? elegidos.find((j) => j.id === p.perfil_id)?.nombre ?? '…';
  const deTipo = vig.filter((p) => dispDe(p) === tipo && (p.perfil_id ? ids.has(p.perfil_id) : todosElegidos)).sort((a, b) => nombre(a).localeCompare(nombre(b)));
  const conParte = new Set(vig.filter((p) => dispDe(p) !== 'disponible').map((p) => p.perfil_id));
  const disponibles = elegidos.filter((j) => !conParte.has(j.id));
  const titulo = `${DISP[tipo].nombre} (${tipo === 'disponible' ? disponibles.length : deTipo.length})`;

  async function alta(p: Parte) {
    const { error } = await supabase.rpc('dar_alta_parte', { p_id: p.id, p_fecha: hoy < p.fecha ? p.fecha : hoy });
    if (error) setError(mensajeError(error)); else { setError(''); onCambio(); }
  }

  return (
    <Dialogo titulo={titulo} ancho={520} onCerrar={onCerrar}>
      {tipo === 'disponible' ? (
        <>
          <span className="small muted">Todos los de tu selección que no tienen un parte que los deje adaptados o fuera.</span>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 4 }}>
            {disponibles.map((j) => <span key={j.id} style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg)' }}>{j.nombre}</span>)}
          </div>
        </>
      ) : !deTipo.length ? <span className="small muted">Nadie en «{DISP[tipo].nombre}» en tu selección.</span> : (
        <div className="stack" style={{ gap: 6 }}>
          <span className="small muted">Tocá un nombre para ver el porqué.</span>
          {deTipo.map((p) => {
            const on = abierto === p.id;
            return (
              <div key={p.id} style={{ border: '1px solid var(--line-soft)', borderRadius: 10, overflow: 'hidden' }}>
                <button type="button" aria-expanded={on} onClick={() => setAbierto(on ? null : p.id)}
                  style={{ width: '100%', border: 0, background: on ? 'var(--bg)' : '#fff', padding: '10px 12px', display: 'flex', justifyContent: 'space-between', gap: 8, cursor: 'pointer', font: 'inherit', textAlign: 'left' }}>
                  <strong>{nombre(p)}</strong><span className="row" style={{ gap: 6 }}><TextoRechequeo p={p} dia={hoy} /><span className="xs muted">{on ? '▴' : '▾'}</span></span>
                </button>
                {on && (
                  <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 6, background: 'var(--bg)' }}>
                    <span className="small">{p.motivo}</span>
                    <div className="row" style={{ gap: 6 }}><PillEstado que="Entrena" estado={p.entrena} /><PillEstado que="Pesas" estado={p.pesas} /><PillPartido p={p} /></div>
                    {p.restricciones && <span className="small">Restricciones: {p.restricciones}</span>}
                    <span className="xs muted">Parte del {ddmm(p.fecha)}{p.nombre_libre ? ' · todavía no está en la app' : ''}</span>
                    {edita && <button type="button" className="btn btn-sm btn-primary" style={{ alignSelf: 'flex-start' }} onClick={() => alta(p)}>Dar el alta</button>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {error && <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </Dialogo>
  );
}
