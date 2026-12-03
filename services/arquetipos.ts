import type { ApiCard } from '../types';
import { consultarCartas } from './cardService';

/*
 * Arquetipos (Red-Eyes, Blue-Eyes, Dark Magician…): qué cartas tiene cada uno,
 * para ver en una carpeta dedicada a uno cuáles faltan.
 *
 * Dos fuentes, porque ninguna basta sola:
 *   - YGOPRODeck da UN arquetipo por carta (campo `archetype`): Red-Eyes, 40.
 *   - Yugipedia separa los miembros del arquetipo (propiedad "Archseries"), las
 *     cartas de apoyo que lo nombran ("Archetype support") y las relacionadas
 *     ("Archseries related": Griffoh o Wretched Ghost of the Attic en Kuriboh),
 *     y una carta puede ser de varios: Red-Eyes, unas 70 sin contar las de anime.
 * Se juntan, y los nombres que solo da Yugipedia se piden a YGOPRODeck (así
 * quedan fuera las del anime y los videojuegos, que no son cartas reales).
 */

export type Papel = 'miembro' | 'apoyo' | 'relacionada';

export interface CartaArquetipo {
  carta: ApiCard;
  papel: Papel;
  /** Salida en el TCG (AAAA-MM-DD), o null si solo ha salido en Japón. */
  salidaTcg: string | null;
}

const YUGIPEDIA = 'https://yugipedia.com/api.php';
const CABECERA = { 'Api-User-Agent': 'YugiTracker (coleccion personal)' };

/*
 * Peticiones a Yugipedia de una en una, con reintentos. Con varias a la vez (la
 * lista de arquetipos, la detección y cuatro por arquetipo) Yugipedia cortaba
 * algunas, y la lista de Galaxy se quedaba con las 13 de YGOPRODeck en vez de
 * 80: las demás salían como "fuera del arquetipo". Si después de reintentar
 * sigue fallando, se lanza el error: mejor avisar que enseñar una lista corta.
 */
let cola: Promise<unknown> = Promise.resolve();
const PAUSA_MS = 250;
function pedirYugipedia(url: URL): Promise<Response> {
  const turno = cola.then(async () => {
    for (let intento = 0; ; intento++) {
      try {
        const res = await fetch(url, { headers: CABECERA });
        if (res.ok) return res;
        if (intento >= 3) throw new Error(`Yugipedia respondió ${res.status}`);
      } catch (e) {
        if (intento >= 3) throw e;
      }
      await new Promise((r) => setTimeout(r, 800 * 2 ** intento));
    }
  });
  cola = turno.catch(() => undefined).then(() => new Promise((r) => setTimeout(r, PAUSA_MS)));
  return turno;
}

let listaPedida: Promise<string[]> | null = null;

/** Quita la coletilla de desambiguación de Yugipedia: "Kuriboh (archetype)" → "Kuriboh". */
const sinColetilla = (a: string) => a.replace(/ \((?:archetype|series)\)$/, '').trim();

/** Los arquetipos de la categoría "Archetypes" de Yugipedia (más que los de YGOPRODeck: "Reactor" no está). */
async function arquetiposDeYugipedia(): Promise<string[]> {
  const nombres: string[] = [];
  let sigue: string | undefined;
  for (let i = 0; i < 10; i++) {
    const url = new URL(YUGIPEDIA);
    const params: Record<string, string> = { action: 'query', list: 'categorymembers', cmtitle: 'Category:Archetypes', cmlimit: '500', cmnamespace: '0', format: 'json', origin: '*' };
    if (sigue) params.cmcontinue = sigue;
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await pedirYugipedia(url);
    const json = (await res.json()) as { query?: { categorymembers?: { title: string }[] }; continue?: { cmcontinue?: string } };
    nombres.push(...(json.query?.categorymembers ?? []).map((m) => sinColetilla(m.title)).filter((t) => t && t !== 'Archetype'));
    sigue = json.continue?.cmcontinue;
    if (!sigue) break;
  }
  return nombres;
}

/** Todos los arquetipos para elegir: los de YGOPRODeck (unos 670) y los de Yugipedia. */
export function listaArquetipos(): Promise<string[]> {
  if (!listaPedida) {
    const deYgo = fetch('https://db.ygoprodeck.com/api/v7/archetypes.php')
      .then((r) => (r.ok ? (r.json() as Promise<{ archetype_name: string }[]>) : Promise.reject(new Error(String(r.status)))))
      .then((lista) => lista.map((a) => a.archetype_name.trim()))
      .catch(() => [] as string[]);
    const deYp = arquetiposDeYugipedia().catch(() => [] as string[]);
    listaPedida = Promise.all([deYgo, deYp]).then(([a, b]) => {
      const todos = [...new Set([...a, ...b].filter(Boolean))].sort((x, y) => x.localeCompare(y));
      // Si fallaron las dos, se vuelve a intentar la próxima vez.
      if (todos.length === 0) listaPedida = null;
      return todos;
    });
  }
  return listaPedida;
}

