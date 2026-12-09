import CopiarDias, { type Copia } from '../components/CopiarDias';
import { TableroDisponibilidad } from './ssh/Disponibilidad';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase, mensajeError } from '../lib/supabase';
import { useSesion } from '../lib/sesion';
import {
  DIAS_CORTOS, ETIQUETAS, MESES, TIPOS, cargarActividades, desdeIso, enlaceMapa, fechaLarga, hora, hoyIso,
  iso, lunesDe, sumarDias, titulo, type Actividad, type Destino, type Tipo,
} from '../lib/calendario';

type PersonaMin = { id: string; nombre: string; rol: { nombre: string; clave: string; es_jugador: boolean } | null };
type Grupo = { id: string; nombre: string };
type Lugar = { id: string; nombre: string; direccion: string | null };

function Dialogo({ titulo: t, onCerrar, children, pie, ancho = 640 }: { titulo: string; onCerrar: () => void; children: ReactNode; pie?: ReactNode; ancho?: number }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onCerrar]);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <section className="dialog" role="dialog" aria-modal="true" aria-label={t} style={{ maxWidth: ancho }}>
        <div className="dialog-head">
          <h2 className="display">{t}</h2>
          <button type="button" className="close" aria-label="Cerrar" onClick={onCerrar}>×</button>
        </div>
        <div className="dialog-body">{children}</div>
        {pie && <div className="dialog-foot">{pie}</div>}
      </section>
    </div>
  );
}

const Pin = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z" /><circle cx="12" cy="9" r="2.5" /></svg>
);

