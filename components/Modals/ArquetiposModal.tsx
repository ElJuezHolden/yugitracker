import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Layers, Loader2, Plus, Search, Sparkles, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import type { ApiCard, Card } from '../../types';
import { ID_ALL, normalizeStr } from '../../utils';
import { EXTRA_ID_MIN } from '../../services/cardService';
import { arquetiposSugeridos, cartasDeArquetipo, listaArquetipos, type CartaArquetipo } from '../../services/arquetipos';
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

type Estado = 'aqui' | 'otra' | 'wanted' | 'falta';

const hoy = () => new Date().toISOString().slice(0, 10);
const fechaCorta = (d: string) => d.split('-').reverse().join('/');

export function ArquetiposModal({ onClose, onAddCard, onOpenCard }: Props) {
  const { state, dispatch } = useStore();
  const nombresEs = useSpanishNames();
  const modoNombres = useNameMode();

  const carpetas = useMemo(() => state.db.folders.filter((f) => f.id !== ID_ALL), [state.db.folders]);
  const [carpetaId, setCarpetaId] = useState<string>(() => {
    const activa = state.ui.activeFolderId;
    if (activa && activa !== ID_ALL) return activa;
    return (carpetas.find((f) => f.arquetipos?.length) ?? carpetas[0])?.id ?? '';
  });
  const carpeta = carpetas.find((f) => f.id === carpetaId);
  const seguidos = useMemo(() => carpeta?.arquetipos ?? [], [carpeta]);

  const [elegido, setElegido] = useState<string | null>(null);
  const arquetipo = elegido && seguidos.includes(elegido) ? elegido : (seguidos[0] ?? null);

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
    return todos.filter((a) => normalizeStr(a).includes(q) && !seguidos.includes(a)).slice(0, 8);
  }, [buscando, todos, seguidos]);

  const seguir = (a: string) => {
    if (!carpeta) return;
    dispatch({ type: 'SET_FOLDER_ARQUETIPOS', payload: { id: carpeta.id, arquetipos: [...seguidos, a] } });
    setElegido(a);
    setBuscando('');
  };
  const dejar = (a: string) => {
    if (!carpeta) return;
    const vistos = { ...(carpeta.arquetiposVistos ?? {}) };
    delete vistos[a];
    dispatch({ type: 'SET_FOLDER_ARQUETIPOS', payload: { id: carpeta.id, arquetipos: seguidos.filter((x) => x !== a), arquetiposVistos: vistos } });
  };
  const descartar = (a: string) => {
    if (!carpeta) return;
    dispatch({ type: 'SET_FOLDER_ARQUETIPOS', payload: { id: carpeta.id, arquetiposDescartados: [...(carpeta.arquetiposDescartados ?? []), a] } });
  };

  // --- Cartas del arquetipo ---
  const [cartas, setCartas] = useState<{ arquetipo: string; lista: CartaArquetipo[] | null; error?: boolean } | null>(null);
  useEffect(() => {
    if (!arquetipo) return;
    let vivo = true;
    // Mientras llega, `lista` es null: solo cuenta la del arquetipo elegido.
    cartasDeArquetipo(arquetipo)
      .then((lista) => vivo && setCartas({ arquetipo, lista }))
      .catch(() => vivo && setCartas({ arquetipo, lista: [], error: true }));
    return () => {
      vivo = false;
    };
  }, [arquetipo]);
  const lista = cartas?.arquetipo === arquetipo ? cartas.lista : null;
  const errorCarga = cartas?.arquetipo === arquetipo && cartas.error;

  // La primera vez que se ven las cartas de un arquetipo, todas cuentan como vistas: nuevas, las de después.
  const vistos = carpeta && arquetipo ? carpeta.arquetiposVistos?.[arquetipo] : undefined;
  useEffect(() => {
    if (!carpeta || !arquetipo || !lista || lista.length === 0 || vistos) return;
    dispatch({
      type: 'SET_FOLDER_ARQUETIPOS',
      payload: { id: carpeta.id, arquetiposVistos: { ...(carpeta.arquetiposVistos ?? {}), [arquetipo]: lista.map((x) => x.carta.id) } },
    });
  }, [carpeta, arquetipo, lista, vistos, dispatch]);
  const yaVistos = useMemo(() => new Set(vistos ?? []), [vistos]);

  // --- Filtros ---
  const [soloFaltan, setSoloFaltan] = useState(false);
  const [conApoyo, setConApoyo] = useState(true);
  const [conOcg, setConOcg] = useState(false);

  const nombreCarpeta = useMemo(() => new Map(state.db.folders.map((f) => [f.id, f.name])), [state.db.folders]);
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

  const filas = useMemo(() => {
    if (!lista) return [];
    const dia = hoy();
    return lista.map((x) => {
      const copias = copiasDe(x.carta);
      const tenidas = copias.filter((c) => !c.isWanted);
      const aqui = tenidas.find((c) => c.folderId === carpetaId);
      const otra = tenidas.find((c) => c.folderId !== carpetaId);
      const wanted = copias.find((c) => c.isWanted);
      const estado: Estado = aqui ? 'aqui' : otra ? 'otra' : wanted ? 'wanted' : 'falta';
      return {
        ...x,
        copia: aqui ?? otra ?? wanted ?? null,
        estado,
        nueva: yaVistos.size > 0 && !yaVistos.has(x.carta.id),
        proxima: x.salidaTcg != null && x.salidaTcg > dia,
      };
    });
  }, [lista, copiasDe, carpetaId, yaVistos]);

  const visibles = filas.filter(
    (f) => (conApoyo || f.papel === 'miembro') && (conOcg || f.salidaTcg != null) && (!soloFaltan || f.estado === 'falta' || f.estado === 'wanted'),
  );
  const contables = filas.filter((f) => (conApoyo || f.papel === 'miembro') && (conOcg || f.salidaTcg != null));
  const cuenta = (e: Estado) => contables.filter((f) => f.estado === e).length;
  const nuevas = filas.filter((f) => f.nueva && (conOcg || f.salidaTcg != null));

  const marcarVistas = () => {
    if (!carpeta || !arquetipo || !lista) return;
    dispatch({
      type: 'SET_FOLDER_ARQUETIPOS',
      payload: { id: carpeta.id, arquetiposVistos: { ...(carpeta.arquetiposVistos ?? {}), [arquetipo]: lista.map((x) => x.carta.id) } },
    });
  };

  const nombre = (c: ApiCard) => displayName({ apiId: c.id, name: c.name, lang: 'ES' }, nombresEs, modoNombres);

  const ESTADO: Record<Estado, { texto: (f: (typeof filas)[number]) => string; clase: string }> = {
    aqui: { texto: () => 'En la carpeta', clase: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
    otra: { texto: (f) => `En «${nombreCarpeta.get(f.copia?.folderId ?? '') ?? 'otra'}»`, clase: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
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
        className="w-full max-w-5xl bg-bg-surface border border-border-base rounded-2xl shadow-2xl flex flex-col max-h-[calc(100dvh-1rem)] sm:max-h-[92vh]"
      >
        <div className="p-4 border-b border-border-base flex items-start justify-between gap-3 shrink-0 bg-bg-panel rounded-t-2xl">
          <div>
            <h3 id="titulo-arquetipos" className="font-bold text-lg text-main flex items-center gap-2">
              <Layers size={18} className="text-primary" /> Arquetipos de tus carpetas
            </h3>
            <p className="text-xs text-muted">Qué cartas de cada arquetipo tienes en la carpeta, cuáles en otra y cuáles te faltan.</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="p-1 hover:bg-main/10 rounded text-main/70 hover:text-main shrink-0">
            <X size={20} />
          </button>
        </div>

        {carpetas.length === 0 ? (
          <div className="p-10 text-center text-muted text-sm">Crea una carpeta para seguir un arquetipo.</div>
        ) : (
          <>
            <div className="p-3 border-b border-border-base space-y-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={carpetaId}
                  onChange={(e) => {
                    setCarpetaId(e.target.value);
                    setElegido(null);
                  }}
                  className="bg-bg-panel border border-border-base text-main rounded-lg px-2 py-1.5 text-sm outline-none"
                  aria-label="Carpeta"
                >
                  {carpetas.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                      {f.arquetipos?.length ? ` · ${f.arquetipos.join(', ')}` : ''}
                    </option>
                  ))}
                </select>
                {seguidos.map((a) => (
                  <span
                    key={a}
                    className={`flex items-center gap-1 rounded-full border text-sm pl-3 pr-1 py-0.5 ${a === arquetipo ? 'border-primary bg-primary/15 text-main' : 'border-border-base bg-bg-panel text-main/80'}`}
                  >
                    <button type="button" onClick={() => setElegido(a)} className="font-semibold">
                      {a}
                    </button>
                    <button type="button" onClick={() => dejar(a)} className="p-0.5 rounded-full hover:bg-main/10 text-muted hover:text-main" aria-label={`Dejar de seguir ${a}`} title="Dejar de seguir">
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
                  {coincidencias.length > 0 && (
                    <div className="absolute z-10 mt-1 w-full bg-bg-panel border border-border-base rounded-lg shadow-xl p-1">
                      {coincidencias.map((a) => (
                        <button key={a} type="button" onClick={() => seguir(a)} className="w-full text-left px-2 py-1.5 rounded text-sm text-main hover:bg-main/10 flex items-center gap-2">
                          <Plus size={13} className="text-primary" /> {a}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {propuestas.map((s) => (
                <div key={s.arquetipo} className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
                  <Sparkles size={15} className="text-primary shrink-0" />
                  <span className="text-main">
                    Parece que «{carpeta?.name}» es de <b>{s.arquetipo}</b> ({s.cartas} cartas suyas). ¿La sigo?
                  </span>
                  <span className="flex gap-1.5 ml-auto">
                    <button type="button" onClick={() => seguir(s.arquetipo)} className="px-2.5 py-1 rounded-md bg-primary text-black font-bold text-xs">
                      Sí, seguir
                    </button>
                    <button type="button" onClick={() => descartar(s.arquetipo)} className="px-2.5 py-1 rounded-md bg-bg-panel border border-border-base text-main/80 text-xs">
                      No
                    </button>
                  </span>
                </div>
              ))}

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
                  <label className="flex items-center gap-1.5 cursor-pointer" title="Cartas que aún no han salido fuera de Japón">
                    <input type="checkbox" className="accent-primary" checked={conOcg} onChange={(e) => setConOcg(e.target.checked)} />
                    Con las de solo Japón
                  </label>
                  {nuevas.length > 0 && (
                    <button type="button" onClick={marcarVistas} className="ml-auto flex items-center gap-1 text-primary hover:underline">
                      <Check size={13} /> {nuevas.length === 1 ? 'Marcar la nueva como vista' : `Marcar las ${nuevas.length} nuevas como vistas`}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 custom-scrollbar">
              {!arquetipo ? (
                <div className="text-center text-muted text-sm py-10">
                  Esta carpeta no sigue ningún arquetipo. {propuestas.length ? 'Acepta la sugerencia o busca' : 'Busca'} uno arriba.
                </div>
              ) : errorCarga ? (
                <div className="text-center text-muted text-sm py-10">No se pudieron cargar las cartas de {arquetipo}. Inténtalo más tarde.</div>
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
                    <button
                      key={f.carta.id}
                      type="button"
                      onClick={() => (f.copia && f.estado !== 'wanted' ? onOpenCard(f.copia) : carpeta && onAddCard(f.carta, carpeta.id))}
                      title={f.copia && f.estado !== 'wanted' ? 'Abrir tu copia' : `Añadir a «${carpeta?.name}»`}
                      className={`relative text-left rounded-lg border bg-bg-panel p-1.5 flex flex-col gap-1 hover:border-primary/60 transition-colors ${f.nueva ? 'border-primary ring-1 ring-primary/40' : 'border-border-base'}`}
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
                        {f.papel === 'apoyo' && <span className="text-[10px] px-1.5 py-0.5 rounded border border-border-base text-muted">Apoyo</span>}
                        {f.proxima && <span className="text-[10px] px-1.5 py-0.5 rounded border border-amber-500/30 text-amber-300">Sale el {fechaCorta(f.salidaTcg!)}</span>}
                        {f.salidaTcg == null && <span className="text-[10px] px-1.5 py-0.5 rounded border border-border-base text-muted">Solo Japón</span>}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-border-base bg-bg-panel rounded-b-2xl text-xs text-muted shrink-0 flex flex-wrap gap-x-3 gap-y-1">
              {arquetipo && lista ? (
                <>
                  <span>
                    <b className="text-main">{arquetipo}</b>: {contables.length} cartas
                  </span>
                  <span className="text-emerald-300">{cuenta('aqui')} en la carpeta</span>
                  <span className="text-sky-300">{cuenta('otra')} en otras carpetas</span>
                  <span className="text-red-300">{cuenta('wanted')} wanted</span>
                  <span>{cuenta('falta')} te faltan</span>
                  {nuevas.length > 0 && <span className="text-primary">{nuevas.length} {nuevas.length === 1 ? 'nueva' : 'nuevas'}</span>}
                  <span className="ml-auto">Pulsa una que falte para añadirla a la carpeta</span>
                </>
              ) : (
                <span>Fuentes: YGOPRODeck y Yugipedia.</span>
              )}
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}
