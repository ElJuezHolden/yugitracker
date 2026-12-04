import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Check, Eye, EyeOff, FolderSearch, Layers, Loader2, Plus, Search, Sparkles, Target, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { ApiCard, Card } from '../../types';
import { ID_ALL, analyzeCardType, generateId, normalizeStr } from '../../utils';
import { EXTRA_ID_MIN } from '../../services/cardService';
import { arquetiposSugeridos, cartasDeArquetipo, esReciente, listaArquetipos, type CartaArquetipo } from '../../services/arquetipos';
import { displayName, useNameMode, useSpanishNames } from '../useCardName';

/*
 * Arquetipos de las carpetas. Una carpeta dedicada a un arquetipo (Red-Eyes…)
 * lo sigue, y aquí se ve qué cartas suyas tienes en ella, cuáles tienes en otra
 * carpeta y cuáles te faltan. Las cartas del arquetipo que salgan después de
 * empezar a seguirlo aparecen marcadas como nuevas.
 *
 * La web propone el arquetipo si la mayoría de la carpeta es de uno (ver
 * arquetiposSugeridos); se acepta o se descarta, y también se puede elegir a mano.
 */

interface Props {
  onClose: () => void;
  /** Añadir una carta a la carpeta (abre su ficha con la carpeta elegida). */
  onAddCard: (carta: ApiCard, carpetaId: string) => void;
  /** Abrir una copia que ya tienes. */
  onOpenCard: (card: Card) => void;
}

/*
 * Solo cuenta la carpeta elegida: si la carta está en otra carpeta, en esta
 * falta igual (antes salía "En «otra carpeta»" y no contaba como que faltaba).
 */
type Estado = 'aqui' | 'wanted' | 'falta';

/*
 * Otras carpetas en las que mirar si ya tienes la carta: solo informa (una
 * etiqueta en la ficha) y no cambia nada de la carpeta que se revisa, que sigue
 * contando solo lo suyo. Se guarda, por carpeta revisada, en este navegador.
 */
const CLAVE_OTRAS = 'yugi-arquetipos-otras-carpetas';
const leerOtras = (): Record<string, string[]> => {
  try {
    return JSON.parse(localStorage.getItem(CLAVE_OTRAS) ?? '{}') ?? {};
  } catch {
    return {};
  }
};

const hoy = () => new Date().toISOString().slice(0, 10);
const fechaCorta = (d: string) => d.split('-').reverse().join('/');

