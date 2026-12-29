import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownAZ, X } from 'lucide-react';
import type { Card, CardSort, ViewMode } from '../types';
import { compareNames, getTypeWeight, normalizeStr } from '../utils';

/*
 * Índice de letras de una carpeta: por apartados (Monstruos, Magias, Trampas,
 * Fusión…) y, en cada uno, las iniciales que hay. Sale de la lista tal como se
 * ve, ya filtrada y ordenada, así que solo tiene lo que hay en pantalla:
 *
 *   - Por tipo (o tipo y nivel): un apartado por tipo, en el orden de la lista.
 *   - Por rareza: un apartado por rareza.
 *   - Por nombre: un solo apartado, de la A a la Z.
 *   - En los demás órdenes las cartas de una letra no van juntas: cada
 *     pulsación lleva a la siguiente.
 *
 * El nombre es el que se enseña (español o inglés, según la cabecera).
 */

const TIPOS: Record<number, string> = {
  1: 'Monstruos',
  2: 'Magias',
  3: 'Trampas',
  4: 'Sincronía',
  5: 'Ritual',
  6: 'Fusión',
  7: 'Xyz',
  8: 'Enlace',
  9: 'Fichas',
};

export interface Letra {
  clave: string;
  letra: string;
  cartas: number;
  /** Posición en la lista de la primera carta de cada tanda seguida con esa letra. */
  saltos: number[];
}
export interface Apartado {
  id: string;
  nombre: string;
  cartas: number;
  primera: number;
  letras: Letra[];
}

/** Inicial de un nombre: A-Z, o "#" si empieza por un número o un signo. */
export const inicial = (nombre: string) => {
  const l = normalizeStr(nombre.trim()).charAt(0).toUpperCase();
  return l >= 'A' && l <= 'Z' ? l : '#';
};

export function indiceDe(cartas: Card[], orden: CardSort, nombre: (c: Card) => string): { apartados: Apartado[]; claves: string[] } {
  const porId = new Map<string, Apartado>();
  const letras = new Map<string, Letra>();
  const claves: string[] = [];
  cartas.forEach((c, i) => {
    const peso = getTypeWeight(c.type);
    const id = orden === 'name' ? 'todas' : orden === 'rarity' ? c.rarity : String(peso);
    let a = porId.get(id);
    if (!a) {
      a = { id, nombre: orden === 'name' ? 'Todas' : orden === 'rarity' ? c.rarity : (TIPOS[peso] ?? 'Otras'), cartas: 0, primera: i, letras: [] };
      porId.set(id, a);
    }
    a.cartas++;
    const l = inicial(nombre(c));
    const clave = `${id}|${l}`;
    let e = letras.get(clave);
    if (!e) {
      e = { clave, letra: l, cartas: 0, saltos: [] };
      letras.set(clave, e);
      a.letras.push(e);
    }
    e.cartas++;
    if (claves[i - 1] !== clave) e.saltos.push(i);
    claves.push(clave);
  });
  const apartados = [...porId.values()];
  // En el orden en que salen (Z→A si la lista va al revés); si no van seguidas, alfabético.
  for (const a of apartados) if (a.letras.some((l) => l.saltos.length > 1)) a.letras.sort((x, y) => compareNames(x.letra, y.letra));
  // Sin orden por tipo, los apartados salen según aparecen: mejor siempre Monstruos, Magias, Trampas…
  if (orden === 'price' || orden === 'set' || orden === 'manual') apartados.sort((a, b) => Number(a.id) - Number(b.id));
  return { apartados, claves };
}

// --- Ir a una carta y saber cuál se ve ----------------------------------------

/** Borde de abajo de lo que va fijo arriba (cabecera y, si está abierto, el panel de filtros). */
function bordeFijo() {
  const cabecera = document.querySelector('header')?.getBoundingClientRect().bottom ?? 70;
  const filtros = document.querySelector('[data-panel-filtros]')?.getBoundingClientRect();
  // Si el panel llena la ventana (móvil), no se puede dejar la carta debajo: cuenta solo la cabecera.
  const tapa = filtros && filtros.top <= cabecera + 4 && filtros.bottom < window.innerHeight * 0.8;
  return Math.max(cabecera, tapa ? filtros.bottom : 0) + 12;
}
const deCarta = (uid: string) => document.querySelector<HTMLElement>(`main [data-uid="${CSS.escape(uid)}"]`);
const mesa = () => {
  const el = document.querySelector<HTMLElement>('main [data-mesa-paso]');
  const paso = Number(el?.dataset.mesaPaso);
  return el && paso ? { el, paso, columnas: Number(el.dataset.mesaColumnas) || 1 } : null;
};

