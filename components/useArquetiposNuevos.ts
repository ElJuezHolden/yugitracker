import { useEffect, useMemo, useState } from 'react';
import type { Folder } from '../types';
import { cartasDeArquetipo, esReciente } from '../services/arquetipos';

/*
 * Cuántas cartas nuevas hay en los arquetipos que siguen las carpetas (las que
 * no estaban la última vez que se miraron). Se comprueba un rato después de
 * abrir la web, sin prisa, y con lo que se pidió ya no se vuelve a pedir en la
 * sesión. Las de solo Japón no cuentan: aún no se pueden comprar aquí.
 */
export function useArquetiposNuevos(carpetas: Folder[]): number {
  const seguidos = useMemo(
    () => carpetas.flatMap((f) => (f.arquetipos ?? []).map((a) => ({ arquetipo: a, vistos: f.arquetiposVistos?.[a], ocultas: f.arquetiposOcultas }))),
    [carpetas],
  );
  const [nuevas, setNuevas] = useState(0);
  useEffect(() => {
    if (seguidos.length === 0) return;
    let vivo = true;
    const t = setTimeout(async () => {
      let total = 0;
      for (const { arquetipo, vistos, ocultas } of seguidos) {
        if (!vistos) continue; // Aún no se ha mirado: todas cuentan como vistas al abrirlo.
        try {
          // Las ocultas en la carpeta tampoco avisan.
          const ya = new Set([...vistos, ...(ocultas ?? [])]);
          total += (await cartasDeArquetipo(arquetipo)).filter((x) => x.salidaTcg != null && esReciente(x) && !ya.has(x.carta.id)).length;
        } catch {
          // Sin conexión con las fuentes: se mira la próxima vez.
        }
      }
      if (vivo) setNuevas(total);
    }, 4000);
    return () => {
      vivo = false;
      clearTimeout(t);
    };
  }, [seguidos]);
  return seguidos.length === 0 ? 0 : nuevas;
}