/**
 * Títulos de Yugipedia con una propiedad = arquetipo. Sin las de anime, manga,
 * videojuegos… ("Nombre (anime)"). De 500 en 500: los "Number" pasan de 500
 * páginas contando las del anime, y con una sola consulta se cortaban.
 */
async function deYugipedia(propiedad: string, arquetipo: string): Promise<string[]> {
  const titulos: string[] = [];
  /*
   * Si el arquetipo se llama como una carta, en Yugipedia es "Kuriboh
   * (archetype)" (y algunas series, "X (series)"); con solo "Kuriboh" no salía
   * ninguna y quedaba lo que da YGOPRODeck. Se piden las tres formas a la vez.
   */
  const valores = [arquetipo, `${arquetipo} (archetype)`, `${arquetipo} (series)`].join('||');
  for (let offset: number | null = 0; offset != null && offset < 5000; ) {
    const url = new URL(YUGIPEDIA);
    const params = { action: 'ask', format: 'json', origin: '*', query: `[[${propiedad}::${valores}]]|limit=500|offset=${offset}` };
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await pedirYugipedia(url);
    const json = (await res.json()) as { query?: { results?: Record<string, unknown> }; 'query-continue-offset'?: number };
    titulos.push(...Object.keys(json.query?.results ?? {}));
    offset = json['query-continue-offset'] ?? null;
  }
  return titulos.map((t) => t.replace(/ \(card\)$/, '')).filter((t) => !/\)$/.test(t));
}

/**
 * Nombre para comparar: sin signos ni mayúsculas. YGOPRODeck escribe "Summon
 * Reactor SK" y Yugipedia "Summon Reactor・SK"; con el nombre tal cual, las tres
 * Reactor salían como relacionadas en vez de como miembros.
 */
const clave = (n: string) => n.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

const salidaTcg = (c: ApiCard): string | null => c.misc_info?.find((m) => m.tcg_date)?.tcg_date ?? null;

/*
 * Si una carta que no se había visto cuenta como "nueva": solo si es de verdad
 * reciente (salida en el último año, por salir o aún solo en Japón). Al añadir
 * fuentes (las relacionadas, o "Kuriboh (archetype)") aparecían de golpe cartas
 * de hace años que no son novedad.
 */
export function esReciente(x: CartaArquetipo, hoy = new Date()): boolean {
  if (x.salidaTcg == null) return true;
  const haceUnAno = new Date(hoy);
  haceUnAno.setFullYear(hoy.getFullYear() - 1);
  return x.salidaTcg >= haceUnAno.toISOString().slice(0, 10);
}

const pedidas = new Map<string, Promise<CartaArquetipo[]>>();

/** Las cartas de un arquetipo, miembros primero. Una sola vez por sesión. */
export function cartasDeArquetipo(arquetipo: string): Promise<CartaArquetipo[]> {
  let p = pedidas.get(arquetipo);
  if (!p) {
    p = (async () => {
      const [deYgo, miembrosYp, apoyoYp, relacionadasYp] = await Promise.all([
        consultarCartas(`archetype=${encodeURIComponent(arquetipo)}&misc=yes`),
        // Sin .catch: si Yugipedia no contesta, error (ver pedirYugipedia), no una lista a medias.
        deYugipedia('Archseries', arquetipo),
        deYugipedia('Archetype support', arquetipo),
        deYugipedia('Archseries related', arquetipo),
      ]);
      const porNombre = new Map(deYgo.map((c) => [clave(c.name), c]));
      const faltan = [...new Set([...miembrosYp, ...apoyoYp, ...relacionadasYp])].filter((n) => !porNombre.has(clave(n)));
      // De 30 en 30: la dirección no puede ser infinita. Los que no existen en YGOPRODeck no vuelven.
      for (let i = 0; i < faltan.length; i += 30) {
        const lote = faltan.slice(i, i + 30).join('|');
        for (const c of await consultarCartas(`name=${encodeURIComponent(lote)}&misc=yes`)) porNombre.set(clave(c.name), c);
      }
      const miembros = new Set(miembrosYp.map(clave));
      const apoyo = new Set(apoyoYp.map(clave));
      const out: CartaArquetipo[] = [];
      const vistos = new Set<number>();
      for (const [nombre, carta] of porNombre) {
        if (vistos.has(carta.id)) continue;
        vistos.add(carta.id);
        const papel: Papel = carta.archetype === arquetipo || miembros.has(nombre) ? 'miembro' : apoyo.has(nombre) ? 'apoyo' : 'relacionada';
        out.push({ carta, papel, salidaTcg: salidaTcg(carta) });
      }
      const orden: Record<Papel, number> = { miembro: 0, apoyo: 1, relacionada: 2 };
      return out.sort((a, b) => orden[a.papel] - orden[b.papel] || a.carta.name.localeCompare(b.carta.name));
    })().catch((e: unknown) => {
      pedidas.delete(arquetipo);
      throw e;
    });
    pedidas.set(arquetipo, p);
  }
  return p;
}