function destello(uid: string) {
  const el = deCarta(uid);
  if (!el) return;
  el.classList.remove('destello-indice');
  void el.offsetWidth; // Reinicia la animación si se pulsa la misma otra vez.
  el.classList.add('destello-indice');
  setTimeout(() => el.classList.remove('destello-indice'), 1500);
}

/** Anula el salto en marcha: con otro clic, o si se mueve la página a mano. */
let cancelar: (() => void) | null = null;

/** Lleva la carta arriba. Lo de alrededor mide lo suyo al pintarse (content-visibility): se corrige hasta que se queda quieta. */
function irA(uid: string, indice: number, vista: ViewMode, alAcabar: () => void) {
  cancelar?.();
  let marco = 0;
  let quietos = 0;
  let intentos = 0;
  const parar = () => {
    cancelAnimationFrame(marco);
    window.removeEventListener('wheel', parar);
    window.removeEventListener('touchmove', parar);
    cancelar = null;
    alAcabar();
  };
  cancelar = parar;
  window.addEventListener('wheel', parar, { passive: true });
  window.addEventListener('touchmove', parar, { passive: true });
  const mover = () => {
    const m = vista === 'display' ? mesa() : null;
    const arriba = m ? m.el.getBoundingClientRect().top + Math.floor(indice / m.columnas) * m.paso : deCarta(uid)?.getBoundingClientRect().top;
    const antes = window.scrollY;
    if (arriba != null) window.scrollBy({ top: Math.round(arriba - bordeFijo()), behavior: 'instant' });
    quietos = Math.abs(window.scrollY - antes) < 2 ? quietos + 1 : 0;
    if (quietos < 3 && ++intentos < 20) marco = requestAnimationFrame(mover);
    else {
      parar();
      destello(uid);
    }
  };
  mover();
}

/** Posición de la primera carta que se ve. */
function primeraVisible(cartas: Card[], vista: ViewMode): number {
  const borde = bordeFijo() + 4;
  if (vista === 'display') {
    const m = mesa();
    if (!m) return 0;
    return Math.min(cartas.length - 1, Math.max(0, Math.floor((borde - m.el.getBoundingClientRect().top) / m.paso)) * m.columnas);
  }
  const fichas = document.querySelectorAll<HTMLElement>(vista === 'list' ? 'main .fila-carta' : 'main .ficha-carta');
  let a = 0;
  let b = Math.min(fichas.length, cartas.length) - 1;
  while (a < b) {
    const medio = (a + b) >> 1;
    if (fichas[medio]!.getBoundingClientRect().bottom > borde) b = medio;
    else a = medio + 1;
  }
  return Math.max(0, a);
}

// --- El panel -------------------------------------------------------------------

const CLAVE_OCULTO = 'yugi-tracker-indice-oculto';
const leerOculto = () => {
  try {
    return localStorage.getItem(CLAVE_OCULTO) === '1';
  } catch {
    return false;
  }
};

interface Props {
  /** Las cartas que se ven, ya filtradas y ordenadas. */
  cartas: Card[];
  orden: CardSort;
  vista: ViewMode;
  nombre: (c: Card) => string;
  /** En el álbum no hay scroll: qué carta es la primera a la vista y cómo ir a otra. */
  primeraAlbum: number;
  irEnAlbum: (indice: number) => void;
  /** Con la barra de selección abajo, el botón flotante sube. */
  seleccionando: boolean;
}

