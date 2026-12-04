// «Importar plan» (solo el dueño de la plataforma): Mariano arma el plan hablando con Claude en su proyecto
// «Planificación», Claude lo escribe en este formato de texto, y acá se pega y se convierte en un programa
// (borrador) que se revisa en el editor antes de guardarlo y asignarlo. Sin API: costo cero.
import { nuevoId, normalizar, type Ejercicio, type Item, type Serie } from './workout';
import { claveDia } from './programas';
import type { Programa } from './programas';

export const EJEMPLO = `PROGRAMA: Rugby · 3 días · Juan Pérez
SEMANAS: 2
DESCRIPCIÓN: Fuerza de base con foco en cadera

SEMANA 1
LUNES
# Activación
- Dead Bug | 2x8 c/l
- Bodyweight Glute Bridge | 2x10
# Bloque principal
- Barbell Back Squat | 4x5 @ 80 | descanso 120
- Barbell Bench Press | 3x8/6/4 @ 60/65/70 | descanso 120 | tempo 3-1-X
- Plank | 3x30 seg
- Nota: Hoy priorizar la técnica
MIÉRCOLES
# Bloque principal
- Barbell Romanian Deadlift | 3x8 @ 70
- Pull Up | 3x6

SEMANA 2
LUNES
# Bloque principal
- Barbell Back Squat | 4x5 @ 82,5 | descanso 120`;

export function instrucciones(biblioteca: Ejercicio[]): string {
  const nombres = [...new Set(biblioteca.filter((e) => !e.eliminado_en).map((e) => e.nombre.trim()))].sort((a, b) => a.localeCompare(b));
  return `INSTRUCCIONES PARA ARMAR PLANES QUE SE IMPORTAN EN SPORTS PERFORMANCE

Cuando terminemos de armar un plan, escribilo SOLO en este formato, dentro de un bloque de código, para que yo lo copie y lo pegue en la app (Workout Builder → Programas → Importar plan).

Reglas del formato:
- Cabecera: PROGRAMA: nombre · SEMANAS: cantidad · DESCRIPCIÓN: una línea (opcional).
- Cada semana empieza con «SEMANA n». Cada día con el nombre del día: LUNES, MARTES, MIÉRCOLES, JUEVES, VIERNES, SÁBADO o DOMINGO.
- «# Título» abre un bloque (Activación, Bloque principal, Accesorios…).
- Cada ejercicio es una línea que empieza con «- »: nombre | series x reps @ kg | descanso segundos | tempo exc-pausa-con
  · Series x reps: «3x8», «3x8-10», «3x8/6/4» (una por serie), «3x30 seg» (segundos), «3x8 c/l» (cada lado).
  · Kg: «@ 80» (igual en todas) o «@ 60/65/70» (una por serie). Sin «@», sin carga. Decimales con coma: 82,5.
  · Descanso en segundos: «descanso 90». Tempo opcional: «tempo 3-1-X».
- «- Nota: texto» deja un recordatorio para el jugador.
- Escribí cada semana completa (aunque repita ejercicios), con los kilos y el volumen de esa semana.
- Usá SOLO nombres de ejercicios de mi biblioteca, escritos exactamente como en la lista de abajo. Si hace falta uno que no está, avisame antes.

Ejemplo:
${EJEMPLO}

MI BIBLIOTECA DE EJERCICIOS (${nombres.length}):
${nombres.join('\n')}
`;
}