export default function Calendario() {
  const { perfil, permisos } = useSesion();
  const nav = useNavigate();
  const nivel = permisos?.calendario.nivel ?? 'sin';
  const puedeCrear = nivel === 'editar' || nivel === 'propio';
  const puedeExportar = !!(perfil?.es_admin || permisos?.calendario.exporta);

  // Solo vista de mes. En el celular, la grilla es compacta y al tocar un día se abre su lista.
  const [ref, setRef] = useState(() => new Date());
  const [angosto, setAngosto] = useState(() => typeof window !== 'undefined' && window.innerWidth < 760);
  useEffect(() => { const f = () => setAngosto(window.innerWidth < 760); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  const [diaAbierto, setDiaAbierto] = useState<string | null>(null);
  const [copiarDesde, setCopiarDesde] = useState<string | null>(null);
  const veDisponibilidad = !!perfil && !perfil.rol.es_jugador && ['ver', 'editar'].includes(permisos?.sports_science.nivel ?? 'sin');
  const editaSsh = permisos?.sports_science.nivel === 'editar';
  const [acts, setActs] = useState<Actividad[]>([]);
  const [personas, setPersonas] = useState<PersonaMin[]>([]);
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [lugares, setLugares] = useState<Lugar[]>([]);
  const [mostrar, setMostrar] = useState<Record<Tipo, boolean>>({ deportiva: true, logistica: true, prensa: true });
  const [detalle, setDetalle] = useState<Actividad | null>(null);
  const [form, setForm] = useState<{ actividad?: Actividad; fecha?: string } | null>(null);
  const [suscribir, setSuscribir] = useState(false);
  const [error, setError] = useState('');
  // Como en el Workout Builder: clic elige, doble clic abre, arrastrar mueve (⌥/Alt copia),
  // ⌘C / ⌘V copian y pegan en el día marcado, ⌘Z deshace, Supr borra.
  const [sel, setSel] = useState<string[]>([]);
  const [clip, setClip] = useState<Actividad[]>([]);
  const [diaActivo, setDiaActivo] = useState<string | null>(null);
  const [diaAncla, setDiaAncla] = useState<string | null>(null);
  const [arrastre, setArrastre] = useState<{ ids: string[]; desde: string } | null>(null);
  const [soltarEn, setSoltarEn] = useState<string | null>(null);
  const [pasos, setPasos] = useState<{ texto: string; revertir: () => Promise<number> }[]>([]);
  const [aviso, setAviso] = useState('');
  const [menu, setMenu] = useState<Actividad | null>(null);
  const [trabajando, setTrabajando] = useState('');
  const tactil = useMemo(() => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches, []);
  const pulsacion = useRef<number | null>(null);

  const rango = useMemo(() => ({ desde: lunesDe(new Date(ref.getFullYear(), ref.getMonth(), 1)), dias: 42 }), [ref]);

  const cargar = useCallback(async () => {
    try {
      setActs(await cargarActividades(iso(rango.desde), iso(sumarDias(rango.desde, rango.dias - 1))));
      setError('');
    } catch (e) { setError(mensajeError(e)); }
  }, [rango]);
  useEffect(() => { cargar(); }, [cargar]);

  const cargarLugares = useCallback(async () => {
    const { data } = await supabase.from('lugares').select('id,nombre,direccion').order('nombre');
    setLugares((data as Lugar[]) ?? []);
  }, []);
  useEffect(() => {
    (async () => {
      const [p, g] = await Promise.all([
        supabase.from('perfiles').select('id,nombre,rol:roles(nombre,clave,es_jugador)').is('eliminado_en', null).order('nombre'),
        supabase.from('grupos').select('id,nombre').order('nombre'),
      ]);
      setPersonas((p.data as unknown as PersonaMin[]) ?? []);
      setGrupos((g.data as Grupo[]) ?? []);
      cargarLugares();
    })();
  }, [cargarLugares]);

  const nombreDe = useCallback((id: string | null) => personas.find((p) => p.id === id)?.nombre ?? '—', [personas]);
  const visibles = acts.filter((a) => mostrar[a.tipo]);
  const deDia = (d: string) => visibles.filter((a) => a.fecha === d);
  const hoy = hoyIso();

  function mover(n: number) {
    const d = new Date(ref);
    d.setMonth(d.getMonth() + n, 1);
    setRef(d);
  }
  const cabecera = `${MESES[ref.getMonth()][0].toUpperCase()}${MESES[ref.getMonth()].slice(1)} ${ref.getFullYear()}`;

  const puedeEditarAct = (a: Actividad) => nivel === 'editar' || (nivel === 'propio' && a.creado_por === perfil?.id);
  const datosDe = (a: Actividad, fecha: string) => ({
    nombre: a.nombre, tipo: a.tipo, fecha, todo_el_dia: a.todo_el_dia, hora_inicio: a.hora_inicio, hora_fin: a.hora_fin,
    lugar: a.lugar, direccion: a.direccion, es_partido: a.es_partido, rival: a.rival, fuera: a.fuera,
  });
  const corrido = (f: string, n: number) => iso(sumarDias(desdeIso(f), n));
  const diasDeA = (a: string, b: string) => Math.round((desdeIso(b).getTime() - desdeIso(a).getTime()) / 86400000);
  const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

  // Cada acción guarda cómo deshacerse (⌘Z o «Deshacer»).
  async function hacer(texto: string, accion: () => Promise<{ fallas: number; revertir: () => Promise<number> }>) {
    setTrabajando(`${texto}…`); setError('');
    const { fallas, revertir } = await accion();
    setTrabajando('');
    setPasos((p) => [...p, { texto, revertir }].slice(-30));
    setAviso(fallas ? `${texto}, pero ${plural(fallas, 'no se pudo', 'no se pudieron')} (solo podés tocar las que podés editar).` : `${texto}.`);
    await cargar();
  }
  // Mover o copiar actividades n días (las copias mantienen horarios, lugar y a quién va).
  function moverOCopiar(ids: string[], n: number, copiar: boolean) {
    const xs = acts.filter((a) => ids.includes(a.id) && (copiar || puedeEditarAct(a)));
    if (!xs.length || (!copiar && n === 0)) return;
    void hacer(`${copiar ? 'Copiada' : 'Movida'}${xs.length > 1 ? `s ${xs.length} actividades` : ''}`, async () => {
      let fallas = 0; const nuevas: string[] = []; const movidas: Actividad[] = [];
      for (const a of xs) {
        const { data, error } = await supabase.rpc('guardar_actividad', { p_id: copiar ? null : a.id, p_datos: datosDe(a, corrido(a.fecha, n)), p_destinos: a.destinos });
        if (error) fallas++; else if (copiar) nuevas.push(data as string); else movidas.push(a);
      }
      if (copiar) setSel(nuevas);
      return {
        fallas,
        revertir: async () => {
          let f = 0;
          for (const id of nuevas) { const r = await supabase.rpc('eliminar_actividad', { p_id: id }); if (r.error) f++; }
          for (const a of movidas) { const r = await supabase.rpc('guardar_actividad', { p_id: a.id, p_datos: datosDe(a, a.fecha), p_destinos: a.destinos }); if (r.error) f++; }
          return f;
        },
      };
    });
  }
  function borrarSel(ids = sel) {
    const xs = acts.filter((a) => ids.includes(a.id) && puedeEditarAct(a));
    if (!xs.length) return;
    setSel([]);
    void hacer(`Borrada${xs.length > 1 ? `s ${xs.length} actividades` : ''}`, async () => {
      let fallas = 0; const borradas: string[] = [];
      for (const a of xs) { const { error } = await supabase.rpc('eliminar_actividad', { p_id: a.id }); if (error) fallas++; else borradas.push(a.id); }
      return {
        fallas,
        revertir: async () => { let f = 0; for (const id of borradas) { const r = await supabase.rpc('restaurar_actividad', { p_id: id }); if (r.error) f++; } return f; },
      };
    });
  }
  async function deshacer() {
    const ultimo = pasos[pasos.length - 1];
    if (!ultimo || trabajando) return;
    setPasos((p) => p.slice(0, -1)); setTrabajando('Deshaciendo…'); setSel([]);
    const f = await ultimo.revertir();
    setTrabajando('');
    setAviso(f ? `Deshecho en parte: ${plural(f, 'cambio no se pudo', 'cambios no se pudieron')} revertir.` : `Deshecho: ${ultimo.texto.toLowerCase()}.`);
    await cargar();
  }
  // Ventana «Copiar actividades»: días completos (uno o un rango) a otro día o a un rango.
  async function copiarConVentana({ pares, opciones }: Copia): Promise<string> {
    const fechas = pares.flat().sort();
    let todas: Actividad[];
    try { todas = await cargarActividades(fechas[0], fechas[fechas.length - 1]); } catch (e) { return mensajeError(e); }
    const destinos = new Set(pares.map(([, d]) => d));
    const aBorrar = opciones.limpiar ? todas.filter((a) => destinos.has(a.fecha) && puedeEditarAct(a)) : [];
    const nuevasDe = pares.flatMap(([o, d]) => todas.filter((a) => a.fecha === o).map((a) => ({ a, d })));
    setCopiarDesde(null);
    void hacer(`Copiad${nuevasDe.length === 1 ? 'a 1 actividad' : `as ${nuevasDe.length} actividades`} en ${plural(destinos.size, 'día', 'días')}`, async () => {
      let fallas = 0; const borradas: string[] = []; const nuevas: string[] = [];
      for (const a of aBorrar) { const { error } = await supabase.rpc('eliminar_actividad', { p_id: a.id }); if (error) fallas++; else borradas.push(a.id); }
      for (const { a, d } of nuevasDe) {
        const { data, error } = await supabase.rpc('guardar_actividad', { p_id: null, p_datos: datosDe(a, d), p_destinos: opciones.personas ? a.destinos : [{ tipo: 'equipo', ref: null }] });
        if (error) fallas++; else nuevas.push(data as string);
      }
      return {
        fallas,
        revertir: async () => {
          let f = 0;
          for (const id of nuevas) { const r = await supabase.rpc('eliminar_actividad', { p_id: id }); if (r.error) f++; }
          for (const id of borradas) { const r = await supabase.rpc('restaurar_actividad', { p_id: id }); if (r.error) f++; }
          return f;
        },
      };
    });
    return '';
  }
  const copiarSel = () => {
    const xs = acts.filter((a) => sel.includes(a.id));
    if (!xs.length) return;
    setClip(xs);
    setAviso(`${xs.length > 1 ? `Copiadas ${xs.length}` : 'Copiada'}. Tocá el día donde va${xs.length > 1 ? 'n' : ''} y ⌘V (Ctrl+V).`);
  };
  const pegarEn = (dia: string) => {
    if (!clip.length) return;
    const base = clip.map((a) => a.fecha).sort()[0];
    const n = diasDeA(base, dia);
    const xs = clip;
    void hacer(`Pegada${xs.length > 1 ? `s ${xs.length} actividades` : ''}`, async () => {
      let fallas = 0; const nuevas: string[] = [];
      for (const a of xs) {
        const { data, error } = await supabase.rpc('guardar_actividad', { p_id: null, p_datos: datosDe(a, corrido(a.fecha, n)), p_destinos: a.destinos });
        if (error) fallas++; else nuevas.push(data as string);
      }
      setSel(nuevas);
      return { fallas, revertir: async () => { let f = 0; for (const id of nuevas) { const r = await supabase.rpc('eliminar_actividad', { p_id: id }); if (r.error) f++; } return f; } };
    });
  };

  const clicActividad = (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; stopPropagation: () => void }, a: Actividad) => {
    e.stopPropagation();
    if (!puedeCrear || tactil) { setDetalle(a); return; }
    setDiaActivo(a.fecha);
    if (e.metaKey || e.ctrlKey || e.shiftKey) setSel(sel.includes(a.id) ? sel.filter((x) => x !== a.id) : [...sel, a.id]);
    else setSel([a.id]);
  };
  // Mayús + clic en el número de un día: elige todas sus actividades (y el rango hasta el último día elegido).
  const elegirDias = (s: string) => {
    const desde = diaAncla && diaAncla < s ? diaAncla : s;
    const hasta = diaAncla && diaAncla > s ? diaAncla : s;
    const ids = visibles.filter((a) => a.fecha >= desde && a.fecha <= hasta).map((a) => a.id);
    setSel([...new Set([...sel, ...ids])]); setDiaAncla(s); setDiaActivo(s);
  };
  const clicDia = (s: string) => { setDiaActivo(s); setSel([]); setDiaAncla(null); };

  // Arrastrar y soltar: mueve; con ⌥ (Alt) o Ctrl apretado, copia.
  const arrastrable = (a: Actividad) => (puedeCrear && !tactil && puedeEditarAct(a) ? {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      const ids = sel.includes(a.id) ? sel : [a.id];
      try { e.dataTransfer.setData('text/plain', ids.join(',')); e.dataTransfer.effectAllowed = 'copyMove'; } catch { /* nada */ }
      setArrastre({ ids, desde: a.fecha }); setSel(ids);
    },
    onDragEnd: () => { setArrastre(null); setSoltarEn(null); },
  } : {});
  const destinoDeArrastre = (s: string) => (puedeCrear && !tactil ? {
    onDragOver: (e: React.DragEvent) => { if (!arrastre) return; e.preventDefault(); e.dataTransfer.dropEffect = e.altKey || e.ctrlKey ? 'copy' : 'move'; if (soltarEn !== s) setSoltarEn(s); },
    onDragLeave: () => { if (soltarEn === s) setSoltarEn(null); },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (arrastre) moverOCopiar(arrastre.ids, diasDeA(arrastre.desde, s), e.altKey || e.ctrlKey);
      setArrastre(null); setSoltarEn(null); setDiaActivo(s);
    },
  } : {});
  // En el celular: mantener apretada una actividad abre las opciones.
  const pulsacionLarga = (a: Actividad) => (puedeCrear && tactil ? {
    onTouchStart: () => { pulsacion.current = window.setTimeout(() => { pulsacion.current = null; setMenu(a); }, 500); },
    onTouchEnd: (e: React.TouchEvent) => { if (pulsacion.current) { window.clearTimeout(pulsacion.current); pulsacion.current = null; } else e.preventDefault(); },
    onTouchMove: () => { if (pulsacion.current) { window.clearTimeout(pulsacion.current); pulsacion.current = null; } },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  } : {});

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const t = (e.target as HTMLElement | null)?.tagName ?? '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t) || form || detalle || menu || copiarDesde || diaAbierto || !puedeCrear) return;
      const k = e.key.toLowerCase(); const mod = e.metaKey || e.ctrlKey;
      if (mod && k === 'c' && sel.length) { e.preventDefault(); copiarSel(); }
      else if (mod && k === 'v' && clip.length) { e.preventDefault(); pegarEn(diaActivo ?? hoy); }
      else if (mod && k === 'z') { e.preventDefault(); void deshacer(); }
      else if ((k === 'delete' || k === 'backspace') && sel.length) { e.preventDefault(); borrarSel(); }
      else if (k === 'enter' && sel.length === 1) { const a = acts.find((x) => x.id === sel[0]); if (a) { e.preventDefault(); setDetalle(a); } }
      else if (k === 'escape') { setSel([]); setDiaAncla(null); setClip([]); setAviso(''); }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  });

  const pendienteMio = (a: Actividad) => a.confirmaciones.some((c) => c.perfil_id === perfil?.id && c.estado === 'pendiente');
  const hayPendientes = (a: Actividad) => a.tipo === 'prensa' && a.confirmaciones.some((c) => c.estado !== 'acepta');

  // Funciones (no componentes) para que React no vuelva a crear el botón mientras se arrastra.
  const chip = (a: Actividad) => {
    const t = TIPOS[a.tipo];
    const relleno = a.todo_el_dia || a.es_partido;
    return (
      <button key={a.id} type="button" aria-pressed={sel.includes(a.id)} onClick={(e) => clicActividad(e, a)} onDoubleClick={(e) => { e.stopPropagation(); if (puedeEditarAct(a)) setForm({ actividad: a }); else setDetalle(a); }}
        {...arrastrable(a)} {...pulsacionLarga(a)}
        style={{ width: '100%', minHeight: 24, cursor: puedeCrear && !tactil && puedeEditarAct(a) ? 'grab' : 'pointer', opacity: arrastre?.ids.includes(a.id) ? 0.5 : 1, border: 0, borderRadius: 6, padding: '2px 6px', display: 'flex', alignItems: 'center', gap: 5, font: `${a.es_partido ? 700 : 500} 12px Inter, sans-serif`, textAlign: 'left', background: sel.includes(a.id) ? '#16181D' : relleno ? t.bg : 'transparent', color: sel.includes(a.id) ? '#fff' : relleno ? t.fg : 'var(--ink)' }}>
        {!a.todo_el_dia && <span style={{ flex: 'none', width: 7, height: 7, borderRadius: 4, background: t.color }} />}
        <span style={{ flex: 'none', fontVariantNumeric: 'tabular-nums' }}>{a.todo_el_dia ? 'Todo el día' : hora(a.hora_inicio)}</span>
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{titulo(a)}</span>
        {hayPendientes(a) && <span aria-label="Pendiente de confirmación" style={{ flex: 'none', width: 8, height: 8, borderRadius: 4, background: '#E07A1F' }} />}
      </button>
    );
  };

  const tarjeta = (a: Actividad) => {
    const t = TIPOS[a.tipo];
    return (
      <button key={a.id} type="button" className="card" onClick={(e) => { e.stopPropagation(); setDiaAbierto(null); setDetalle(a); }}
        {...pulsacionLarga(a)}
        style={{ width: '100%', border: 0, padding: 14, textAlign: 'left', display: 'flex', flexDirection: 'column', gap: 6, background: a.es_partido ? t.bg : '#fff', boxShadow: sel.includes(a.id) ? 'inset 0 0 0 2px #16181D' : undefined }}>
        <span className="row" style={{ justifyContent: 'space-between', width: '100%' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: t.fg }}>{a.todo_el_dia ? 'Todo el día' : hora(a.hora_inicio) + (a.hora_fin ? `–${hora(a.hora_fin)}` : '')} · {t.nombre}</span>
          {a.lugar && <span className="xs muted">{a.lugar}</span>}
        </span>
        <span style={{ fontSize: 17, fontWeight: 600 }}>{titulo(a)}</span>
        {pendienteMio(a) && <span className="small" style={{ color: 'var(--warn-fg)', fontWeight: 600 }}>Prensa espera tu confirmación</span>}
      </button>
    );
  };

  return (
    <div>
      <div className="page-head" style={{ alignItems: 'center' }}>
        <div className="row">
          <button type="button" className="btn" onClick={() => setRef(new Date())}>Hoy</button>
          <button type="button" className="btn" aria-label="Anterior" onClick={() => mover(-1)} style={{ width: 44, padding: 0 }}>‹</button>
          <button type="button" className="btn" aria-label="Siguiente" onClick={() => mover(1)} style={{ width: 44, padding: 0 }}>›</button>
          <h1 className="display" style={{ fontSize: 32, marginLeft: 4 }}>{cabecera}</h1>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => setSuscribir(true)}>Añadir a mi calendario</button>
          {puedeExportar && <button type="button" className="btn" onClick={() => nav(`/calendario/exportar?desde=${iso(lunesDe(diaActivo ? desdeIso(diaActivo) : new Date()))}`)}>Exportar semana</button>}
          {puedeCrear && <button type="button" className="btn btn-primary" onClick={() => setForm({ fecha: iso(ref) })}>+ Añadir actividad</button>}
        </div>
      </div>

      <div className="row" role="group" aria-label="Mostrar tipos" style={{ gap: 6, marginBottom: 12 }}>
        {(Object.keys(TIPOS) as Tipo[]).map((k) => (
          <button key={k} type="button" aria-pressed={mostrar[k]} onClick={() => setMostrar({ ...mostrar, [k]: !mostrar[k] })}
            style={{ height: 34, padding: '0 12px', borderRadius: 17, display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, border: `1.5px solid ${mostrar[k] ? TIPOS[k].color : 'var(--field)'}`, background: mostrar[k] ? TIPOS[k].bg : '#fff', color: mostrar[k] ? TIPOS[k].fg : '#8A8F99', textDecoration: mostrar[k] ? 'none' : 'line-through' }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: TIPOS[k].color }} />{TIPOS[k].nombre}
          </button>
        ))}
      </div>

      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {puedeCrear && !tactil && (
        <p className="xs muted solo-escritorio" style={{ margin: '0 0 10px' }}>
          Clic para elegir (⌘ o Mayús para varias) · doble clic para abrir · arrastrá para mover (con ⌥ Alt apretado, copia) · ⌘C copiar · clic en un día y ⌘V pegar · ⌘Z deshacer · Supr borrar · doble clic en un día vacío para crear · ⧉ copia días enteros o un rango.
        </p>
      )}
      {puedeCrear && tactil && <p className="xs muted" style={{ margin: '0 0 10px' }}>Mantené apretada una actividad para moverla, copiarla o borrarla.</p>}

      {(
        <div className="card table-wrap">
          <div style={{ minWidth: angosto ? 0 : 860 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))', borderBottom: '1px solid var(--line)' }}>
              {DIAS_CORTOS.map((d) => <div key={d} style={{ padding: angosto ? '8px 4px' : '10px 12px', fontSize: 12, textAlign: angosto ? 'center' : undefined, fontWeight: 600, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--muted)' }}>{d}</div>)}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))' }}>
              {Array.from({ length: 42 }, (_, i) => {
                const d = sumarDias(rango.desde, i);
                const s = iso(d);
                const lista = deDia(s);
                const otroMes = d.getMonth() !== ref.getMonth();
                const fuera = lista.some((a) => a.es_partido && a.fuera);
                return (
                  <div key={s} className={s === hoy ? 'cal-hoy' : undefined}
                    onClick={() => (angosto || tactil ? setDiaAbierto(s) : puedeCrear ? clicDia(s) : setDiaAbierto(s))} onDoubleClick={() => { if (puedeCrear && !angosto) setForm({ fecha: s }); }}
                    {...destinoDeArrastre(s)}
                    style={{ minHeight: angosto ? 62 : 118, padding: angosto ? 4 : 6, borderRight: '1px solid var(--line-soft)', borderBottom: '1px solid var(--line-soft)', display: 'flex', flexDirection: 'column', gap: 3, background: soltarEn === s ? '#FDECEE' : otroMes ? '#FAFAF8' : fuera ? '#F2F9EE' : '#fff', cursor: 'pointer', minWidth: 0,
                      boxShadow: soltarEn === s ? 'inset 0 0 0 2px var(--accent)' : s === hoy ? 'inset 0 0 0 3px var(--accent)' : diaActivo === s && puedeCrear && !tactil ? 'inset 0 0 0 1.5px #9A9DA4' : undefined }}>
                    <div className="row" style={{ justifyContent: 'space-between', gap: 2, flexWrap: 'nowrap' }}>
                      <button type="button" onClick={(e) => { e.stopPropagation(); if (puedeCrear && !angosto && (e.shiftKey || e.metaKey || e.ctrlKey)) { elegirDias(s); return; } setDiaAbierto(s); }} aria-label={fechaLarga(s)}
                        style={{ alignSelf: angosto ? 'center' : 'flex-start', border: 0, padding: '2px 7px', borderRadius: 12, fontSize: 13, fontWeight: 700, background: s === hoy ? 'var(--accent)' : 'transparent', color: s === hoy ? '#fff' : otroMes ? '#B7B3AA' : 'var(--ink)', margin: angosto ? '0 auto' : undefined }}>
                        {d.getDate()}{s === hoy && !angosto && <span style={{ fontWeight: 600, marginLeft: 4 }}>· Hoy</span>}
                      </button>
                      {puedeCrear && !angosto && !tactil && (
                        <button type="button" className="copiar-dia" aria-label={`Copiar las actividades del ${fechaLarga(s)}`} title="Copiar este día (o un rango) a otros días"
                          onClick={(e) => { e.stopPropagation(); setDiaActivo(s); setCopiarDesde(s); }}
                          style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: '0 4px', fontSize: 15, lineHeight: 1, color: 'var(--muted)' }}>⧉</button>
                      )}
                    </div>
                    {angosto ? (
                      <div className="row" style={{ gap: 3, justifyContent: 'center' }}>
                        {lista.slice(0, 4).map((a) => <span key={a.id} style={{ width: 7, height: 7, borderRadius: 4, background: TIPOS[a.tipo].color }} />)}
                        {lista.length > 4 && <span className="xs muted">+{lista.length - 4}</span>}
                      </div>
                    ) : (
                      <>
                        {lista.slice(0, 3).map((a) => chip(a))}
                        {lista.length > 3 && (
                          <button type="button" onClick={(e) => { e.stopPropagation(); setDiaAbierto(s); }} style={{ border: 0, background: 'transparent', textAlign: 'left', padding: '0 6px', fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>+{lista.length - 3} más</button>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {diaAbierto && (
        <Dialogo titulo={fechaLarga(diaAbierto)} onCerrar={() => setDiaAbierto(null)} ancho={560}
          pie={puedeCrear ? <button type="button" className="btn btn-primary" onClick={() => { setForm({ fecha: diaAbierto }); setDiaAbierto(null); }}>+ Añadir actividad</button> : undefined}>
          {deDia(diaAbierto).length === 0 && <div className="muted">No hay actividades este día.</div>}
          {deDia(diaAbierto).map((a) => tarjeta(a))}
        </Dialogo>
      )}
      {copiarDesde && (
        <CopiarDias titulo="Copiar actividades" inicio={copiarDesde} onCerrar={() => setCopiarDesde(null)} onCopiar={copiarConVentana}
          nota="Se copian todas las actividades de esos días (también las de los tipos que tenés ocultos). Se puede deshacer con ⌘Z."
          opciones={[
            { clave: 'personas', texto: 'Copiar también a quién va cada actividad', ayuda: 'Si lo destildás, las copias quedan para todo el equipo.', def: true },
            { clave: 'limpiar', texto: 'Borrar las actividades que ya había en esos días', ayuda: 'Solo las que podés editar.', def: false },
          ]} />
      )}

      {puedeCrear && (trabajando || aviso || sel.length > 0 || pasos.length > 0) && (
        <div className="cal-toast" role="status">
          {trabajando ? <span>{trabajando}</span> : (
            <>
              {sel.length > 0 && !aviso && <span><strong>{plural(sel.length, 'elegida', 'elegidas')}</strong></span>}
              {aviso && <span>{aviso}</span>}
              {sel.length > 0 && <button type="button" onClick={copiarSel}>Copiar</button>}
              {sel.length > 0 && <button type="button" onClick={() => borrarSel()}>Borrar</button>}
              {clip.length > 0 && diaActivo && !sel.length && <button type="button" onClick={() => pegarEn(diaActivo)}>Pegar en el {desdeIso(diaActivo).getDate()}</button>}
              {pasos.length > 0 && <button type="button" onClick={() => void deshacer()}>Deshacer</button>}
              <button type="button" aria-label="Cerrar" onClick={() => { setSel([]); setAviso(''); setClip([]); setPasos([]); }}>×</button>
            </>
          )}
        </div>
      )}
      {menu && (
        <MenuActividad a={menu} onCerrar={() => setMenu(null)}
          onVer={() => { setDetalle(menu); setMenu(null); }}
          onMover={(f) => { moverOCopiar([menu.id], diasDeA(menu.fecha, f), false); setMenu(null); }}
          onCopiar={(f) => { moverOCopiar([menu.id], diasDeA(menu.fecha, f), true); setMenu(null); }}
          onBorrar={() => { borrarSel([menu.id]); setMenu(null); }}
          puedeEditar={puedeEditarAct(menu)} />
      )}
      {detalle && (
        <Detalle a={detalle} yo={perfil!.id} nombreDe={nombreDe} grupos={grupos} disponibilidad={veDisponibilidad} editaSsh={editaSsh}
          puedeEditar={nivel === 'editar' || (nivel === 'propio' && detalle.creado_por === perfil!.id)}
          onCerrar={() => setDetalle(null)}
          onEditar={() => { setForm({ actividad: detalle }); setDetalle(null); }}
          onCambio={async () => { setDetalle(null); await cargar(); }} />
      )}
      {form && (
        <Formulario inicial={form.actividad} fecha={form.fecha ?? hoy} personas={personas} grupos={grupos} lugares={lugares}
          yo={perfil!.nombre} onLugares={cargarLugares}
          onCerrar={() => setForm(null)} onGuardado={async () => { setForm(null); await cargar(); }} />
      )}
      {suscribir && <Suscripcion onCerrar={() => setSuscribir(false)} />}
    </div>
  );
}

// Celular: opciones de una actividad (mantener apretada).
function MenuActividad({ a, puedeEditar, onCerrar, onVer, onMover, onCopiar, onBorrar }: {
  a: Actividad; puedeEditar: boolean; onCerrar: () => void; onVer: () => void; onMover: (f: string) => void; onCopiar: (f: string) => void; onBorrar: () => void;
}) {
  const [fecha, setFecha] = useState(a.fecha);
  return (
    <Dialogo titulo={titulo(a)} onCerrar={onCerrar} ancho={420}>
      <p className="small muted" style={{ margin: 0 }}>{fechaLarga(a.fecha)} · {a.todo_el_dia ? 'Todo el día' : hora(a.hora_inicio)}</p>
      <button type="button" className="btn" onClick={onVer}>Ver detalle</button>
      <label className="field"><span>Otro día</span>
        <input className="input" type="date" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <button type="button" className="btn btn-dark" disabled={!puedeEditar || fecha === a.fecha} onClick={() => onMover(fecha)}>Mover</button>
        <button type="button" className="btn" onClick={() => onCopiar(fecha)}>Copiar</button>
      </div>
      {puedeEditar && <button type="button" className="btn btn-ghost link-danger" onClick={onBorrar}>Borrar</button>}
      <p className="xs muted" style={{ margin: 0 }}>Si te equivocás, tocá «Deshacer» abajo.</p>
    </Dialogo>
  );
}

function etiquetaDestinos(ds: Destino[], nombreDe: (id: string | null) => string, grupos: Grupo[]) {
  return ds.map((d) => d.tipo === 'persona' ? nombreDe(d.ref)
    : d.tipo === 'grupo' ? (grupos.find((g) => g.id === d.ref)?.nombre ?? 'Grupo')
      : ETIQUETAS.find((e) => e.tipo === d.tipo)?.nombre).join(' · ') || 'Nadie';
}

function Detalle({ a, yo, nombreDe, grupos, puedeEditar, disponibilidad, editaSsh, onCerrar, onEditar, onCambio }: {
  a: Actividad; yo: string; nombreDe: (id: string | null) => string; grupos: Grupo[]; puedeEditar: boolean; disponibilidad: boolean; editaSsh: boolean;
  onCerrar: () => void; onEditar: () => void; onCambio: () => void;
}) {
  const t = TIPOS[a.tipo];
  const mia = a.confirmaciones.find((c) => c.perfil_id === yo);
  const [error, setError] = useState('');
  const [borrar, setBorrar] = useState(false);
  async function responder(estado: 'acepta' | 'no_puede') {
    const { error } = await supabase.rpc('responder_actividad', { p_id: a.id, p_estado: estado });
    if (error) setError(mensajeError(error)); else onCambio();
  }
  async function eliminar() {
    const { error } = await supabase.rpc('eliminar_actividad', { p_id: a.id });
    if (error) setError(mensajeError(error)); else onCambio();
  }
  const estilo: Record<string, CSSProperties> = {
    acepta: { background: 'var(--ok-bg)', color: 'var(--ok-fg)' },
    no_puede: { background: '#FDE2E2', color: '#8F1D1D' },
    pendiente: { background: '#FFF0D6', color: '#7A3A06' },
  };
  const texto: Record<string, string> = { acepta: 'Aceptó', no_puede: 'No puede', pendiente: 'Pendiente' };
  return (
    <Dialogo titulo={titulo(a)} onCerrar={onCerrar} ancho={500}
      pie={puedeEditar ? (borrar ? <>
        <span className="small" style={{ marginRight: 'auto', alignSelf: 'center' }}>¿Eliminar esta actividad?</span>
        <button type="button" className="btn" onClick={() => setBorrar(false)}>No</button>
        <button type="button" className="btn btn-danger" onClick={eliminar}>Sí, eliminar</button>
      </> : <>
        <button type="button" className="btn btn-ghost link-danger" onClick={() => setBorrar(true)}>Eliminar</button>
        <button type="button" className="btn" onClick={onEditar}>Editar</button>
      </>) : undefined}>
      <span className="pill" style={{ alignSelf: 'flex-start', background: t.bg, color: t.fg }}>{t.nombre}{a.es_partido ? ` · Partido${a.fuera ? ' fuera' : ' en casa'}` : ''}</span>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '100px minmax(0,1fr)', gap: '8px 12px', fontSize: 14 }}>
        <dt className="muted">Cuándo</dt><dd style={{ margin: 0, fontWeight: 500 }}>{fechaLarga(a.fecha)} · {a.todo_el_dia ? 'Todo el día' : hora(a.hora_inicio) + (a.hora_fin ? `–${hora(a.hora_fin)}` : '')}</dd>
        {a.lugar && <><dt className="muted">Dónde</dt><dd style={{ margin: 0, fontWeight: 500, display: 'flex', flexWrap: 'wrap', gap: '4px 10px', alignItems: 'center' }}>
          <span>{a.lugar}</span>
          <a href={enlaceMapa(a)} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, fontWeight: 600, color: '#1D4ED8' }}><Pin />Abrir en el mapa</a>
        </dd></>}
        <dt className="muted">Para</dt><dd style={{ margin: 0, fontWeight: 500 }}>{etiquetaDestinos(a.destinos, nombreDe, grupos)}</dd>
        <dt className="muted">Responsable</dt><dd style={{ margin: 0, fontWeight: 500 }}>{nombreDe(a.creado_por)}</dd>
      </dl>
      {mia && (
        <div className="card" style={{ padding: 12, background: 'var(--bg)', boxShadow: 'none' }}>
          <p style={{ margin: '0 0 8px', fontSize: 14, fontWeight: 600 }}>{mia.estado === 'pendiente' ? 'Prensa espera tu confirmación' : `Respondiste: ${texto[mia.estado]}`}</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button type="button" className="btn" aria-pressed={mia.estado === 'no_puede'} onClick={() => responder('no_puede')}>No puedo</button>
            <button type="button" className="btn btn-dark" aria-pressed={mia.estado === 'acepta'} onClick={() => responder('acepta')}>Aceptar</button>
          </div>
        </div>
      )}
      {a.tipo === 'prensa' && a.confirmaciones.length > 0 && (
        <div style={{ border: '1px solid var(--line)', borderRadius: 12, padding: '4px 14px' }}>
          <p style={{ margin: '8px 0 4px', fontSize: 13, fontWeight: 600 }}>Confirmaciones</p>
          {a.confirmaciones.map((c) => (
            <div key={c.perfil_id} className="row" style={{ justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid var(--line-soft)', fontSize: 14 }}>
              <span>{nombreDe(c.perfil_id)}</span>
              <span className="pill" style={estilo[c.estado]}>{texto[c.estado]}</span>
            </div>
          ))}
        </div>
      )}
      {disponibilidad && a.tipo === 'deportiva' && (
        <details className="disp-en-actividad" style={{ border: '1px solid var(--line)', borderRadius: 12, padding: '8px 14px' }}>
          <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>Disponibilidad de los jugadores <span className="xs muted" style={{ fontWeight: 400 }}>· solo staff</span></summary>
          <div style={{ marginTop: 10 }}><TableroDisponibilidad fecha={a.fecha} edita={editaSsh} compacto /></div>
        </details>
      )}
      <Adjuntos actividad={a} puedeEditar={puedeEditar} />
      {error && <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </Dialogo>
  );
}

type Adjunto = { id: string; ruta: string; nombre: string; tipo: string; bytes: number };
const TIPOS_ADJUNTO = ['image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
const tamano = (b: number) => (b > 1048576 ? `${(b / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

// Imágenes o PDF de una actividad (por ejemplo, el plan del entrenamiento). Carpeta privada.
function Adjuntos({ actividad, puedeEditar }: { actividad: Actividad; puedeEditar: boolean }) {
  const [lista, setLista] = useState<Adjunto[]>([]);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState('');
  const cargar = useCallback(async () => {
    const { data } = await supabase.from('actividad_adjuntos').select('id,ruta,nombre,tipo,bytes').eq('actividad_id', actividad.id).order('creado_en');
    setLista((data as Adjunto[]) ?? []);
  }, [actividad.id]);
  useEffect(() => { cargar(); }, [cargar]);

  async function abrir(x: Adjunto) {
    const ventana = window.open('', '_blank');
    const { data, error } = await supabase.storage.from('adjuntos').createSignedUrl(x.ruta, 300);
    if (error || !data) { ventana?.close(); setError('No se pudo abrir el archivo.'); return; }
    if (ventana) ventana.location.href = data.signedUrl; else window.location.href = data.signedUrl;
  }
  async function subir(f: File) {
    setError('');
    if (!TIPOS_ADJUNTO.includes(f.type)) { setError('Solo imágenes (PNG, JPG, WebP, HEIC) o PDF.'); return; }
    if (f.size > 5 * 1048576) { setError('El archivo pesa más de 5 MB. Probá con una versión más liviana.'); return; }
    setSubiendo(true);
    const limpio = f.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-80) || 'archivo';
    const ruta = `${actividad.club_id}/${actividad.id}/${Date.now()}-${limpio}`;
    const up = await supabase.storage.from('adjuntos').upload(ruta, f, { contentType: f.type });
    if (up.error) { setSubiendo(false); setError(mensajeError(up.error)); return; }
    const { error } = await supabase.rpc('registrar_adjunto', { p_actividad: actividad.id, p_ruta: ruta, p_nombre: f.name, p_tipo: f.type, p_bytes: f.size });
    if (error) { await supabase.storage.from('adjuntos').remove([ruta]); setError(mensajeError(error)); }
    setSubiendo(false); cargar();
  }
  async function borrar(x: Adjunto) {
    const { data, error } = await supabase.rpc('borrar_adjunto', { p_id: x.id });
    if (error) { setError(mensajeError(error)); return; }
    await supabase.storage.from('adjuntos').remove([data as string]);
    cargar();
  }
  if (!lista.length && !puedeEditar) return null;
  return (
    <div style={{ border: '1px solid var(--line)', borderRadius: 12, padding: '8px 14px', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <p style={{ margin: 0, fontSize: 13, fontWeight: 600 }}>Archivos</p>
      {lista.length === 0 && <span className="xs muted">Sin archivos. Podés adjuntar una imagen o un PDF (hasta 5 MB).</span>}
      {lista.map((x) => (
        <div key={x.id} className="row" style={{ gap: 8, justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <button type="button" onClick={() => abrir(x)} style={{ border: 0, background: 'transparent', padding: 0, textAlign: 'left', color: '#1D4ED8', fontWeight: 600, fontSize: 14, minWidth: 0, overflowWrap: 'anywhere' }}>
            {x.tipo === 'application/pdf' ? 'PDF' : 'Imagen'} · {x.nombre}
          </button>
          <span className="row" style={{ gap: 6, flex: 'none' }}>
            <span className="xs muted">{tamano(x.bytes)}</span>
            {puedeEditar && <button type="button" className="btn btn-sm btn-ghost link-danger" aria-label={`Quitar ${x.nombre}`} onClick={() => borrar(x)}>×</button>}
          </span>
        </div>
      ))}
      {puedeEditar && lista.length < 10 && (
        <label className="btn btn-sm" style={{ alignSelf: 'flex-start', cursor: 'pointer' }}>
          {subiendo ? 'Subiendo…' : '+ Adjuntar imagen o PDF'}
          <input type="file" className="sr-only" accept={TIPOS_ADJUNTO.join(',')} disabled={subiendo}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void subir(f); e.target.value = ''; }} />
        </label>
      )}
      {error && <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </div>
  );
}

type Sugerencia = { nombre: string; direccion: string };

function Formulario({ inicial, fecha, personas, grupos, lugares, yo, onLugares, onCerrar, onGuardado }: {
  inicial?: Actividad; fecha: string; personas: PersonaMin[]; grupos: Grupo[]; lugares: Lugar[]; yo: string;
  onLugares: () => void; onCerrar: () => void; onGuardado: () => void;
}) {
  const [nombre, setNombre] = useState(inicial?.nombre ?? '');
  const [tipo, setTipo] = useState<Tipo>(inicial?.tipo ?? 'deportiva');
  const [dia, setDia] = useState(inicial?.fecha ?? fecha);
  const [todoDia, setTodoDia] = useState(inicial?.todo_el_dia ?? false);
  const [desde, setDesde] = useState(hora(inicial?.hora_inicio ?? '10:00'));
  const [hasta, setHasta] = useState(hora(inicial?.hora_fin ?? ''));
  const [lugar, setLugar] = useState(inicial?.lugar ?? '');
  const [direccion, setDireccion] = useState(inicial?.direccion ?? '');
  const [partido, setPartido] = useState(inicial?.es_partido ?? false);
  const [rival, setRival] = useState(inicial?.rival ?? '');
  const [fuera, setFuera] = useState(inicial?.fuera ?? false);
  const [destinos, setDestinos] = useState<Destino[]>(inicial?.destinos ?? [{ tipo: 'equipo', ref: null }]);
  const [sugs, setSugs] = useState<Sugerencia[]>([]);
  const [verSugs, setVerSugs] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const temporizador = useRef<number>();

  const tiene = (t: Destino['tipo'], r: string | null = null) => destinos.some((d) => d.tipo === t && d.ref === r);
  const alternar = (t: Destino['tipo'], r: string | null = null) =>
    setDestinos(tiene(t, r) ? destinos.filter((d) => !(d.tipo === t && d.ref === r)) : [...destinos, { tipo: t, ref: r }]);

  function buscarLugar(texto: string) {
    setLugar(texto); setDireccion(''); setVerSugs(true);
    window.clearTimeout(temporizador.current);
    if (texto.trim().length < 4) { setSugs([]); return; }
    temporizador.current = window.setTimeout(async () => {
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=es&q=${encodeURIComponent(texto)}`);
        const j = (await r.json()) as { display_name: string; name?: string }[];
        setSugs(j.map((x) => ({ nombre: x.name || x.display_name.split(',')[0], direccion: x.display_name })));
      } catch { setSugs([]); }
    }, 500);
  }

  async function guardarLugar() {
    if (!lugar.trim()) return;
    const { error } = await supabase.rpc('guardar_lugar', { p_nombre: lugar, p_direccion: direccion || null });
    if (error) setError(mensajeError(error)); else onLugares();
  }

  async function borrarLugar(id: string) {
    const { error } = await supabase.rpc('eliminar_lugar', { p_id: id });
    if (error) setError(mensajeError(error)); else onLugares();
  }

  async function guardar() {
    setError('');
    if (!nombre.trim()) { setError('Ponle un nombre a la actividad.'); return; }
    if (!todoDia && !desde) { setError('Falta la hora de inicio o marca «Todo el día».'); return; }
    if (destinos.length === 0) { setError('Elige para quién es la actividad.'); return; }
    setGuardando(true);
    const { error } = await supabase.rpc('guardar_actividad', {
      p_id: inicial?.id ?? null,
      p_datos: { nombre, tipo, fecha: dia, todo_el_dia: todoDia, hora_inicio: todoDia ? null : desde, hora_fin: todoDia ? null : hasta || null, lugar, direccion, es_partido: partido, rival: partido ? rival : null, fuera: partido ? fuera : false },
      p_destinos: destinos,
    });
    setGuardando(false);
    if (error) { setError(mensajeError(error)); return; }
    onGuardado();
  }

  const libres = personas.filter((p) => !tiene('persona', p.id));
  const guardado = lugares.some((l) => l.nombre.toLowerCase() === lugar.trim().toLowerCase());

  return (
    <Dialogo titulo={inicial ? 'Editar actividad' : 'Nueva actividad'} onCerrar={onCerrar}
      pie={<>
        <span className="xs muted" style={{ marginRight: 'auto', alignSelf: 'center' }}>Responsable: {yo}</span>
        <button type="button" className="btn" onClick={onCerrar}>Cancelar</button>
        <button type="button" className="btn btn-primary" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar y avisar'}</button>
      </>}>
      <label className="field"><span>Nombre de la actividad</span>
        <input className="input" autoFocus value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Pista, Vídeo, Salida del bus…" />
      </label>
      <div className="field"><span id="lbl-tipo">Tipo</span>
        <div role="group" aria-labelledby="lbl-tipo" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 6 }}>
          {(Object.keys(TIPOS) as Tipo[]).map((k) => (
            <button key={k} type="button" aria-pressed={tipo === k} onClick={() => setTipo(k)}
              style={{ height: 44, borderRadius: 10, fontWeight: 600, border: tipo === k ? `2px solid ${TIPOS[k].color}` : '1.5px solid var(--field)', background: tipo === k ? TIPOS[k].bg : '#fff', color: tipo === k ? TIPOS[k].fg : '#3F444D' }}>
              {TIPOS[k].nombre}
            </button>
          ))}
        </div>
      </div>
      <div className="row" style={{ alignItems: 'flex-end', gap: '10px 14px' }}>
        <label className="field" style={{ width: 170 }}><span>Fecha</span><input className="input" type="date" required value={dia} onChange={(e) => setDia(e.target.value)} /></label>
        {!todoDia && <>
          <label className="field" style={{ width: 120 }}><span>Desde</span><input className="input" type="time" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
          <label className="field" style={{ width: 120 }}><span>Hasta</span><input className="input" type="time" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        </>}
        <label className="row" style={{ minHeight: 44, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
          <input type="checkbox" checked={todoDia} onChange={(e) => setTodoDia(e.target.checked)} style={{ width: 20, height: 20, accentColor: '#16181D' }} />Todo el día
        </label>
      </div>
      {todoDia && <p className="xs muted" style={{ margin: '-6px 0 0' }}>Queda marcada en el día; la hora se afina después.</p>}

      <div className="field" style={{ position: 'relative' }}>
        <span>Ubicación</span>
        <input className="input" value={lugar} onChange={(e) => buscarLugar(e.target.value)} onFocus={() => setVerSugs(true)} onBlur={() => setTimeout(() => setVerSugs(false), 200)}
          autoComplete="off" placeholder="Busca una dirección o elige un lugar guardado" />
        {verSugs && sugs.length > 0 && (
          <ul role="listbox" aria-label="Direcciones sugeridas" style={{ position: 'absolute', top: 70, left: 0, right: 0, zIndex: 3, margin: 0, padding: 6, listStyle: 'none', background: '#fff', borderRadius: 12, boxShadow: '0 10px 30px rgba(22,24,29,.18)' }}>
            {sugs.map((s) => (
              <li key={s.direccion} role="option" aria-selected="false">
                <button type="button" onMouseDown={() => { setLugar(s.nombre); setDireccion(s.direccion); setSugs([]); }}
                  style={{ width: '100%', minHeight: 48, border: 0, borderRadius: 8, background: 'transparent', textAlign: 'left', padding: '4px 10px', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{s.nombre}</span>
                  <span className="xs muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{s.direccion}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="row" style={{ gap: 6 }}>
          {lugares.length > 0 && <span className="xs muted">Guardados:</span>}
          {lugares.map((l) => (
            <span key={l.id} style={{ display: 'inline-flex', alignItems: 'center', borderRadius: 16, border: '1.5px solid var(--field)', background: lugar === l.nombre ? 'var(--ink)' : '#fff', color: lugar === l.nombre ? '#fff' : 'var(--ink)' }}>
              <button type="button" aria-pressed={lugar === l.nombre} onClick={() => { setLugar(l.nombre); setDireccion(l.direccion ?? ''); }}
                style={{ height: 30, padding: '0 4px 0 12px', border: 0, background: 'transparent', color: 'inherit', fontSize: 13, fontWeight: 600 }}>{l.nombre}</button>
              <button type="button" aria-label={`Borrar el lugar guardado ${l.nombre}`} onClick={() => borrarLugar(l.id)}
                style={{ width: 28, height: 30, border: 0, background: 'transparent', color: 'inherit', fontSize: 15, opacity: 0.6 }}>×</button>
            </span>
          ))}
          {lugar.trim() && !guardado && <button type="button" className="chip" style={{ height: 32, borderStyle: 'dashed', fontWeight: 600 }} onClick={guardarLugar}>+ Guardar este lugar</button>}
        </div>
      </div>

      <label className="row" style={{ minHeight: 40, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
        <input type="checkbox" checked={partido} onChange={(e) => setPartido(e.target.checked)} style={{ width: 20, height: 20, accentColor: '#16181D' }} />Es un partido
      </label>
      {partido && (
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <label className="field" style={{ flex: '1 1 220px' }}><span>Rival</span><input className="input" value={rival} onChange={(e) => setRival(e.target.value)} placeholder="Barcelona" /></label>
          <label className="row" style={{ minHeight: 44, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
            <input type="checkbox" checked={fuera} onChange={(e) => setFuera(e.target.checked)} style={{ width: 20, height: 20, accentColor: '#16181D' }} />Fuera de casa
          </label>
        </div>
      )}

      <div className="field"><span id="lbl-para">Para quién (les llega el aviso)</span>
        <div role="group" aria-labelledby="lbl-para" className="row" style={{ gap: 6 }}>
          {ETIQUETAS.map((e) => <button key={e.tipo} type="button" className="chip" aria-pressed={tiene(e.tipo)} onClick={() => alternar(e.tipo)}>{e.nombre}</button>)}
          {grupos.map((g) => <button key={g.id} type="button" className="chip" aria-pressed={tiene('grupo', g.id)} onClick={() => alternar('grupo', g.id)}>{g.nombre}</button>)}
          {destinos.filter((d) => d.tipo === 'persona').map((d) => (
            <span key={d.ref} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, padding: '4px 4px 4px 12px', borderRadius: 18, background: '#EFEDE8', fontSize: 13, fontWeight: 600 }}>
              {personas.find((p) => p.id === d.ref)?.nombre}
              <button type="button" aria-label="Quitar" onClick={() => alternar('persona', d.ref)} style={{ width: 28, height: 28, border: 0, borderRadius: 14, background: 'transparent', fontSize: 16 }}>×</button>
            </span>
          ))}
          <label>
            <span className="sr-only">Añadir persona</span>
            <select className="select" style={{ height: 36, width: 170, borderRadius: 18, borderStyle: 'dashed', fontSize: 13 }} value=""
              onChange={(e) => { if (e.target.value) alternar('persona', e.target.value); }}>
              <option value="">+ persona</option>
              {libres.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
        </div>
      </div>
      {tipo === 'prensa' && (
        <p className="notice" style={{ margin: 0, background: TIPOS.prensa.bg, color: TIPOS.prensa.fg }}>
          Cada persona etiquetada recibe «Aceptar» o «No puedo». Queda pendiente hasta que confirme y, si alguien no puede, lo vas a ver en la actividad.
        </p>
      )}
      {error && <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </Dialogo>
  );
}

function Suscripcion({ onCerrar }: { onCerrar: () => void }) {
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [copiado, setCopiado] = useState(false);
  const pedir = useCallback(async (regenerar = false) => {
    const { data, error } = await supabase.rpc('mi_token_calendario', { p_regenerar: regenerar });
    if (error) setError(mensajeError(error)); else { setToken(data as string); setCopiado(false); }
  }, []);
  useEffect(() => { pedir(); }, [pedir]);
  const url = token ? `${window.location.origin}/api/ics?t=${token}` : '';
  const webcal = url.replace(/^https?:/, 'webcal:');
  return (
    <Dialogo titulo="Añadir a mi calendario" ancho={520} onCerrar={onCerrar}>
      <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: '#3F444D' }}>
        Tus actividades aparecen en tu calendario y se actualizan solas. Es solo en un sentido: el calendario oficial es este.
        Google puede tardar varias horas en reflejar un cambio; los avisos urgentes llegan por la app.
      </p>
      {token && (
        <div className="stack" style={{ gap: 8 }}>
          <a className="btn" href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">Google Calendar</a>
          <a className="btn" href={webcal}>Apple · iPhone</a>
          <button type="button" className="btn" onClick={async () => { try { await navigator.clipboard.writeText(url); setCopiado(true); } catch { /* */ } }}>{copiado ? 'Enlace copiado' : 'Copiar enlace privado'}</button>
        </div>
      )}
      <p className="xs muted" style={{ margin: 0 }}>El enlace es personal. Si lo compartiste por error, genera uno nuevo y el anterior deja de funcionar.</p>
      <button type="button" className="btn btn-sm btn-ghost" style={{ alignSelf: 'flex-start', textDecoration: 'underline' }} onClick={() => pedir(true)}>Generar un enlace nuevo</button>
      {error && <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </Dialogo>
  );
}
