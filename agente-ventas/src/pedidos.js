import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';
import { buscarProducto, pesos, descuentoCombos } from './catalogo.js';

const CAMPOS = ['nombre', 'celular', 'departamento', 'ciudad', 'direccion', 'barrio'];

// Valida los datos del pedido y calcula el total con los precios del catálogo.
export function armarPedido(args) {
  const faltan = CAMPOS.filter((c) => !String(args[c] || '').trim());
  const items = [];
  for (const it of args.items || []) {
    const p = buscarProducto(it.producto_id);
    if (!p) return { error: `El producto "${it.producto_id}" no existe en el catálogo.` };
    const cantidad = Math.max(1, Math.min(10, parseInt(it.cantidad || 1, 10) || 1));
    let opcion = String(it.opcion || '').trim().toLowerCase();
    if (p.opciones.length) {
      if (!opcion) faltan.push(`color/opción de "${p.nombre}" (${p.opciones.join(', ')})`);
      else if (!p.opciones.includes(opcion)) return { error: `"${opcion}" no es una opción de ${p.nombre}. Opciones: ${p.opciones.join(', ')}.` };
    } else opcion = '';
    items.push({ id: p.id, dropi_id: p.dropi_id, nombre: p.nombre, opcion, cantidad, precio: p.precio });
  }
  if (!items.length) faltan.push('producto');
  const cel = String(args.celular || '').replace(/\D/g, '').replace(/^57(?=3\d{9}$)/, '');
  if (cel && !/^3\d{9}$/.test(cel) && !/^60\d{8}$/.test(cel)) return { error: 'El celular debe tener 10 dígitos y empezar por 3 (ej. 3001234567).' };
  if (faltan.length) return { error: `Faltan datos: ${faltan.join(', ')}. Pídeselos al cliente.` };
  const descuento = descuentoCombos(items);
  const total = items.reduce((s, i) => s + i.precio * i.cantidad, 0) - descuento;
  return {
    pedido: {
      items,
      ...(descuento ? { descuento } : {}),
      total,
      nombre: args.nombre.trim(),
      celular: cel,
      departamento: args.departamento.trim(),
      ciudad: args.ciudad.trim(),
      direccion: args.direccion.trim(),
      barrio: args.barrio.trim(),
      referencia: String(args.referencia || '').trim(),
    },
  };
}

const lineaItems = (p) =>
  p.items.map((i) => `• ${i.cantidad} x ${i.nombre}${i.opcion ? ` (${i.opcion})` : ''} · ${pesos(i.precio * i.cantidad)}`).join('\n') +
  (p.descuento ? `\n• Descuento promo 2 por: -${pesos(p.descuento)}` : '');

export function mensajeConfirmacion(p) {
  return (
    `Listo ${p.nombre.split(' ')[0]}, te confirmo tu pedido 📦\n\n${lineaItems(p)}\n*Total a pagar al recibir: ${pesos(p.total)}* (envío gratis)\n\n` +
    `📍 ${p.direccion}, barrio ${p.barrio}${p.referencia ? ` (${p.referencia})` : ''}, ${p.ciudad}, ${p.departamento}\n📱 ${p.celular}\n\n` +
    `Llega en 2 a 5 días hábiles y pagas en efectivo cuando lo recibas. ¿Me confirmas con un *SÍ* que vas a estar pendiente para recibirlo? 🙏`
  );
}

export function mensajeDueno(p, chatId, numero) {
  return (
    `🛒 *PEDIDO CONFIRMADO* (créalo en Dropi o revisa Shopify)\n\n${lineaItems(p)}\nTotal contra entrega: ${pesos(p.total)}\n` +
    `IDs Dropi: ${p.items.map((i) => i.dropi_id).join(', ')}\n\n` +
    `Cliente: ${p.nombre}\nCel: ${p.celular}\nDirección: ${p.direccion}, barrio ${p.barrio}${p.referencia ? ` (${p.referencia})` : ''}\n${p.ciudad}, ${p.departamento}\n` +
    `Chat de WhatsApp: ${numero || chatId}`
  );
}

