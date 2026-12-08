import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';

export const catalogo = JSON.parse(fs.readFileSync(path.join(RAIZ, 'src', 'catalogo.json'), 'utf8'));

export const pesos = (n) => '$' + Math.round(n).toLocaleString('es-CO').replace(/,/g, '.');

export function buscarProducto(id) {
  return catalogo.productos.find((p) => p.id === String(id) || p.dropi_id === String(id));
}

export function textoCatalogo() {
  return catalogo.productos
    .map((p) => {
      const op = p.opciones.length ? ` Opciones: ${p.opciones.join(', ')}.` : '';
      return `- [${p.id}] ${p.nombre} · ${pesos(p.precio)}. ${p.descripcion}${op}`;
    })
    .join('\n');
}

export function fotosDe(id) {
  const dir = path.join(RAIZ, 'fotos', String(id));
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
    .sort()
    .slice(0, 3)
    .map((f) => path.join(dir, f));
}

// Descarga (una sola vez) las fotos de la tienda a fotos/<id>/ para mandarlas por WhatsApp.
export async function descargarFotos({ fetchFn = fetch, log = console.log } = {}) {
  let nuevas = 0;
  for (const p of catalogo.productos) {
    const dir = path.join(RAIZ, 'fotos', p.id);
    fs.mkdirSync(dir, { recursive: true });
    if (fotosDe(p.id).length) continue;
    for (const [i, url] of (p.fotos || []).entries()) {
      try {
        const r = await fetchFn(url, { signal: AbortSignal.timeout(30_000) });
        if (!r.ok) continue;
        const ext = (url.split('?')[0].match(/\.(jpe?g|png)$/i) || ['.jpg'])[0].toLowerCase();
        fs.writeFileSync(path.join(dir, `${i + 1}${ext}`), Buffer.from(await r.arrayBuffer()));
        nuevas++;
      } catch { /* sin internet: se intenta en el próximo arranque */ }
    }
  }
  if (nuevas) log(`🖼️  Descargué ${nuevas} fotos de productos.`);
}