const DIAS: Record<string, number> = { lunes: 0, martes: 1, miercoles: 2, jueves: 3, viernes: 4, sabado: 5, domingo: 6 };
const num = (t: string) => { const n = Number(t.trim().replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

export type Resultado = { programa: Programa; ejercicios: number; sesiones: number; sinBiblioteca: string[]; parecidos: [string, string][] };

// Busca el ejercicio en la biblioteca: igual (sin tildes ni signos) o, si no, el más parecido por palabras.
function buscar(nombre: string, bib: Ejercicio[]): { e: Ejercicio | null; exacto: boolean } {
  const n = normalizar(nombre);
  const igual = bib.find((e) => normalizar(e.nombre) === n);
  if (igual) return { e: igual, exacto: true };
  const pal = new Set(n.split(' '));
  let mejor: Ejercicio | null = null; let puntos = 0;
  for (const e of bib) {
    const p2 = new Set(normalizar(e.nombre).split(' '));
    const comun = [...pal].filter((x) => p2.has(x)).length;
    const j = comun / new Set([...pal, ...p2]).size;
    if (j > puntos) { puntos = j; mejor = e; }
  }
  return puntos >= 0.75 ? { e: mejor, exacto: false } : { e: null, exacto: false };
}

export function importarPlan(texto: string, bibliotecaTodo: Ejercicio[]): Resultado {
  const bib = bibliotecaTodo.filter((e) => !e.eliminado_en);
  const lineas = texto.replace(/```[a-z]*/gi, '').split(/\r?\n/);
  let nombre = ''; let descripcion = ''; let semanasDecl = 0;
  let semana = 0; let dia = -1; let bloque = 'Bloque principal';
  const dias: Record<string, Item[]> = {};
  const sinBiblioteca = new Set<string>(); const parecidos = new Map<string, string>();
  let ejercicios = 0;
  const error = (i: number, msg: string) => new Error(`Línea ${i + 1}: ${msg}\n«${lineas[i].trim()}»`);
  const empujar = (i: number, it: Item) => {
    if (semana < 1) throw error(i, 'falta «SEMANA 1» antes.');
    if (dia < 0) throw error(i, 'falta el día (LUNES, MARTES…) antes.');
    const k = claveDia(semana, dia);
    (dias[k] ??= []).push(it);
  };
  lineas.forEach((crudo, i) => {
    const l = crudo.trim();
    if (!l) return;
    const sin = normalizar(l);
    let m: RegExpExecArray | null;
    if ((m = /^programa\s*:\s*(.+)$/i.exec(l))) { nombre = m[1].trim(); return; }
    if ((m = /^descripci[oó]n\s*:\s*(.+)$/i.exec(l))) { descripcion = m[1].trim(); return; }
    if ((m = /^semanas\s*:\s*(\d+)/i.exec(l))) { semanasDecl = Number(m[1]); return; }
    if ((m = /^semana\s+(\d+)\s*:?$/.exec(sin))) { semana = Number(m[1]); dia = -1; bloque = 'Bloque principal'; if (semana < 1 || semana > 16) throw error(i, 'un programa puede tener hasta 16 semanas.'); return; }
    if (sin in DIAS && !l.startsWith('-')) { dia = DIAS[sin]; bloque = 'Bloque principal'; return; }
    if (l.startsWith('#')) {
      bloque = l.replace(/^#+/, '').trim().slice(0, 120) || 'Bloque principal';
      empujar(i, { id: nuevoId(), tipo: 'break', bloque, ejercicio_id: null, nombre: bloque, series: 0, reps: '', cada_lado: false, con_carga: false, detalle: [], descanso_seg: null, nota: '', origen_id: null, modificado: false, config: {} });
      return;
    }
    if (!/^[-•*]/.test(l)) throw error(i, 'no entiendo esta línea. Los ejercicios empiezan con «- ».');
    const cuerpo = l.replace(/^[-•*]\s*/, '');
    if ((m = /^nota\s*:\s*(.+)$/i.exec(cuerpo))) {
      empujar(i, { id: nuevoId(), tipo: 'nota', bloque, ejercicio_id: null, nombre: m[1].trim().slice(0, 500), series: 0, reps: '', cada_lado: false, con_carga: false, detalle: [], descanso_seg: null, nota: '', origen_id: null, modificado: false, config: {} });
      return;
    }
    const partes = cuerpo.split('|').map((x) => x.trim());
    const nombreEj = partes[0];
    if (!nombreEj) throw error(i, 'falta el nombre del ejercicio.');
    const spec = partes[1] ?? '';
    // Series x reps [@ kg]
    const [srTxt, kgTxt] = spec.split('@').map((x) => x.trim());
    const sr = /^(\d{1,2})\s*[x×]\s*(.+)$/i.exec(srTxt ?? '');
    if (!sr) throw error(i, 'faltan las series y repeticiones (por ejemplo «3x8»).');
    const series = Number(sr[1]);
    if (series < 1 || series > 20) throw error(i, 'series fuera de rango.');
    let resto = sr[2].trim();
    const cadaLado = /\b(c\/l|cada lado|x lado|por lado)\b/i.test(resto);
    resto = resto.replace(/\b(c\/l|cada lado|x lado|por lado)\b/ig, '').trim();
    const seg = /\b(seg|segundos|s)\s*$/i.test(resto) || /"$/.test(resto);
    resto = resto.replace(/\s*(seg|segundos|s|")\s*$/i, '').trim();
    const repsLista = resto.includes('/') ? resto.split('/').map((x) => x.trim()) : Array(series).fill(resto);
    if (repsLista.length !== series) throw error(i, `pusiste ${series} series pero ${repsLista.length} valores de reps.`);
    if (repsLista.some((r) => !/^\d{1,3}(-\d{1,3})?$/.test(r))) throw error(i, 'las reps tienen que ser números (8, 8-10 o 8/6/4).');
    let kgLista: (number | null)[] = Array(series).fill(null);
    if (kgTxt) {
      const ks = kgTxt.replace(/kg/i, '').trim().split('/').map(num);
      if (ks.some((k) => Number.isNaN(k) || k < 0 || k > 1000)) throw error(i, 'los kilos tienen que ser números (80 u 60/65/70).');
      if (ks.length !== 1 && ks.length !== series) throw error(i, `pusiste ${series} series pero ${ks.length} valores de kg.`);
      kgLista = ks.length === 1 ? Array(series).fill(ks[0]) : ks;
    }
    let descanso: number | null = null; let tempo = '';
    for (const p of partes.slice(2)) {
      if ((m = /^descanso\s*(\d{1,4})\s*(s|seg|")?$/i.exec(p))) descanso = Number(m[1]);
      else if ((m = /^descanso\s*(\d{1,2})\s*(min|')$/i.exec(p))) descanso = Number(m[1]) * 60;
      else if ((m = /^tempo\s*([0-9X]{1,2}-[0-9X]{1,2}-[0-9X]{1,2})$/i.exec(p))) tempo = m[1].toUpperCase();
      else if (p) throw error(i, `no entiendo «${p}». Usá «descanso 90» o «tempo 3-1-X».`);
    }
    const { e, exacto } = buscar(nombreEj, bib);
    if (!e) sinBiblioteca.add(nombreEj);
    else if (!exacto) parecidos.set(nombreEj, e.nombre);
    const detalle: Serie[] = repsLista.map((r, k) => ({ reps: r, kg: kgLista[k], ...(tempo ? { tempo } : {}) }));
    empujar(i, {
      id: nuevoId(), tipo: 'ejercicio', bloque, ejercicio_id: e?.id ?? null, nombre: e?.nombre ?? nombreEj.slice(0, 120), series, reps: repsLista[0],
      cada_lado: cadaLado, con_carga: kgLista.some((k) => k != null), detalle, descanso_seg: descanso, nota: '', origen_id: null, modificado: false,
      config: seg ? { unidad: 'seg' } : {},
    });
    ejercicios++;
  });
  if (!ejercicios) throw new Error('No encontré ningún ejercicio. Pegá el plan completo, con «SEMANA 1», el día y las líneas con «- ».');
  const maxSemana = Math.max(...Object.keys(dias).map((k) => Number(k.split('-')[0])));
  const semanas = Math.min(16, Math.max(semanasDecl, maxSemana));
  return {
    programa: { id: '', nombre: (nombre || 'Plan importado').slice(0, 120), descripcion: descripcion.slice(0, 500), semanas, dias },
    ejercicios, sesiones: Object.keys(dias).length, sinBiblioteca: [...sinBiblioteca], parecidos: [...parecidos.entries()],
  };
}