export function guardarCsv(p, chatId, dir = path.join(RAIZ, 'datos')) {
  fs.mkdirSync(dir, { recursive: true });
  const archivo = path.join(dir, 'pedidos.csv');
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  if (!fs.existsSync(archivo)) {
    fs.writeFileSync(archivo, '﻿' + ['fecha', 'nombre', 'celular', 'departamento', 'ciudad', 'direccion', 'barrio', 'referencia', 'productos', 'ids_dropi', 'total', 'chat', 'estado'].join(';') + '\n');
  }
  const fila = [
    new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' }),
    p.nombre, p.celular, p.departamento, p.ciudad, p.direccion, p.barrio, p.referencia,
    p.items.map((i) => `${i.cantidad}x ${i.nombre}${i.opcion ? ` (${i.opcion})` : ''}`).join(' + '),
    p.items.map((i) => i.dropi_id).join(' '),
    p.total, chatId, 'confirmado - falta crear en Dropi',
  ];
  fs.appendFileSync(archivo, fila.map(esc).join(';') + '\n');
  // Copia en JSON para el tablero de la aplicación.
  const json = path.join(dir, 'pedidos.json');
  const lista = leerPedidos(dir);
  lista.push({ id: 'P' + Date.now().toString(36).toUpperCase(), fecha: new Date().toISOString(), chat: chatId, estado: 'confirmado', ...p });
  fs.writeFileSync(json, JSON.stringify(lista, null, 1));
  return archivo;
}

export function leerPedidos(dir = path.join(RAIZ, 'datos')) {
  const json = path.join(dir, 'pedidos.json');
  try { return JSON.parse(fs.readFileSync(json, 'utf8')); } catch { return []; }
}

export const ESTADOS_PEDIDO = ['confirmado', 'creado en Dropi', 'enviado', 'entregado', 'devuelto', 'cancelado'];

export function cambiarEstadoPedido(id, estado, dir = path.join(RAIZ, 'datos')) {
  if (!ESTADOS_PEDIDO.includes(estado)) throw new Error('Estado no válido');
  const lista = leerPedidos(dir);
  const p = lista.find((x) => x.id === id);
  if (!p) throw new Error('Pedido no encontrado');
  p.estado = estado;
  p.actualizado = new Date().toISOString();
  fs.writeFileSync(path.join(dir, 'pedidos.json'), JSON.stringify(lista, null, 1));
  return p;
}

// Números para el tablero: ventas, pedidos por día y productos más pedidos.
export function metricas(pedidos, chats, ahora = new Date()) {
  const diaCO = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  const hoy = diaCO(ahora);
  const validos = pedidos.filter((p) => !['cancelado', 'devuelto'].includes(p.estado));
  const dias = [];
  for (let i = 6; i >= 0; i--) {
    const d = diaCO(new Date(ahora.getTime() - i * 86400000));
    const delDia = validos.filter((p) => diaCO(p.fecha) === d);
    dias.push({ dia: d, pedidos: delDia.length, ventas: delDia.reduce((s, p) => s + p.total, 0) });
  }
  const porProducto = {};
  for (const p of validos) for (const it of p.items) {
    porProducto[it.nombre] ??= { nombre: it.nombre, unidades: 0, ventas: 0 };
    porProducto[it.nombre].unidades += it.cantidad;
    porProducto[it.nombre].ventas += it.cantidad * it.precio;
  }
  const porEstado = {};
  for (const p of pedidos) porEstado[p.estado] = (porEstado[p.estado] || 0) + 1;
  const conversaciones = chats.length;
  return {
    conversaciones,
    conversacionesHoy: chats.filter((c) => c.actualizado && diaCO(c.actualizado) === hoy).length,
    pedidos: validos.length,
    pedidosHoy: validos.filter((p) => diaCO(p.fecha) === hoy).length,
    ventas: validos.reduce((s, p) => s + p.total, 0),
    ventasHoy: validos.filter((p) => diaCO(p.fecha) === hoy).reduce((s, p) => s + p.total, 0),
    ticketPromedio: validos.length ? Math.round(validos.reduce((s, p) => s + p.total, 0) / validos.length) : 0,
    conversion: conversaciones ? Math.min(100, Math.round((validos.length / conversaciones) * 100)) : 0,
    esperandoSi: chats.filter((c) => c.esperandoSi).length,
    porDia: dias,
    topProductos: Object.values(porProducto).sort((a, b) => b.unidades - a.unidades).slice(0, 5),
    porEstado,
  };
}