export function ArquetiposModal({ onClose, onAddCard, onOpenCard }: Props) {
  const { state, dispatch, toast } = useStore();
  const nombresEs = useSpanishNames();
  const modoNombres = useNameMode();

  const carpetas = useMemo(() => state.db.folders.filter((f) => f.id !== ID_ALL), [state.db.folders]);
  const [carpetaId, setCarpetaId] = useState<string>(() => {
    const activa = state.ui.activeFolderId;
    if (activa && activa !== ID_ALL) return activa;
    return (carpetas.find((f) => f.arquetipos?.length) ?? carpetas[0])?.id ?? '';
  });
  const carpeta = carpetas.find((f) => f.id === carpetaId);
  /** Las que siguen algún arquetipo, primero; luego las demás (en su orden de siempre). */
  const conArquetipos = useMemo(() => carpetas.filter((f) => f.arquetipos?.length), [carpetas]);
  const carpetasOrdenadas = useMemo(() => [...conArquetipos, ...carpetas.filter((f) => !f.arquetipos?.length)], [carpetas, conArquetipos]);
  const listaRef = useRef<HTMLDivElement>(null);
  const seguidos = useMemo(() => carpeta?.arquetipos ?? [], [carpeta]);

  /*
   * Arquetipos que se están viendo: uno o varios a la vez (una carpeta de
   * Peluchanimales sigue Fluffal, Edge Imp y Frightfur, y se quieren ver juntos).
   * `null` = todos los que sigue la carpeta; si se quitan todos, también.
   */
  const [elegidos, setElegidos] = useState<string[] | null>(null);
  const activos = useMemo(() => {
    const e = (elegidos ?? seguidos).filter((a) => seguidos.includes(a));
    return e.length ? e : seguidos;
  }, [elegidos, seguidos]);
  const alternar = (a: string) =>
    setElegidos((prev) => {
      const base = (prev ?? seguidos).filter((x) => seguidos.includes(x));
      return base.includes(a) ? base.filter((x) => x !== a) : [...base, a];
    });
  /** Para los textos: "Fluffal" o "Fluffal + Edge Imp". */
  const arquetipo = activos.length ? activos.join(' + ') : null;

  // --- Sugerencias: el arquetipo de la mayoría de la carpeta ---
  const idsCarpeta = useMemo(
    () => state.db.cards.filter((c) => c.folderId === carpetaId && !c.personalizado && c.apiId < EXTRA_ID_MIN).map((c) => c.apiId),
    [state.db.cards, carpetaId],
  );
  const [sugeridos, setSugeridos] = useState<{ carpeta: string; lista: { arquetipo: string; cartas: number }[] } | null>(null);
  useEffect(() => {
    if (!carpetaId || idsCarpeta.length === 0) return;
    let vivo = true;
    arquetiposSugeridos(idsCarpeta)
      .then((lista) => vivo && setSugeridos({ carpeta: carpetaId, lista }))
      .catch(() => vivo && setSugeridos({ carpeta: carpetaId, lista: [] }));
    return () => {
      vivo = false;
    };
  }, [carpetaId, idsCarpeta]);
  const propuestas = (sugeridos?.carpeta === carpetaId ? sugeridos.lista : []).filter(
    (s) => !seguidos.includes(s.arquetipo) && !(carpeta?.arquetiposDescartados ?? []).includes(s.arquetipo),
  );

  // --- Elegir a mano ---
  const [todos, setTodos] = useState<string[] | null>(null);
  const [buscando, setBuscando] = useState('');
  useEffect(() => {
    listaArquetipos().then(setTodos, () => setTodos([]));
  }, []);
  const coincidencias = useMemo(() => {
    const q = normalizeStr(buscando.trim());
    if (!q || !todos) return [];
    // Las que empiezan por lo escrito, primero ("Reactor" antes que "Ancient Gear Reactor…").
    return todos
      .filter((a) => normalizeStr(a).includes(q) && !seguidos.includes(a))
      .sort((a, b) => Number(!normalizeStr(a).startsWith(q)) - Number(!normalizeStr(b).startsWith(q)))
      .slice(0, 8);
  }, [buscando, todos, seguidos]);
  /** Lo escrito tal cual, si no está en ninguna lista: se busca igual en Yugipedia y YGOPRODeck. */
  const aMano = useMemo(() => {
    const t = buscando.trim();
    if (t.length < 2 || seguidos.some((a) => normalizeStr(a) === normalizeStr(t))) return null;
    return (todos ?? []).some((a) => normalizeStr(a) === normalizeStr(t)) ? null : t;
  }, [buscando, todos, seguidos]);

  const seguir = (a: string) => {
    if (!carpeta) return;
    dispatch({ type: 'SET_FOLDER_ARQUETIPOS', payload: { id: carpeta.id, arquetipos: [...seguidos, a] } });
    setElegidos((prev) => (prev ? [...prev, a] : null));
    setBuscando('');
  };
  const dejar = (a: string) => {
    if (!carpeta) return;
    const vistos = { ...(carpeta.arquetiposVistos ?? {}) };
    delete vistos[a];
    dispatch({ type: 'SET_FOLDER_ARQUETIPOS', payload: { id: carpeta.id, arquetipos: seguidos.filter((x) => x !== a), arquetiposVistos: vistos } });
    setElegidos((prev) => prev?.filter((x) => x !== a) ?? null);
  };
  const descartar = (a: string) => {
    if (!carpeta) return;
    dispatch({ type: 'SET_FOLDER_ARQUETIPOS', payload: { id: carpeta.id, arquetiposDescartados: [...(carpeta.arquetiposDescartados ?? []), a] } });
  };

  // --- Cartas de los arquetipos de la carpeta (cada uno se pide una vez; todos, para saber qué cartas suyas no son) ---
  const [cargadas, setCargadas] = useState<Record<string, CartaArquetipo[] | 'error'>>({});
  useEffect(() => {
    let vivo = true;
    for (const a of seguidos) {
      if (cargadas[a] !== undefined) continue;
      cartasDeArquetipo(a)
        .then((l) => vivo && setCargadas((prev) => ({ ...prev, [a]: l })))
        .catch(() => vivo && setCargadas((prev) => ({ ...prev, [a]: 'error' })));
    }
    return () => {
      vivo = false;
    };
  }, [seguidos, cargadas]);
  const errorCarga = activos.some((a) => cargadas[a] === 'error');
  /** Todas las cartas de los arquetipos que se ven, sin repetir, con de qué arquetipos es cada una. */
  const lista = useMemo(() => {
    if (!activos.every((a) => Array.isArray(cargadas[a]))) return null;
    const porId = new Map<number, CartaArquetipo & { de: string[] }>();
    for (const a of activos) {
      for (const x of cargadas[a] as CartaArquetipo[]) {
        const ya = porId.get(x.carta.id);
        if (ya) {
          ya.de.push(a);
          // Vale el papel más cercano: miembro, luego apoyo, luego relacionada.
          if (x.papel === 'miembro' || (x.papel === 'apoyo' && ya.papel === 'relacionada')) ya.papel = x.papel;
        } else porId.set(x.carta.id, { ...x, de: [a] });
      }
    }
    return [...porId.values()];
  }, [activos, cargadas]);

  // La primera vez que se ven las cartas de un arquetipo, todas cuentan como vistas: nuevas, las de después.
  useEffect(() => {
    if (!carpeta) return;
    const pendientes = activos.filter((a) => {
      const l = cargadas[a];
      return Array.isArray(l) && l.length > 0 && !carpeta.arquetiposVistos?.[a];
    });
    if (pendientes.length === 0) return;
    const vistos = { ...(carpeta.arquetiposVistos ?? {}) };
    for (const a of pendientes) vistos[a] = (cargadas[a] as CartaArquetipo[]).map((x) => x.carta.id);
    dispatch({ type: 'SET_FOLDER_ARQUETIPOS', payload: { id: carpeta.id, arquetiposVistos: vistos } });
  }, [carpeta, activos, cargadas, dispatch]);
  const yaVistos = useMemo(() => {
    const m = new Map<string, Set<number>>();
    for (const [a, ids] of Object.entries(carpeta?.arquetiposVistos ?? {})) m.set(a, new Set(ids));
    return m;
  }, [carpeta]);

  // --- Filtros ---
  const [soloFaltan, setSoloFaltan] = useState(false);
  const [conApoyo, setConApoyo] = useState(true);
  const [conRelacionadas, setConRelacionadas] = useState(true);
  const entra = (f: { papel: CartaArquetipo['papel']; salidaTcg: string | null }) =>
    (f.papel === 'miembro' || (f.papel === 'apoyo' ? conApoyo : conRelacionadas)) && (conOcg || f.salidaTcg != null);
  const [conOcg, setConOcg] = useState(false);

  // --- Mirar también en otras carpetas (solo informativo) ---
  const [otrasPorCarpeta, setOtrasPorCarpeta] = useState<Record<string, string[]>>(leerOtras);
  const [eligiendoOtras, setEligiendoOtras] = useState(false);
  const otrasElegidas = useMemo(
    () => new Set((otrasPorCarpeta[carpetaId] ?? []).filter((id) => id !== carpetaId && carpetas.some((f) => f.id === id))),
    [otrasPorCarpeta, carpetaId, carpetas],
  );
  const ponerOtras = (ids: string[]) => {
    const nuevo = { ...otrasPorCarpeta, [carpetaId]: ids };
    if (!ids.length) delete nuevo[carpetaId];
    setOtrasPorCarpeta(nuevo);
    try {
      localStorage.setItem(CLAVE_OTRAS, JSON.stringify(nuevo));
    } catch {
      /* sin espacio: se queda solo en esta sesión */
    }
  };
  const alternarOtra = (id: string) => ponerOtras(otrasElegidas.has(id) ? [...otrasElegidas].filter((x) => x !== id) : [...otrasElegidas, id]);
  useEffect(() => setEligiendoOtras(false), [carpetaId]);

  /*
   * Tus copias, por número y por nombre en inglés. Por número no basta: una carta
   * con varios artes tiene un número por arte, y YGOPRODeck no siempre da el
   * mismo (Number 39: Utopia, 84013237 o 84013238). Se mira cualquiera de sus
   * números y, si no, el nombre.
   */
  const copiasDe = useMemo(() => {
    const porNumero = new Map<number, Card[]>();
    const porNombre = new Map<string, Card[]>();
    for (const c of state.db.cards) {
      if (c.personalizado) continue;
      porNumero.set(c.apiId, [...(porNumero.get(c.apiId) ?? []), c]);
      const n = normalizeStr(c.name);
      porNombre.set(n, [...(porNombre.get(n) ?? []), c]);
    }
    return (carta: ApiCard): Card[] => {
      const numeros = new Set([carta.id, ...carta.card_images.map((i) => i.id)]);
      const copias = new Set<Card>(porNombre.get(normalizeStr(carta.name)) ?? []);
      for (const n of numeros) for (const c of porNumero.get(n) ?? []) copias.add(c);
      return [...copias];
    };
  }, [state.db.cards]);

  /*
   * Cartas ocultas en esta carpeta: del arquetipo, pero que no se quieren ver
   * (no se coleccionan). No salen en la lista ni cuentan como que faltan ni como
   * nuevas; se pueden ver aparte y volver a mostrar.
   */
  const ocultas = useMemo(() => new Set(carpeta?.arquetiposOcultas ?? []), [carpeta]);
  const alternarOculta = (id: number) => {
    if (!carpeta) return;
    const lista = carpeta.arquetiposOcultas ?? [];
    dispatch({
      type: 'SET_FOLDER_ARQUETIPOS',
      payload: { id: carpeta.id, arquetiposOcultas: lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id] },
    });
  };
  const [verOcultas, setVerOcultas] = useState(false);

  /*
   * Ponerla en WANTED desde aquí, sin abrir su ficha: lo mismo que abrirla,
   * marcar WANTED y guardar, pero sin elegir versión (como "Todas" en Cardmarket:
   * sin versión no se le pone precio de ninguna edición en concreto). La versión
   * se puede elegir después editándola.
   */
  const ponerWanted = (carta: ApiCard) => {
    if (!carpeta) return;
    const { cardType, monsterType, property } = analyzeCardType(carta.type, carta.race);
    const nueva: Card = {
      uid: generateId(),
      folderId: carpeta.id,
      apiId: carta.id,
      name: carta.name,
      type: carta.type,
      img: carta.card_images[0]?.image_url ?? '',
      paid: 0,
      lang: 'ES',
      condition: 'NM',
      obs: '',
      tags: ['#wanted'],
      is1st: false,
      isLimited: false,
      isWanted: true,
      setCode: '---',
      rarity: 'Common',
      rarityCode: 'C',
      level: /link/i.test(carta.type) ? carta.linkval : carta.level,
      cardType,
      monsterType,
      property,
    };
    dispatch({ type: 'ADD_CARD', payload: nueva });
    toast(`${nombre(carta)} en WANTED`, 'ok', () => dispatch({ type: 'DELETE_CARD', payload: nueva.uid }));
  };

  const filas = useMemo(() => {
    if (!lista) return [];
    const dia = hoy();
    return lista.map((x) => {
      const copias = copiasDe(x.carta);
      const enLaCarpeta = copias.filter((c) => c.folderId === carpetaId);
      // En las otras carpetas elegidas: solo para la etiqueta, no cambia el estado.
      const otras = new Map<string, boolean>(); // carpeta → ¿solo wanted?
      for (const c of copias) {
        if (!otrasElegidas.has(c.folderId)) continue;
        otras.set(c.folderId, (otras.get(c.folderId) ?? true) && !!c.isWanted);
      }
      const enOtras = [...otras].map(([id, soloWanted]) => ({ nombre: carpetas.find((f) => f.id === id)?.name ?? 'Otra carpeta', soloWanted }));
      const aqui = enLaCarpeta.find((c) => !c.isWanted);
      const wanted = enLaCarpeta.find((c) => c.isWanted);
      const estado: Estado = aqui ? 'aqui' : wanted ? 'wanted' : 'falta';
      return {
        ...x,
        copia: aqui ?? wanted ?? null,
        estado,
        // Nueva si algún arquetipo suyo ya se había mirado y en ninguno estaba.
        nueva: x.de.some((a) => yaVistos.has(a)) && !x.de.some((a) => yaVistos.get(a)?.has(x.carta.id)) && esReciente(x),
        proxima: x.salidaTcg != null && x.salidaTcg > dia,
        oculta: ocultas.has(x.carta.id),
        enOtras,
      };
    });
  }, [lista, copiasDe, carpetaId, yaVistos, ocultas, otrasElegidas, carpetas]);

  // Ver solo las nuevas (hasta que se marquen como vistas: entonces vuelve a todas).
  const [soloNuevas, setSoloNuevas] = useState(false);
  const esNuevaVisible = (f: (typeof filas)[number]) => f.nueva && !f.oculta && (conOcg || f.salidaTcg != null);
  const mostrandoNuevas = soloNuevas && filas.some(esNuevaVisible);
  const numOcultas = filas.filter((f) => f.oculta).length;
  const mostrandoOcultas = verOcultas && numOcultas > 0;
  const visibles = mostrandoOcultas
    ? filas.filter((f) => f.oculta)
    : filas.filter(
        (f) => !f.oculta && entra(f) && (!soloFaltan || f.estado === 'falta' || f.estado === 'wanted') && (!mostrandoNuevas || esNuevaVisible(f)),
      );
  const contables = filas.filter((f) => !f.oculta && entra(f));
  const cuenta = (e: Estado) => contables.filter((f) => f.estado === e).length;
  /** Partes de la barra de progreso, en % del total (sin las ocultas, con los filtros). */
  const parte = (e: Estado) => (contables.length ? (cuenta(e) / contables.length) * 100 : 0);
  const nuevas = filas.filter(esNuevaVisible);

  /*
   * Cartas de la carpeta que no son de ninguno de sus arquetipos (ni miembro,
   * ni apoyo, ni relacionada; sin mirar los filtros), para decidir si se quedan.
   * Se reconocen por cualquiera de sus números o por el nombre, como arriba.
   */
  const fuera = useMemo(() => {
    if (!carpeta || seguidos.length === 0 || !seguidos.every((a) => Array.isArray(cargadas[a]))) return null;
    const numeros = new Set<number>();
    const nombres = new Set<string>();
    for (const a of seguidos) {
      for (const x of cargadas[a] as CartaArquetipo[]) {
        numeros.add(x.carta.id);
        for (const i of x.carta.card_images) numeros.add(i.id);
        nombres.add(normalizeStr(x.carta.name));
      }
    }
    const porCarta = new Map<string, Card[]>();
    for (const c of state.db.cards) {
      if (c.folderId !== carpeta.id || c.personalizado) continue;
      if (numeros.has(c.apiId) || nombres.has(normalizeStr(c.name))) continue;
      const clave = normalizeStr(c.name);
      porCarta.set(clave, [...(porCarta.get(clave) ?? []), c]);
    }
    return [...porCarta.values()]
      .map((copias) => ({ copia: copias.find((c) => !c.isWanted) ?? copias[0]!, copias }))
      .sort((a, b) => a.copia.name.localeCompare(b.copia.name));
  }, [carpeta, seguidos, cargadas, state.db.cards]);
  const [verFuera, setVerFuera] = useState(false);

  /** Pasa a otra carpeta: con sus filtros de vista limpios y la lista arriba. */
  const cambiarCarpeta = (id: string) => {
    if (id === carpetaId) return;
    setCarpetaId(id);
    setElegidos(null);
    setVerFuera(false);
    setSoloNuevas(false);
    setVerOcultas(false);
    listaRef.current?.scrollTo({ top: 0 });
  };
  const mostrandoFuera = verFuera && !!fuera && fuera.length > 0;

  const marcarVistas = () => {
    if (!carpeta || !lista) return;
    const vistos = { ...(carpeta.arquetiposVistos ?? {}) };
    for (const a of activos) {
      const l = cargadas[a];
      if (Array.isArray(l)) vistos[a] = l.map((x) => x.carta.id);
    }
    dispatch({ type: 'SET_FOLDER_ARQUETIPOS', payload: { id: carpeta.id, arquetiposVistos: vistos } });
  };

  const nombre = (c: ApiCard) => displayName({ apiId: c.id, name: c.name, lang: 'ES' }, nombresEs, modoNombres);

  const ESTADO: Record<Estado, { texto: (f: (typeof filas)[number]) => string; clase: string }> = {
    aqui: { texto: () => 'En la carpeta', clase: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
    wanted: { texto: () => 'WANTED', clase: 'bg-red-500/15 text-red-300 border-red-500/30' },
    falta: { texto: () => 'Falta', clase: 'bg-main/5 text-muted border-border-base' },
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
        aria-labelledby="titulo-arquetipos"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl bg-bg-surface border border-border-base rounded-2xl shadow-2xl flex flex-col h-[calc(100dvh-1rem)] sm:h-[92vh]"
      >
        <div className="p-4 border-b border-border-base flex items-start justify-between gap-3 shrink-0 bg-bg-panel rounded-t-2xl">
          <div>
            <h3 id="titulo-arquetipos" className="font-bold text-lg text-main flex items-center gap-2">
              <Layers size={18} className="text-primary" /> Arquetipos de tus carpetas
            </h3>
            <p className="text-xs text-muted">Qué cartas de cada arquetipo tienes en la carpeta y cuáles te faltan en ella.</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="p-1 hover:bg-main/10 rounded text-main/70 hover:text-main shrink-0">
            <X size={20} />
          </button>
        </div>

        {carpetas.length === 0 ? (
          <div className="p-10 text-center text-muted text-sm">Crea una carpeta para seguir un arquetipo.</div>
        ) : (
          <div className="flex-1 min-h-0 flex">
            {/*
              Carpetas a la izquierda, siempre a la vista: un clic (o ↑/↓) para
              pasar de una a otra. Con el desplegable había que abrirlo cada vez.
            */}
            <nav className="hidden md:flex w-60 shrink-0 flex-col border-r border-border-base overflow-y-auto custom-scrollbar p-2 gap-0.5" aria-label="Carpetas">
              {carpetasOrdenadas.map((f, i) => (
                <Fragment key={f.id}>
                  {i === conArquetipos.length && conArquetipos.length > 0 && (
                    <div className="px-2 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted">Sin arquetipo</div>
                  )}
                  <button
                    type="button"
                    onClick={() => cambiarCarpeta(f.id)}
                    onKeyDown={(e) => {
                      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                      e.preventDefault();
                      const otra = carpetasOrdenadas[i + (e.key === 'ArrowDown' ? 1 : -1)];
                      if (!otra) return;
                      cambiarCarpeta(otra.id);
                      (e.currentTarget.parentElement?.querySelector(`[data-carpeta="${otra.id}"]`) as HTMLElement | null)?.focus();
                    }}
                    data-carpeta={f.id}
                    aria-current={f.id === carpetaId ? 'true' : undefined}
                    className={`w-full text-left rounded-lg px-2.5 py-1.5 transition-colors ${f.id === carpetaId ? 'bg-primary/15 text-main ring-1 ring-primary/50' : 'text-main/80 hover:bg-main/5 hover:text-main'}`}
                  >
                    <span className="block text-sm font-semibold truncate">{f.name}</span>
                    {f.arquetipos?.length ? <span className="block text-[11px] text-primary/80 truncate">{f.arquetipos.join(', ')}</span> : null}
                  </button>
                </Fragment>
              ))}
            </nav>

            <div className="flex-1 min-w-0 flex flex-col">
            <div className="p-3 border-b border-border-base space-y-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={carpetaId}
                  onChange={(e) => cambiarCarpeta(e.target.value)}
                  className="md:hidden bg-bg-panel border border-border-base text-main rounded-lg px-2 py-1.5 text-sm outline-none"
                  aria-label="Carpeta"
                >
                  {carpetas.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                      {f.arquetipos?.length ? ` · ${f.arquetipos.join(', ')}` : ''}
                    </option>
                  ))}
                </select>
                {seguidos.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setElegidos(null)}
                    className={`rounded-full border text-sm px-3 py-0.5 font-semibold ${activos.length === seguidos.length ? 'border-primary bg-primary/15 text-main' : 'border-border-base bg-bg-panel text-main/80 hover:text-main'}`}
                    title="Ver las cartas de todos los arquetipos de la carpeta"
                  >
                    Todos
                  </button>
                )}
                {seguidos.map((a) => (
                  <span
                    key={a}
                    className={`flex items-center gap-1 rounded-full border text-sm pl-3 pr-1 py-0.5 ${activos.includes(a) ? 'border-primary bg-primary/15 text-main' : 'border-border-base bg-bg-panel text-main/60'}`}
                  >
                    <button
                      type="button"
                      onClick={() => alternar(a)}
                      className="font-semibold"
                      aria-pressed={activos.includes(a)}
                      title={activos.includes(a) ? `Quitar ${a} de la lista` : `Ver también las cartas de ${a}`}
                    >
                      {a}
                    </button>
                    <button type="button" onClick={() => dejar(a)} className="p-0.5 rounded-full hover:bg-main/10 text-muted hover:text-main" aria-label={`Dejar de seguir ${a}`} title="Dejar de seguir">
                      <X size={13} />
                    </button>
                  </span>
                ))}
                {propuestas.map((s) => (
                  <span
                    key={s.arquetipo}
                    className="flex items-center gap-1 rounded-full border border-dashed border-primary/60 bg-primary/5 text-sm pl-2.5 pr-1 py-0.5 text-main/90"
                    title={`Parece que «${carpeta?.name}» es de ${s.arquetipo} (${s.cartas} cartas suyas)`}
                  >
                    <Sparkles size={12} className="text-primary" />
                    ¿{s.arquetipo}? <span className="text-muted text-xs">({s.cartas})</span>
                    <button type="button" onClick={() => seguir(s.arquetipo)} className="ml-1 px-2 py-0.5 rounded-full bg-primary text-black font-bold text-[11px]">
                      Seguir
                    </button>
                    <button type="button" onClick={() => descartar(s.arquetipo)} className="p-0.5 rounded-full hover:bg-main/10 text-muted hover:text-main" aria-label={`No sugerir ${s.arquetipo}`} title="No sugerirlo más">
                      <X size={13} />
                    </button>
                  </span>
                ))}
                <div className="relative">
                  <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    type="text"
                    value={buscando}
                    onChange={(e) => setBuscando(e.target.value)}
                    placeholder={seguidos.length ? 'Añadir otro arquetipo…' : 'Seguir un arquetipo (p. ej. Red-Eyes)…'}
                    className="w-60 bg-bg-panel border border-border-base text-main rounded-lg pl-7 pr-2 py-1.5 text-sm focus:border-primary outline-none"
                    aria-label="Buscar arquetipo"
                  />
                  {(coincidencias.length > 0 || aMano) && (
                    <div className="absolute z-10 mt-1 w-full bg-bg-panel border border-border-base rounded-lg shadow-xl p-1">
                      {coincidencias.map((a) => (
                        <button key={a} type="button" onClick={() => seguir(a)} className="w-full text-left px-2 py-1.5 rounded text-sm text-main hover:bg-main/10 flex items-center gap-2">
                          <Plus size={13} className="text-primary" /> {a}
                        </button>
                      ))}
                      {aMano && (
                        <button
                          type="button"
                          onClick={() => seguir(aMano)}
                          className="w-full text-left px-2 py-1.5 rounded text-sm text-main/80 hover:bg-main/10 flex items-center gap-2 border-t border-border-base mt-1 pt-2"
                          title="Seguir este nombre tal cual: se buscan sus cartas en Yugipedia y en YGOPRODeck"
                        >
                          <Plus size={13} className="text-primary" /> Seguir «{aMano}» tal cual
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {arquetipo && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" className="accent-primary" checked={soloFaltan} onChange={(e) => setSoloFaltan(e.target.checked)} />
                    Solo las que faltan
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer" title="Cartas que no son del arquetipo pero lo nombran o lo ayudan">
                    <input type="checkbox" className="accent-primary" checked={conApoyo} onChange={(e) => setConApoyo(e.target.checked)} />
                    Con cartas de apoyo
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer" title="Cartas relacionadas con el arquetipo sin ser de él ni nombrarlo (el apartado «Related» de la wiki)">
                    <input type="checkbox" className="accent-primary" checked={conRelacionadas} onChange={(e) => setConRelacionadas(e.target.checked)} />
                    Con relacionadas
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer" title="Cartas que aún no han salido fuera de Japón">
                    <input type="checkbox" className="accent-primary" checked={conOcg} onChange={(e) => setConOcg(e.target.checked)} />
                    Con las de solo Japón
                  </label>
                  {carpetas.length > 1 && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setEligiendoOtras((v) => !v)}
                        className={`flex items-center gap-1.5 px-2 py-0.5 rounded border transition-colors ${otrasElegidas.size ? 'border-sky-500/40 text-sky-300 bg-sky-500/10' : 'border-border-base hover:text-main'}`}
                        title="Ver si las cartas están en otras carpetas. Solo es un aviso: en esta carpeta siguen contando igual."
                      >
                        <FolderSearch size={12} />
                        {otrasElegidas.size ? `Mirando en ${otrasElegidas.size === 1 ? '1 carpeta más' : `${otrasElegidas.size} carpetas más`}` : 'Mirar en otras carpetas'}
                      </button>
                      {eligiendoOtras && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setEligiendoOtras(false)} />
                          <div className="absolute z-20 left-0 top-full mt-1 w-64 max-h-72 overflow-y-auto rounded-lg border border-border-base bg-bg-panel shadow-2xl p-2 flex flex-col gap-0.5">
                            <div className="text-[11px] text-muted px-1 pb-1.5 leading-snug">
                              Marca en qué carpetas mirar. Solo sale una etiqueta en la carta; aquí sigue contando igual.
                            </div>
                            {carpetasOrdenadas
                              .filter((f) => f.id !== carpetaId)
                              .map((f) => (
                                <label key={f.id} className="flex items-center gap-2 px-1 py-1 rounded hover:bg-white/5 cursor-pointer text-main">
                                  <input type="checkbox" className="accent-sky-400" checked={otrasElegidas.has(f.id)} onChange={() => alternarOtra(f.id)} />
                                  <span className="truncate">{f.name}</span>
                                </label>
                              ))}
                            <div className="flex gap-2 pt-1.5 mt-1 border-t border-border-base px-1">
                              <button type="button" className="hover:text-main" onClick={() => ponerOtras(carpetas.filter((f) => f.id !== carpetaId).map((f) => f.id))}>
                                Todas
                              </button>
                              <button type="button" className="hover:text-main" onClick={() => ponerOtras([])}>
                                Ninguna
                              </button>
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
              {/* Avisos que llegan al cargar: en su fila, con el hueco reservado para que la lista no salte. */}
              {arquetipo && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted min-h-[26px]">
                  {numOcultas > 0 && !mostrandoFuera && (
                    <button
                      type="button"
                      onClick={() => setVerOcultas((v) => !v)}
                      aria-pressed={mostrandoOcultas}
                      className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${mostrandoOcultas ? 'border-main/40 bg-main/10 text-main' : 'border-border-base text-muted hover:text-main hover:bg-main/5'}`}
                      title="Cartas del arquetipo que has ocultado en esta carpeta"
                    >
                      <EyeOff size={12} />
                      {mostrandoOcultas ? 'Volver a la lista' : `Ver ${numOcultas === 1 ? 'la oculta' : `las ${numOcultas} ocultas`}`}
                    </button>
                  )}
                  {fuera && fuera.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setVerFuera((v) => !v)}
                      aria-pressed={mostrandoFuera}
                      className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${mostrandoFuera ? 'border-amber-400 bg-amber-500/15 text-amber-200' : 'border-amber-500/40 text-amber-300 hover:bg-amber-500/10'}`}
                      title="Cartas de esta carpeta que no son de ninguno de sus arquetipos: para que decidas si se quedan"
                    >
                      <AlertTriangle size={12} />
                      {mostrandoFuera ? 'Volver a las del arquetipo' : `${fuera.length} ${fuera.length === 1 ? 'carta de la carpeta no es' : 'cartas de la carpeta no son'} de ${seguidos.length === 1 ? 'este arquetipo' : 'estos arquetipos'}`}
                    </button>
                  )}
                  {nuevas.length > 0 && !mostrandoFuera && (
                    <span className="ml-auto flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSoloNuevas((v) => !v)}
                        aria-pressed={mostrandoNuevas}
                        className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${mostrandoNuevas ? 'border-primary bg-primary/15 text-main' : 'border-primary/40 text-primary hover:bg-primary/10'}`}
                      >
                        <Sparkles size={12} />
                        {mostrandoNuevas ? 'Ver todas' : nuevas.length === 1 ? 'Ver la nueva' : `Ver las ${nuevas.length} nuevas`}
                      </button>
                      <button type="button" onClick={marcarVistas} className="flex items-center gap-1 text-primary hover:underline">
                        <Check size={13} /> {nuevas.length === 1 ? 'Marcar la nueva como vista' : `Marcar las ${nuevas.length} nuevas como vistas`}
                      </button>
                    </span>
                  )}
                </div>
              )}

              {/* Cuánto llevas del arquetipo en la carpeta (y las wanted). Vacía mientras carga, sin mover nada. */}
              {arquetipo && (
                <div className="flex items-center gap-3 min-h-[20px]" title={lista ? `${cuenta('aqui')} en la carpeta · ${cuenta('wanted')} wanted · ${cuenta('falta')} te faltan` : undefined}>
                  <div
                    className="flex-1 h-2.5 rounded-full bg-main/10 overflow-hidden flex"
                    role="progressbar"
                    aria-label={`Cartas de ${arquetipo} en la carpeta`}
                    aria-valuemin={0}
                    aria-valuemax={contables.length}
                    aria-valuenow={cuenta('aqui')}
                  >
                    <div className="h-full bg-emerald-400 transition-all duration-500" style={{ width: `${parte('aqui')}%` }} />
                    <div className="h-full bg-red-400/70 transition-all duration-500" style={{ width: `${parte('wanted')}%` }} />
                  </div>
                  <span className="text-xs text-main whitespace-nowrap w-48 text-right">
                    {lista ? (
                      <>
                        <b>{Math.floor(parte('aqui'))} %</b> <span className="text-muted">en la carpeta ({cuenta('aqui')}/{contables.length})</span>
                      </>
                    ) : (
                      <span className="text-muted">Cargando…</span>
                    )}
                  </span>
                </div>
              )}
            </div>

            <div ref={listaRef} className="flex-1 overflow-y-auto p-3 custom-scrollbar">
              {mostrandoFuera ? (
                <div className="space-y-3">
                  <p className="text-xs text-muted">
                    Estas cartas están en «{carpeta?.name}» pero no son de {seguidos.join(', ')} (ni de apoyo ni relacionadas). Ábrelas para moverlas a otra carpeta o dejarlas donde están.
                  </p>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
                    {fuera!.map(({ copia, copias }) => (
                      <button
                        key={copia.uid}
                        type="button"
                        onClick={() => onOpenCard(copia)}
                        title="Abrir tu copia"
                        className="relative text-left rounded-lg border border-amber-500/30 bg-bg-panel p-1.5 flex flex-col gap-1 hover:border-amber-400 transition-colors"
                      >
                        <img src={copia.img} alt="" loading="lazy" className={`w-full aspect-[421/614] object-cover rounded ${copia.isWanted ? 'opacity-60 grayscale-[0.6]' : ''}`} />
                        <span className="text-xs font-semibold text-main leading-tight line-clamp-2">{displayName(copia, nombresEs, modoNombres)}</span>
                        <span className="flex flex-wrap gap-1">
                          <span className="text-[10px] px-1.5 py-0.5 rounded border border-border-base text-muted font-mono truncate max-w-full">{copia.setCode}</span>
                          {copias.length > 1 && <span className="text-[10px] px-1.5 py-0.5 rounded border border-border-base text-muted">{copias.length} copias</span>}
                          {copias.every((c) => c.isWanted) && <span className="text-[10px] px-1.5 py-0.5 rounded border border-red-500/30 text-red-300">WANTED</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : !arquetipo ? (
                <div className="text-center text-muted text-sm py-10">
                  Esta carpeta no sigue ningún arquetipo. {propuestas.length ? 'Acepta la sugerencia o busca' : 'Busca'} uno arriba.
                </div>
              ) : errorCarga ? (
                <div className="text-center text-muted text-sm py-10 space-y-3">
                  <p>
                    No se pudo consultar la lista completa de {activos.filter((x) => cargadas[x] === 'error').join(', ')} (Yugipedia no ha contestado).
                    Mejor no enseñar una lista a medias.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCargadas((prev) => Object.fromEntries(Object.entries(prev).filter(([, v]) => v !== 'error')))}
                    className="px-3 py-1.5 rounded-lg bg-primary text-black font-bold text-xs"
                  >
                    Reintentar
                  </button>
                </div>
              ) : !lista ? (
                <div className="flex items-center justify-center gap-2 text-muted text-sm py-10">
                  <Loader2 size={16} className="animate-spin" /> Buscando las cartas de {arquetipo}…
                </div>
              ) : visibles.length === 0 ? (
                <div className="text-center text-muted text-sm py-10">
                  {soloFaltan && contables.length ? `¡Tienes todas las cartas de ${arquetipo}!` : `No hay cartas de ${arquetipo} con estos filtros.`}
                </div>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(130px,1fr))] gap-3">
                  {visibles.map((f) => (
                    <div key={f.carta.id} className="relative group/ficha">
                    <button
                      type="button"
                      onClick={() => (f.copia && f.estado !== 'wanted' ? onOpenCard(f.copia) : carpeta && onAddCard(f.carta, carpeta.id))}
                      title={f.copia && f.estado !== 'wanted' ? 'Abrir tu copia' : `Añadir a «${carpeta?.name}»`}
                      className={`w-full h-full relative text-left rounded-lg border bg-bg-panel p-1.5 flex flex-col gap-1 hover:border-primary/60 transition-colors ${f.oculta ? 'opacity-50' : ''} ${f.nueva && !f.oculta ? 'border-primary ring-1 ring-primary/40' : 'border-border-base'}`}
                    >
                      <img
                        src={f.carta.card_images[0]?.image_url_small}
                        alt=""
                        loading="lazy"
                        className={`w-full aspect-[421/614] object-cover rounded ${f.estado === 'falta' || f.estado === 'wanted' ? 'opacity-60 grayscale-[0.6]' : ''}`}
                      />
                      {f.nueva && <span className="absolute top-2.5 left-2.5 text-[10px] font-black px-1.5 py-0.5 rounded bg-primary text-black">NUEVA</span>}
                      <span className="text-xs font-semibold text-main leading-tight line-clamp-2">{nombre(f.carta)}</span>
                      <span className="flex flex-wrap gap-1">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border truncate max-w-full ${ESTADO[f.estado].clase}`}>{ESTADO[f.estado].texto(f)}</span>
                        {activos.length > 1 && <span className="text-[10px] px-1.5 py-0.5 rounded border border-primary/30 text-primary/90 truncate max-w-full">{f.de.join(' · ')}</span>}
                        {f.papel !== 'miembro' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded border border-border-base text-muted">{f.papel === 'apoyo' ? 'Apoyo' : 'Relacionada'}</span>
                        )}
                        {f.proxima && <span className="text-[10px] px-1.5 py-0.5 rounded border border-amber-500/30 text-amber-300">Sale el {fechaCorta(f.salidaTcg!)}</span>}
                        {f.salidaTcg == null && <span className="text-[10px] px-1.5 py-0.5 rounded border border-border-base text-muted">Solo Japón</span>}
                        {f.enOtras.length > 0 && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded border border-sky-500/30 text-sky-300 truncate max-w-full"
                            title={f.enOtras.map((o) => `${o.soloWanted ? 'Wanted en' : 'En'} «${o.nombre}»`).join('\n')}
                          >
                            {f.enOtras.length === 1
                              ? `${f.enOtras[0]!.soloWanted ? 'Wanted en' : 'En'} «${f.enOtras[0]!.nombre}»`
                              : `En ${f.enOtras.length} carpetas más`}
                          </span>
                        )}
                      </span>
                    </button>
                    {/* Ocultar en esta carpeta (o volver a mostrar): se ve al pasar el ratón, y siempre en las ocultas. */}
                    <button
                      type="button"
                      onClick={() => alternarOculta(f.carta.id)}
                      className={`absolute top-2.5 right-2.5 p-1 rounded-md bg-black/75 text-white hover:bg-black transition-opacity ${f.oculta ? 'opacity-100' : 'opacity-0 group-hover/ficha:opacity-100 focus:opacity-100'}`}
                      title={f.oculta ? 'Volver a mostrarla en esta carpeta' : 'Ocultarla en esta carpeta (no la quieres)'}
                      aria-label={f.oculta ? 'Volver a mostrar' : 'Ocultar en esta carpeta'}
                    >
                      {f.oculta ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                    {/* Ponerla en WANTED sin abrir su ficha: solo si falta (y no está oculta). */}
                    {f.estado === 'falta' && !f.oculta && (
                      <button
                        type="button"
                        onClick={() => ponerWanted(f.carta)}
                        className="absolute top-10 right-2.5 p-1 rounded-md bg-black/75 text-red-300 hover:bg-black hover:text-red-400 transition-opacity opacity-0 group-hover/ficha:opacity-100 focus:opacity-100"
                        title={`Ponerla en WANTED en «${carpeta?.name}» (sin versión; la eliges luego si quieres)`}
                        aria-label="Poner en WANTED"
                      >
                        <Target size={14} />
                      </button>
                    )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-border-base bg-bg-panel rounded-br-2xl md:rounded-bl-none rounded-bl-2xl text-xs text-muted shrink-0 flex flex-wrap gap-x-3 gap-y-1">
              {arquetipo && lista ? (
                <>
                  <span>
                    <b className="text-main">{arquetipo}</b>: {contables.length} cartas
                  </span>
                  <span className="text-emerald-300">{cuenta('aqui')} en la carpeta</span>
                  <span className="text-red-300">{cuenta('wanted')} wanted</span>
                  <span>{cuenta('falta')} te faltan</span>
                  {nuevas.length > 0 && <span className="text-primary">{nuevas.length} {nuevas.length === 1 ? 'nueva' : 'nuevas'}</span>}
                  {numOcultas > 0 && <span>{numOcultas} {numOcultas === 1 ? 'oculta' : 'ocultas'}</span>}
                  {fuera && fuera.length > 0 && <span className="text-amber-300">{fuera.length} de la carpeta fuera del arquetipo</span>}
                  <span className="ml-auto">{mostrandoFuera ? 'Pulsa una para abrirla y moverla de carpeta si no encaja' : 'Pulsa una que falte para añadirla a la carpeta'}</span>
                </>
              ) : (
                <span>Fuentes: YGOPRODeck y Yugipedia.</span>
              )}
            </div>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