export function IndiceLetras({ cartas, orden, vista, nombre, primeraAlbum, irEnAlbum, seleccionando }: Props) {
  const { apartados, claves } = useMemo(() => indiceDe(cartas, orden, nombre), [cartas, orden, nombre]);
  const [oculto, setOculto] = useState(leerOculto);
  const [abierto, setAbierto] = useState(false);
  const [primera, setPrimera] = useState(0);
  /** La letra pulsada se queda marcada hasta que se mueve la página (al final de la lista no llega arriba). */
  const [pulsada, setPulsada] = useState<string | null>(null);
  const hastaCuando = useRef(0);
  const ultimo = useRef<{ clave: string; n: number }>({ clave: '', n: 0 });
  const panel = useRef<HTMLDivElement>(null);

  // El alto del panel, hasta el borde de la ventana: arriba del todo empieza más abajo, tras el resumen de la carpeta.
  useEffect(() => {
    const ajustar = () => {
      const p = panel.current;
      if (p) p.style.maxHeight = `${Math.max(160, Math.round(window.innerHeight - p.getBoundingClientRect().top - 14))}px`;
    };
    ajustar();
    window.addEventListener('scroll', ajustar, { passive: true });
    window.addEventListener('resize', ajustar);
    return () => {
      window.removeEventListener('scroll', ajustar);
      window.removeEventListener('resize', ajustar);
    };
  }, [oculto, cartas]);
  useEffect(() => () => cancelar?.(), [cartas, vista]);

  useEffect(() => {
    setPulsada(null);
    ultimo.current = { clave: '', n: 0 };
    if (vista === 'album') return;
    let marco = 0;
    const mirar = () => {
      marco = 0;
      setPrimera(primeraVisible(cartas, vista));
    };
    const pedir = () => {
      if (performance.now() > hastaCuando.current) setPulsada(null);
      if (!marco) marco = requestAnimationFrame(mirar);
    };
    mirar();
    window.addEventListener('scroll', pedir, { passive: true });
    window.addEventListener('resize', pedir);
    return () => {
      if (marco) cancelAnimationFrame(marco);
      window.removeEventListener('scroll', pedir);
      window.removeEventListener('resize', pedir);
    };
  }, [cartas, vista]);
  useEffect(() => {
    if (performance.now() > hastaCuando.current) setPulsada(null);
  }, [primeraAlbum]);
  // Al abrirlo en el móvil se vuelve a mirar: al girar la pantalla las cartas se recolocan sin que haya scroll.
  useEffect(() => {
    if (abierto && vista !== 'album') setPrimera(primeraVisible(cartas, vista));
  }, [abierto, cartas, vista]);

  const actual = pulsada ?? claves[vista === 'album' ? primeraAlbum : primera] ?? null;

  // Si el índice no cabe entero, la letra actual se mantiene a la vista dentro de él.
  useEffect(() => {
    const p = panel.current;
    const b = p?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!p || !b) return;
    const rp = p.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    if (rb.top < rp.top + 36) p.scrollTop -= rp.top + 36 - rb.top;
    else if (rb.bottom > rp.bottom - 8) p.scrollTop += rb.bottom - rp.bottom + 8;
  }, [actual, abierto, oculto]);

  const saltar = (clave: string, indice: number) => {
    hastaCuando.current = vista === 'album' ? performance.now() + 1500 : Infinity;
    setPulsada(clave);
    if (vista === 'album') {
      irEnAlbum(indice);
      setTimeout(() => destello(cartas[indice]!.uid), 1000);
    } else irA(cartas[indice]!.uid, indice, vista, () => (hastaCuando.current = performance.now() + 150));
  };
  const pulsar = (l: Letra) => {
    const n = ultimo.current.clave === l.clave ? (ultimo.current.n + 1) % l.saltos.length : 0;
    ultimo.current = { clave: l.clave, n };
    saltar(l.clave, l.saltos[n]!);
    if (l.saltos.length === 1) setAbierto(false);
  };

  const guardarOculto = (v: boolean) => {
    setOculto(v);
    try {
      localStorage.setItem(CLAVE_OCULTO, v ? '1' : '0');
    } catch {
      // Sin almacenamiento: solo para esta visita.
    }
  };

  const variasTandas = apartados.some((a) => a.letras.some((l) => l.saltos.length > 1));

  const contenido = (alCerrar: () => void) => (
    <>
      <div className="sticky top-0 z-10 bg-bg-surface flex items-center justify-between pl-1 pb-1">
        <span className="text-[11px] font-bold uppercase tracking-wider text-muted">Ir a…</span>
        <button type="button" onClick={alCerrar} className="p-1.5 -mr-1 rounded text-muted hover:text-main hover:bg-main/10" title="Ocultar el índice" aria-label="Ocultar el índice">
          <X size={13} />
        </button>
      </div>
      {apartados.map((a) => {
        const aqui = actual?.startsWith(`${a.id}|`);
        return (
          <section key={a.id} className="mb-2.5" aria-label={a.nombre}>
            <button
              type="button"
              onClick={() => saltar(claves[a.primera]!, a.primera)}
              className={`w-full flex items-baseline justify-between gap-1 px-1 py-0.5 rounded text-left text-xs font-bold hover:text-primary ${aqui ? 'text-primary' : 'text-main'}`}
              title={`${a.nombre}: ${a.cartas} ${a.cartas === 1 ? 'carta' : 'cartas'}`}
            >
              <span className="truncate">{a.nombre}</span>
              <span className="text-[10px] font-medium text-muted">{a.cartas}</span>
            </button>
            <div className="grid grid-cols-6 lg:grid-cols-4 gap-0.5">
              {a.letras.map((l) => (
                <button
                  key={l.clave}
                  type="button"
                  onClick={() => pulsar(l)}
                  aria-current={l.clave === actual}
                  aria-label={`${a.nombre}, ${l.letra === '#' ? 'números y signos' : l.letra}`}
                  title={`${l.letra === '#' ? 'Números y signos' : l.letra}: ${l.cartas} ${l.cartas === 1 ? 'carta' : 'cartas'}${l.saltos.length > 1 ? ' (pulsa otra vez para la siguiente)' : ''}`}
                  className={`h-9 lg:h-6 rounded text-sm lg:text-xs font-semibold transition-colors ${l.clave === actual ? 'bg-primary text-black' : 'text-main/75 hover:bg-main/10 hover:text-main'}`}
                >
                  {l.letra}
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {variasTandas && <p className="px-1 text-[10px] leading-snug text-muted">Con este orden las letras no van seguidas: pulsa otra vez para ir a la siguiente.</p>}
    </>
  );

  return (
    <>
      {/*
        Pantalla grande: a la izquierda, pegado bajo la cabecera. Si la ventana es más
        ancha que el contenido, se sale al margen y no le quita sitio a las cartas.
      */}
      {!oculto && (
        <aside className="hidden lg:block w-[124px] shrink-0 min-[1880px]:-ml-[140px]" aria-label="Índice por letras">
          <div
            ref={panel}
            className="custom-scrollbar sticky top-[calc(var(--alto-cabecera)+12px)] max-h-[60dvh] overflow-y-auto overscroll-contain rounded-xl border border-border-base bg-bg-surface px-2 pb-1 pt-1.5"
          >
            {contenido(() => guardarOculto(true))}
          </div>
        </aside>
      )}
      {/* En el móvil (o si se ha ocultado), un botón flotante. */}
      <div className={`fixed right-4 z-[88] ${oculto ? '' : 'lg:hidden'} ${seleccionando ? 'bottom-24' : 'bottom-5'}`}>
        {abierto && (
          <>
            <div className="fixed inset-0" onClick={() => setAbierto(false)} />
            <div className="custom-scrollbar absolute bottom-full right-0 mb-2 w-64 lg:w-40 max-h-[60dvh] overflow-y-auto overscroll-contain rounded-xl border border-border-base bg-bg-surface px-2 pb-1 pt-1.5 shadow-2xl">
              {contenido(() => setAbierto(false))}
            </div>
          </>
        )}
        <button
          type="button"
          onClick={() => {
            // En pantalla grande vuelve el panel fijo.
            if (window.matchMedia('(min-width: 1024px)').matches) guardarOculto(false);
            else setAbierto((v) => !v);
          }}
          aria-expanded={abierto}
          title="Índice por letras"
          aria-label="Índice por letras"
          className="relative flex items-center justify-center w-11 h-11 rounded-full bg-bg-panel border border-border-base text-primary shadow-2xl hover:border-primary/60"
        >
          <ArrowDownAZ size={20} />
        </button>
      </div>
    </>
  );
}
