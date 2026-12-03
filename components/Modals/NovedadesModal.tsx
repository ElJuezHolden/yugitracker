import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, Loader2, X } from 'lucide-react';

/*
 * Novedades: las colecciones salidas en los últimos 90 días y las que están por
 * salir, con cuántas de sus versiones tienen ya precio de Cardmarket. Lo escribe
 * cada día el proceso de precios (precios/novedades.json). Sirve para ver de un
 * vistazo si una edición nueva ha llegado bien o tiene huecos (sin expansión en
 * Cardmarket, muchas versiones sin precio…).
 */

interface SetNovedad {
  set: string;
  codigo: string;
  fecha: string;
  cartas: number;
  versiones: number;
  conPrecio: number;
  expansion: number | null;
  deYugipedia: boolean;
}

interface Props {
  onClose: () => void;
}

const DIA_MS = 24 * 60 * 60 * 1000;
const fechaCorta = (d: string) => d.split('-').reverse().join('/');

type Estado = { tipo: 'ok' | 'aviso' | 'espera'; texto: string };

function estadoDe(s: SetNovedad, ahora: number): Estado {
  const dias = (ahora - Date.parse(s.fecha)) / DIA_MS;
  if (dias < 0) {
    if (s.versiones === 0) return { tipo: 'espera', texto: 'Aún sin lista de cartas' };
    return s.expansion == null ? { tipo: 'espera', texto: 'Aún no está en Cardmarket' } : { tipo: 'espera', texto: 'En preventa' };
  }
  if (s.versiones === 0) return { tipo: 'aviso', texto: 'Sin lista de cartas' };
  if (s.expansion == null) return { tipo: dias < 7 ? 'espera' : 'aviso', texto: 'Sin expansión en Cardmarket' };
  const parte = s.conPrecio / s.versiones;
  if (parte < 0.8 && dias >= 7) return { tipo: 'aviso', texto: `${s.versiones - s.conPrecio} versiones sin precio` };
  return { tipo: 'ok', texto: parte >= 0.999 ? 'Todo con precio' : `${s.versiones - s.conPrecio} sin precio aún` };
}

const ICONO = {
  ok: <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />,
  aviso: <AlertTriangle size={14} className="text-amber-400 shrink-0" />,
  espera: <Clock size={14} className="text-sky-400 shrink-0" />,
};

export function NovedadesModal({ onClose }: Props) {
  const [datos, setDatos] = useState<{ sets: SetNovedad[]; actualizado: number } | null | 'error'>(null);
  useEffect(() => {
    let vivo = true;
    fetch(`${import.meta.env.BASE_URL}precios/novedades.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? (r.json() as Promise<{ sets: SetNovedad[]; actualizado: number }>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => vivo && setDatos(d))
      .catch(() => vivo && setDatos('error'));
    return () => {
      vivo = false;
    };
  }, []);

  const [ahora] = useState(() => Date.now());
  const sets = datos && datos !== 'error' ? datos.sets : [];
  const proximos = sets.filter((s) => Date.parse(s.fecha) > ahora).reverse();
  const salidos = sets.filter((s) => Date.parse(s.fecha) <= ahora);
  const avisos = sets.filter((s) => estadoDe(s, ahora).tipo === 'aviso').length;

  const fila = (s: SetNovedad) => {
    const estado = estadoDe(s, ahora);
    const parte = s.versiones ? s.conPrecio / s.versiones : 0;
    return (
      <div key={`${s.codigo}|${s.set}`} className="flex items-center gap-3 p-2.5 rounded-xl bg-bg-panel border border-border-base">
        <div className="w-20 shrink-0 text-xs text-muted text-center">
          <div className="font-mono text-main font-bold">{s.codigo || '—'}</div>
          {fechaCorta(s.fecha)}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-main truncate" title={s.set}>
            {s.set}
          </div>
          <div className="flex items-center gap-2 mt-1">
            <div className="h-1.5 flex-1 max-w-[220px] rounded-full bg-main/10 overflow-hidden">
              <div className={`h-full ${estado.tipo === 'aviso' ? 'bg-amber-400' : 'bg-emerald-400'}`} style={{ width: `${Math.round(parte * 100)}%` }} />
            </div>
            <span className="text-[11px] text-muted whitespace-nowrap">
              {s.conPrecio}/{s.versiones} versiones con precio · {s.cartas} cartas
            </span>
          </div>
          {s.deYugipedia && <div className="text-[10px] text-muted mt-0.5">Lista sacada de Yugipedia: la base de datos de cartas aún no la tiene.</div>}
        </div>
        <div className="flex items-center gap-1.5 text-xs text-main/80 shrink-0 w-44 justify-end text-right">
          {ICONO[estado.tipo]}
          {estado.texto}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[115] flex items-start sm:items-center justify-center bg-black/80 p-2 sm:p-4" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-novedades"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-bg-surface border border-border-base rounded-2xl shadow-2xl flex flex-col max-h-[calc(100dvh-1rem)] sm:max-h-[90vh]"
      >
        <div className="p-4 border-b border-border-base flex items-start justify-between gap-3 shrink-0 bg-bg-panel rounded-t-2xl">
          <div>
            <h3 id="titulo-novedades" className="font-bold text-lg text-main flex items-center gap-2">
              <CalendarClock size={18} className="text-primary" /> Novedades
            </h3>
            <p className="text-xs text-muted">Ediciones de los últimos 90 días y las que están por salir, y cómo han llegado sus precios. Se revisa cada día.</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="p-1 hover:bg-main/10 rounded text-main/70 hover:text-main shrink-0">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4 custom-scrollbar">
          {datos === null ? (
            <div className="flex items-center justify-center gap-2 text-muted text-sm py-10">
              <Loader2 size={16} className="animate-spin" /> Cargando…
            </div>
          ) : datos === 'error' ? (
            <div className="text-center text-muted text-sm py-10">Aún no hay informe de novedades: se genera con la actualización diaria de precios.</div>
          ) : (
            <>
              {proximos.length > 0 && (
                <section className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-muted">Próximamente</h4>
                  {proximos.map(fila)}
                </section>
              )}
              <section className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted">Salidas en los últimos 90 días</h4>
                {salidos.length ? salidos.map(fila) : <div className="text-sm text-muted">Ninguna.</div>}
              </section>
            </>
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-border-base bg-bg-panel rounded-b-2xl text-xs text-muted shrink-0">
          {datos && datos !== 'error'
            ? avisos
              ? `${avisos} ${avisos === 1 ? 'edición con huecos' : 'ediciones con huecos'}: dímelo y lo miramos.`
              : 'Todas las ediciones recientes han llegado bien.'
            : ' '}
        </div>
      </motion.div>
    </div>
  );
}