/*
 * Arquetipo que parece tener una carpeta: el de YGOPRODeck de sus cartas, si al
 * menos 3 cartas distintas y una cuarta parte de ellas son de él. Una carpeta
 * de "Magias" o de "Monstruos varios" no llega; una de Red-Eyes, sí.
 */
const MIN_CARTAS = 3;
const MIN_PARTE = 0.25;

/** id → arquetipos de la carta (el de YGOPRODeck y, de Yugipedia, de los que es miembro o apoyo). */
const arquetiposDe = new Map<number, Set<string>>();

/*
 * De qué arquetipos es cada carta según Yugipedia, por su contraseña (el número
 * de YGOPRODeck, a 8 cifras), de 50 en 50. Por nombre no servía: YGOPRODeck
 * escribe "Summon Reactor SK" y Yugipedia "Summon Reactor・SK". YGOPRODeck deja
 * sin arquetipo a muchas (las Reactor, Dark Flattop…), y una carpeta de Reactor
 * no se detectaba. Las relacionadas no cuentan aquí: mezclan cosas como
 * "Signature move" o "Recolored counterpart".
 */
async function deYugipediaPorCarta(ids: number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>();
  for (let i = 0; i < ids.length; i += 50) {
    const lote = ids.slice(i, i + 50).map((id) => String(id).padStart(8, '0'));
    const url = new URL(YUGIPEDIA);
    const params = { action: 'ask', format: 'json', origin: '*', query: `[[Password::${lote.join('||')}]]|?Password|?Archseries|?Archetype support|limit=500` };
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await pedirYugipedia(url);
    type Valor = { fulltext?: string } | string;
    const json = (await res.json()) as { query?: { results?: Record<string, { printouts?: Record<string, Valor[]> }> } };
    for (const [titulo, { printouts }] of Object.entries(json.query?.results ?? {})) {
      // Solo la ficha de la carta, no las de anime ni videojuegos ("… (Tag Force 6)").
      if (/\)$/.test(titulo.replace(/ \(card\)$/, ''))) continue;
      const texto = (v: Valor) => (typeof v === 'string' ? v : (v.fulltext ?? ''));
      const password = Number(texto(printouts?.Password?.[0] ?? ''));
      if (!Number.isFinite(password)) continue;
      const valores = [...(printouts?.Archseries ?? []), ...(printouts?.['Archetype support'] ?? [])].map((v) => sinColetilla(texto(v))).filter(Boolean);
      out.set(password, [...(out.get(password) ?? []), ...valores]);
    }
  }
  return out;
}

export async function arquetiposSugeridos(apiIds: number[]): Promise<{ arquetipo: string; cartas: number }[]> {
  const distintos = [...new Set(apiIds)];
  const temporales = new Map<number, Set<string>>();
  const faltan = distintos.filter((id) => !arquetiposDe.has(id));
  for (let i = 0; i < faltan.length; i += 50) {
    const lote = faltan.slice(i, i + 50);
    const cartas = await consultarCartas(`id=${lote.join(',')}`);
    let deYp = new Map<number, string[]>();
    let sinYugipedia = false;
    try {
      deYp = await deYugipediaPorCarta(cartas.map((c) => c.id));
    } catch {
      // Sin Yugipedia, solo con el arquetipo de YGOPRODeck, y sin guardarlo: se vuelve a mirar la próxima vez.
      sinYugipedia = true;
    }
    const destino = sinYugipedia ? new Map<number, Set<string>>() : arquetiposDe;
    for (const id of lote) destino.set(id, new Set());
    for (const c of cartas) {
      const suyos = new Set([...(c.archetype ? [c.archetype] : []), ...(deYp.get(c.id) ?? [])]);
      // Con todos sus números: la copia puede ir con el de otro arte.
      for (const n of [c.id, ...c.card_images.map((x) => x.id)]) destino.set(n, suyos);
    }
    if (sinYugipedia) for (const [id, suyos] of destino) temporales.set(id, suyos);
  }
  const cuenta = new Map<string, number>();
  for (const id of distintos) {
    for (const a of arquetiposDe.get(id) ?? temporales.get(id) ?? []) cuenta.set(a, (cuenta.get(a) ?? 0) + 1);
  }
  return [...cuenta]
    .filter(([, n]) => n >= MIN_CARTAS && n / distintos.length >= MIN_PARTE)
    .sort((a, b) => b[1] - a[1])
    .map(([arquetipo, cartas]) => ({ arquetipo, cartas }));
}
