// Estados de WhatsApp automáticos: publica productos del catálogo varias veces al día.
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ, config, soloDigitos } from './config.js';
import { catalogo, pesos, fotosDe } from './catalogo.js';

const DATOS = path.join(RAIZ, 'datos');
const ARCHIVO_CONTACTOS = path.join(DATOS, 'contactos.json');
const ARCHIVO_ESTADOS = path.join(DATOS, 'estados.json');

const leer = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };

// ---------- contactos (a quién se le muestra el estado) ----------
const contactos = new Set(leer(ARCHIVO_CONTACTOS, []));
let timerGuardar = null;
export function agregarContactos(jids) {
  let nuevos = 0;
  for (const j of jids) {
    const num = soloDigitos(String(j || '').split('@')[0].split(':')[0]);
    if (!/@s\.whatsapp\.net$/.test(String(j)) || num.length < 8) continue;
    const jid = `${num}@s.whatsapp.net`;
    if (!contactos.has(jid)) { contactos.add(jid); nuevos++; }
  }
  if (nuevos) {
    clearTimeout(timerGuardar);
    timerGuardar = setTimeout(() => fs.writeFileSync(ARCHIVO_CONTACTOS, JSON.stringify([...contactos])), 2000);
  }
  return nuevos;
}
export const totalContactos = () => contactos.size;
export const listaContactos = () => [...contactos];

// ---------- textos ----------
export function enlaceWhatsApp(numeroNegocio, producto) {
  const texto = encodeURIComponent(`Hola, me interesa: ${producto.nombre}`);
  return `https://wa.me/${numeroNegocio}?text=${texto}`;
}
export function textoEstado(producto, numeroNegocio) {
  const lineas = [
    `🔥 *${producto.nombre}*`,
    '',
    producto.descripcion,
    '',
    `💵 *${pesos(producto.precio)}*`,
    '🚚 Envío GRATIS a toda Colombia',
    '💳 Pagas cuando te llega',
  ];
  if (producto.opciones?.length) lineas.splice(3, 0, `Colores: ${producto.opciones.join(', ')}`);
  if (numeroNegocio) lineas.push('', `👉 Pídelo aquí: ${enlaceWhatsApp(numeroNegocio, producto)}`);
  else lineas.push('', '👉 Respóndeme este estado y te lo aparto');
  return lineas.join('\n');
}

// ---------- programación ----------
export const horasEstados = () => (config.estadosHoras.length ? config.estadosHoras : [9, 13, 19]);
export function horaBogota(fecha = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(fecha).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) % 24 };
}
export function tocaPublicar(registro, fecha = new Date()) {
  const { dia, hora } = horaBogota(fecha);
  if (!horasEstados().includes(hora)) return null;
  const marca = `${dia} ${hora}`;
  return registro.publicados?.includes(marca) ? null : marca;
}
export function siguienteProducto(registro) {
  const prods = catalogo.productos.filter((p) => fotosDe(p.id).length || p.fotos?.length);
  if (!prods.length) return null;
  const i = (registro.siguiente || 0) % prods.length;
  return { producto: prods[i], siguiente: (i + 1) % prods.length };
}
export function vistaPrevia(numeroNegocio, cuantos = 3) {
  const reg = leer(ARCHIVO_ESTADOS, {});
  const out = [];
  let r = { ...reg };
  for (let k = 0; k < cuantos; k++) {
    const s = siguienteProducto(r);
    if (!s) break;
    out.push({ id: s.producto.id, nombre: s.producto.nombre, foto: s.producto.fotos?.[0] || '', texto: textoEstado(s.producto, numeroNegocio) });
    r = { ...r, siguiente: s.siguiente };
  }
  return out;
}
export function infoEstados() {
  const reg = leer(ARCHIVO_ESTADOS, {});
  return { activo: config.estadosAuto, horas: horasEstados(), contactos: contactos.size, ultimo: reg.ultimo || null, total: reg.total || 0 };
}

// publicar(producto, texto, foto) -> Promise; la da whatsapp.js
export async function publicarSiguiente(publicar, numeroNegocio, marca = '') {
  const reg = leer(ARCHIVO_ESTADOS, {});
  const s = siguienteProducto(reg);
  if (!s) throw new Error('No hay productos con foto');
  const foto = fotosDe(s.producto.id)[0] || s.producto.fotos[0];
  await publicar(s.producto, textoEstado(s.producto, numeroNegocio), foto);
  const publicados = [...(reg.publicados || []), ...(marca ? [marca] : [])].slice(-30);
  const nuevo = { ...reg, siguiente: s.siguiente, publicados, total: (reg.total || 0) + 1, ultimo: { t: Date.now(), producto: s.producto.nombre } };
  fs.mkdirSync(DATOS, { recursive: true });
  fs.writeFileSync(ARCHIVO_ESTADOS, JSON.stringify(nuevo, null, 2));
  return s.producto;
}
export function marcarRevisado(marca) {
  const reg = leer(ARCHIVO_ESTADOS, {});
  reg.publicados = [...(reg.publicados || []), marca].slice(-30);
  fs.writeFileSync(ARCHIVO_ESTADOS, JSON.stringify(reg, null, 2));
}
export const registroEstados = () => leer(ARCHIVO_ESTADOS, {});
