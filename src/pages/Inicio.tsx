import TarjetaAvisos from '../components/Avisos';
import { recibeAvisos } from '../lib/avisos';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSesion } from '../lib/sesion';
import { supabase, mensajeError } from '../lib/supabase';
import { DIAS_CORTOS, TIPOS, cargarActividades, desdeIso, diaSemana, fechaLarga, hora, hoyIso, iso, sumarDias, titulo, type Actividad } from '../lib/calendario';
import { puede } from '../lib/permisos';
import type { EstadoHoy } from '../lib/wellness';

function esIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}
function instalada() {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export default function Inicio() {
  const { perfil, permisos } = useSesion();
  const [hoy, setHoy] = useState<Actividad[]>([]);
  const [pendientes, setPendientes] = useState<Actividad[]>([]);
  const [estado, setEstado] = useState<EstadoHoy | null>(null);
  const [semana, setSemana] = useState<Actividad[]>([]);
  const [respuestas, setRespuestas] = useState<{ w: number; wAplica: number; r: number; rAplica: number } | null>(null);
  const veSSH = !!permisos && !perfil?.rol.es_jugador && ['ver', 'editar'].includes(permisos.sports_science.nivel);
  const [error, setError] = useState('');
  const conCalendario = !!permisos && puede(permisos, 'calendario');

  useEffect(() => {
    if (!perfil) return;
    supabase.rpc('estado_hoy').then(({ data }) => { const e = (data as EstadoHoy) ?? null; setEstado(e && e.es_jugador ? e : null); });
  }, [perfil]);

  const cargar = useCallback(async () => {
    if (!perfil || !conCalendario) return;
    try {
      const d = hoyIso();
      setHoy(await cargarActividades(d, d));
      setSemana(await cargarActividades(iso(sumarDias(desdeIso(d), 1)), iso(sumarDias(desdeIso(d), 7))));
      const { data } = await supabase.from('actividad_confirmaciones')
        .select('actividad_id').eq('perfil_id', perfil.id).eq('estado', 'pendiente');
      const ids = (data ?? []).map((x: { actividad_id: string }) => x.actividad_id);
      if (ids.length) {
        const { data: acts } = await supabase.from('actividades')
          .select('*, destinos:actividad_destinos(tipo,ref), confirmaciones:actividad_confirmaciones(perfil_id,estado,respondido_en)')
          .in('id', ids).is('eliminado_en', null).gte('fecha', d).order('fecha');
        setPendientes((acts as Actividad[]) ?? []);
      } else setPendientes([]);
    } catch (e) { setError(mensajeError(e)); }
  }, [perfil, conCalendario]);
  useEffect(() => { cargar(); }, [cargar]);

  // Para el staff: cuántos jugadores respondieron hoy.
  useEffect(() => {
    if (!veSSH) return;
    supabase.rpc('respuestas_dia', { p_fecha: hoyIso() }).then(({ data }) => {
      const f = (data ?? []) as { preparacion: number | null; rpe: number | null; wellness_aplica: boolean; rpe_aplica: boolean }[];
      setRespuestas({ w: f.filter((x) => x.preparacion != null).length, wAplica: f.filter((x) => x.wellness_aplica).length, r: f.filter((x) => x.rpe != null).length, rAplica: f.filter((x) => x.rpe_aplica).length });
    });
  }, [veSSH]);

  async function responder(id: string, estado: 'acepta' | 'no_puede') {
    const { error } = await supabase.rpc('responder_actividad', { p_id: id, p_estado: estado });
    if (error) setError(mensajeError(error)); else cargar();
  }

  if (!perfil) return null;
  const nombre = perfil.nombre.split(' ')[0];
  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <p className="muted small" style={{ margin: '0 0 4px' }}>{perfil.club.nombre} · {perfil.rol.nombre}{perfil.es_admin ? ' · Administrador' : ''}</p>
        <h1 className="display" style={{ fontSize: 40 }}>Hola, {nombre}</h1>
      </div>

      {error && <p className="notice notice-error" role="alert" style={{ margin: 0 }}>{error}</p>}

      <div className="inicio-grid">
      <div className="stack" style={{ gap: 14, minWidth: 0 }}>

      {recibeAvisos(perfil.rol) && <TarjetaAvisos compacta staff={!perfil.rol.es_jugador} />}

      {estado?.wellness_hecho && (
        <Link to="/wellness" className="card" style={{ padding: 16, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 14, boxShadow: 'inset 4px 0 0 #1E9E4A, 0 1px 2px rgba(22,24,29,.06)' }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong style={{ fontSize: 17 }}>Wellness ✓</strong>
            <span className="small muted">Preparación {Number(estado.preparacion).toLocaleString('es-ES', { maximumFractionDigits: 1 })} · tocá para cambiarlo</span>
          </span>
          <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 17, background: '#1E9E4A', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>✓</span>
        </Link>
      )}
      {estado?.rpe_hecho && (
        <Link to="/rpe" className="card" style={{ padding: 16, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 14, boxShadow: 'inset 4px 0 0 #C8162B, 0 1px 2px rgba(22,24,29,.06)' }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong style={{ fontSize: 17 }}>RPE de hoy: {estado.rpe}</strong>
            <span className="small muted">Tocá para cambiarlo</span>
          </span>
          <span aria-hidden="true" style={{ width: 34, height: 34, borderRadius: 17, background: '#1E9E4A', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18 }}>✓</span>
        </Link>
      )}
      {estado?.wellness_toca && !estado.wellness_hecho && (
        <Link to="/wellness" className="card" style={{ padding: 16, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 14, boxShadow: 'inset 4px 0 0 #1E9E4A, 0 1px 2px rgba(22,24,29,.06)' }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong style={{ fontSize: 17 }}>¿Cómo llegas hoy?</strong>
            <span className="small muted">Wellness · 4 preguntas</span>
          </span>
          <span className="btn btn-primary" style={{ pointerEvents: 'none' }}>Responder</span>
        </Link>
      )}
      {estado?.rpe_toca && !estado.rpe_hecho && estado.rpe_disponible && (
        <Link to="/rpe" className="card" style={{ padding: 16, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 14, boxShadow: 'inset 4px 0 0 #C8162B, 0 1px 2px rgba(22,24,29,.06)' }}>
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong style={{ fontSize: 17 }}>¿Qué tan duro fue hoy?</strong>
            <span className="small muted">RPE · del 1 al 10</span>
          </span>
          <span className="btn btn-primary" style={{ pointerEvents: 'none' }}>Responder</span>
        </Link>
      )}
      {estado?.rpe_toca && !estado.rpe_hecho && !estado.rpe_disponible && (
        <div className="row small" style={{ gap: 6, padding: '0 4px' }}>
          <span className="muted">¿Ya terminaste de entrenar?</span>
          <Link to="/rpe?dia=hoy" style={{ color: 'var(--accent)', fontWeight: 600 }}>Cargar el RPE de hoy</Link>
        </div>
      )}
      {estado?.es_jugador && (
        <div className="row small" style={{ gap: 6, padding: '0 4px' }}>
          <span className="muted">¿Te faltó algo de ayer?</span>
          <Link to="/wellness?dia=ayer" style={{ color: 'var(--accent)', fontWeight: 600 }}>Wellness de ayer</Link>
          <span className="muted">·</span>
          <Link to="/rpe?dia=ayer" style={{ color: 'var(--accent)', fontWeight: 600 }}>RPE de ayer</Link>
        </div>
      )}

      {pendientes.map((a) => (
        <div key={a.id} className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10, boxShadow: 'inset 3px 0 0 #E07A1F, 0 1px 2px rgba(22,24,29,.06)' }}>
          <span className="small" style={{ fontWeight: 600, color: 'var(--warn-fg)' }}>Prensa espera tu confirmación</span>
          <span style={{ fontSize: 17, fontWeight: 600 }}>{titulo(a)}</span>
          <span className="small muted">{fechaLarga(a.fecha)} · {a.todo_el_dia ? 'Todo el día' : hora(a.hora_inicio)}{a.lugar ? ` · ${a.lugar}` : ''}</span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button type="button" className="btn" onClick={() => responder(a.id, 'no_puede')}>No puedo</button>
            <button type="button" className="btn btn-dark" onClick={() => responder(a.id, 'acepta')}>Aceptar</button>
          </div>
        </div>
      ))}

      {conCalendario && (
        <section className="stack" style={{ gap: 8 }} aria-label="Hoy">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>Hoy · {fechaLarga(hoyIso())}</h2>
            <Link to="/calendario" className="small" style={{ fontWeight: 600 }}>Ver calendario</Link>
          </div>
          {hoy.length === 0 && <div className="card muted small" style={{ padding: 14 }}>No hay actividades hoy.</div>}
          {hoy.map((a) => (
            <Link key={a.id} to="/calendario" className="card" style={{ padding: 14, textDecoration: 'none', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: TIPOS[a.tipo].fg }}>{a.todo_el_dia ? 'Todo el día' : hora(a.hora_inicio)} · {TIPOS[a.tipo].nombre}{a.lugar ? ` · ${a.lugar}` : ''}</span>
              <span style={{ fontSize: 17, fontWeight: 600 }}>{titulo(a)}</span>
            </Link>
          ))}
        </section>
      )}

      </div>

      <aside className="stack" style={{ gap: 14, minWidth: 0 }}>
        {respuestas && (
          <Link to="/sports-science" className="card" style={{ padding: 16, textDecoration: 'none', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <strong style={{ fontSize: 15 }}>Respuestas de hoy</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {([['Wellness', respuestas.w, respuestas.wAplica], ['RPE', respuestas.r, respuestas.rAplica]] as const).map(([t, n, de]) => (
                <div key={t} style={{ background: 'var(--bg)', borderRadius: 10, padding: '10px 12px' }}>
                  <div className="xs muted">{t}</div>
                  <div className="display" style={{ fontSize: 26 }}>{n}<span className="small muted" style={{ fontFamily: 'inherit' }}> de {de}</span></div>
                </div>
              ))}
            </div>
            <span className="xs" style={{ color: 'var(--accent)', fontWeight: 600 }}>Ver en el Sports Science Hub →</span>
          </Link>
        )}

        {conCalendario && (
          <section className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }} aria-label="Próximos días">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 15 }}>Próximos 7 días</strong>
              <Link to="/calendario" className="xs" style={{ fontWeight: 600 }}>Calendario</Link>
            </div>
            {semana.length === 0 ? <span className="small muted">Nada cargado todavía.</span> : semana.slice(0, 8).map((a) => {
              const d = desdeIso(a.fecha);
              return (
                <div key={a.id} className="row" style={{ gap: 10, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                  <span style={{ width: 44, flex: 'none', textAlign: 'center', background: TIPOS[a.tipo].bg, color: TIPOS[a.tipo].fg, borderRadius: 8, padding: '4px 0' }}>
                    <span className="xs" style={{ display: 'block', fontWeight: 600 }}>{DIAS_CORTOS[diaSemana(d)]}</span>
                    <span style={{ fontWeight: 700 }}>{d.getDate()}</span>
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600, fontSize: 14, overflowWrap: 'anywhere' }}>{titulo(a)}</span>
                    <span className="xs muted">{a.todo_el_dia ? 'Todo el día' : hora(a.hora_inicio)}{a.lugar ? ` · ${a.lugar}` : ''}</span>
                  </span>
                </div>
              );
            })}
            {semana.length > 8 && <Link to="/calendario" className="xs muted">y {semana.length - 8} más…</Link>}
          </section>
        )}

        {permisos && (
          <nav className="card" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }} aria-label="Accesos">
            <strong style={{ fontSize: 15 }}>Accesos</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {([['/calendario', 'Calendario', 'calendario'], ['/workout-builder', perfil.rol.es_jugador ? 'Mi entreno' : 'Workout Builder', 'workout_builder'], ['/sports-science', 'Sports Science Hub', 'sports_science'], ['/usuarios', 'Usuarios', 'usuarios']] as const)
                .filter(([, , m]) => puede(permisos, m))
                .map(([to, t]) => <Link key={to} to={to} className="btn btn-sm" style={{ justifyContent: 'flex-start' }}>{t}</Link>)}
            </div>
          </nav>
        )}

        {!instalada() && (
          <div className="card" style={{ padding: 16 }}>
            <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Instala la app en tu teléfono</h2>
            {esIOS() ? (
              <p className="small" style={{ margin: 0, lineHeight: 1.5 }}>En Safari, toca el botón <strong>Compartir</strong> (el cuadrado con la flecha) y luego <strong>«Añadir a pantalla de inicio»</strong>.</p>
            ) : (
              <p className="small" style={{ margin: 0, lineHeight: 1.5 }}>En Chrome, toca el menú <strong>⋮</strong> y luego <strong>«Instalar app»</strong> o <strong>«Añadir a pantalla de inicio»</strong>.</p>
            )}
          </div>
        )}
      </aside>
      </div>
    </div>
  );
}
