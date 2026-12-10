// Oficina virtual: un gerente IA revisa el negocio y reparte el trabajo del día entre los puestos.
// Los puestos IA (Ventas, Marketing, Pedidos, Finanzas) trabajan solos; lo que necesita manos humanas
// queda como "tus tareas de hoy", en orden de lo que más vende.
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';
import { catalogo, buscarProducto, pesos } from './catalogo.js';
import { horaBogota } from './estados.js';

const ARCHIVO = (dir) => path.join(dir, 'oficina.json');
const META_MES = 1_000_000;
// Orden de publicación desde el 10-dic-2026 (combo moto y ventilador ya se publicaron el 9).
const PRIORIDAD = ['4', '7', '3', '6', '2', '5', '9', '1', '8'];
const INICIO = Date.UTC(2026, 11, 10);

const diaCO = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });

export function leerHechas(dir = path.join(RAIZ, 'datos')) {
  try { return JSON.parse(fs.readFileSync(ARCHIVO(dir), 'utf8')); } catch { return {}; }
}
export function marcarTarea(id, hecho, ahora = new Date(), dir = path.join(RAIZ, 'datos')) {
  const todo = leerHechas(dir);
  const dia = diaCO(ahora);
  const set = new Set(todo[dia] || []);
  hecho ? set.add(String(id)) : set.delete(String(id));
  const dias = Object.keys(todo).sort().slice(-13);
  const nuevo = Object.fromEntries(dias.filter((d) => d !== dia).map((d) => [d, todo[d]]));
  nuevo[dia] = [...set];
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(ARCHIVO(dir), JSON.stringify(nuevo, null, 1));
  return { ok: true };
}

export function gananciaPedido(p, flete = catalogo.flete_estimado || 15000) {
  const costo = p.items.reduce((s, i) => s + (buscarProducto(i.id)?.costo || 0) * i.cantidad, 0);
  return p.total - costo - flete;
}

export function productoDelDia(ahora = new Date(), desfase = 0) {
  const n = Math.round((new Date(diaCO(ahora)).getTime() - INICIO) / 86400000) * 2 + desfase;
  return buscarProducto(PRIORIDAD[((n % PRIORIDAD.length) + PRIORIDAD.length) % PRIORIDAD.length]);
}

/** datos: { pedidos, chats, vivo: {conexion}, respondiendo, estados: {activo, horas, total, ultimo} } */
export function armarOficina(datos, ahora = new Date(), hechas = {}) {
  const { pedidos = [], chats = [], vivo = {}, respondiendo = true, estados = {} } = datos;
  const hoy = diaCO(ahora);
  const mes = hoy.slice(0, 7);
  const listas = new Set(hechas[hoy] || []);
  const flete = catalogo.flete_estimado || 15000;
  const tareas = [];
  const tarea = (id, puesto, texto, detalle, prioridad) => tareas.push({ id, puesto, texto, detalle, prioridad, hecha: listas.has(id) });

  // ---------- Ventas (Nea) ----------
  const conectada = vivo.conexion === 'conectado';
  const chatsHoy = chats.filter((c) => c.actualizado && diaCO(c.actualizado) === hoy);
  const esperando = chats.filter((c) => c.esperandoSi);
  const pausados = chats.filter((c) => c.pausado);
  if (!conectada) tarea('wa-conectar', 'ventas', 'Reconectar WhatsApp de Nea', 'Abre Ajustes y escanea el QR: sin esto nadie recibe respuesta.', 0);
  for (const c of pausados.slice(0, 5)) tarea(`chat-${c.id}`, 'ventas', `Atender a ${c.nombre || c.numero || 'un cliente'}`, 'Nea pausó este chat para que respondas tú.', 1);
  const ventas = {
    id: 'ventas', nombre: 'Nea', cargo: 'Asesora de ventas', ia: true,
    estado: !conectada || !respondiendo ? 'alerta' : chatsHoy.length ? 'trabajando' : 'esperando',
    actividad: !conectada ? 'Desconectada de WhatsApp' : !respondiendo ? 'Respuestas apagadas' : chatsHoy.length ? `Atendió ${chatsHoy.length} chats hoy` : 'Esperando mensajes',
    kpis: [['Chats hoy', chatsHoy.length], ['Esperando SÍ', esperando.length], ['Para ti', pausados.length]],
  };

  // ---------- Pedidos ----------
  const porCrear = pedidos.filter((p) => p.estado === 'confirmado');
  const enCamino = pedidos.filter((p) => ['creado en Dropi', 'enviado'].includes(p.estado));
  const atrasados = enCamino.filter((p) => ahora - new Date(p.fecha) > 6 * 86400000);
  for (const p of porCrear) tarea(`dropi-${p.id}`, 'pedidos', `Crear en Dropi el pedido de ${p.nombre}`, `${p.items.map((i) => `${i.cantidad} x ${i.nombre}`).join(', ')} · ${pesos(p.total)} · ${p.ciudad}`, 0);
  for (const p of atrasados) tarea(`guia-${p.id}`, 'pedidos', `Revisar la guía de ${p.nombre}`, 'Lleva más de 6 días en camino: llama al cliente y revisa Dropi.', 2);
  const pedidosPuesto = {
    id: 'pedidos', nombre: 'Logística', cargo: 'Pedidos y envíos', ia: true,
    estado: porCrear.length ? 'alerta' : enCamino.length ? 'trabajando' : 'esperando',
    actividad: porCrear.length ? `${porCrear.length} pedido(s) por crear en Dropi` : enCamino.length ? `${enCamino.length} pedido(s) en camino` : 'Sin pedidos pendientes',
    kpis: [['Por crear', porCrear.length], ['En camino', enCamino.length], ['Atrasados', atrasados.length]],
  };

  // ---------- Marketing ----------
  const p1 = productoDelDia(ahora), p2 = productoDelDia(ahora, 1);
  tarea(`mkt-${hoy}-${p1.id}`, 'marketing', `Publicar ${p1.nombre} en Marketplace y 10 grupos`, `${pesos(p1.precio)} · Sincelejo · "Envío GRATIS a toda Colombia. Pagas cuando te llega."`, 3);
  tarea(`mkt-${hoy}-${p2.id}`, 'marketing', `Publicar ${p2.nombre} en Marketplace`, `${pesos(p2.precio)} · comparte en grupos distintos a los de la mañana`, 5);
  tarea(`video-${hoy}`, 'marketing', 'Subir el video del día a TikTok y Reels', `Producto: ${p1.nombre}. Responde los comentarios llevando la gente al WhatsApp.`, 4);
  const horas = estados.horas || [];
  const { hora } = horaBogota(ahora);
  const proxima = horas.find((h) => h > hora);
  const marketing = {
    id: 'marketing', nombre: 'Marketing', cargo: 'Publicidad y estados', ia: true,
    estado: estados.activo ? 'trabajando' : 'esperando',
    actividad: estados.activo ? (proxima != null ? `Próximo estado a las ${proxima}:00` : 'Estados de hoy listos') : 'Estados automáticos apagados',
    kpis: [['Estados publicados', estados.total || 0], ['Producto del día', p1.nombre.split(' ').slice(0, 2).join(' ')]],
  };

  // ---------- Finanzas ----------
  const delMes = pedidos.filter((p) => diaCO(p.fecha).startsWith(mes));
  const entregados = delMes.filter((p) => p.estado === 'entregado');
  const devueltos = delMes.filter((p) => p.estado === 'devuelto');
  const enCurso = delMes.filter((p) => ['confirmado', 'creado en Dropi', 'enviado'].includes(p.estado));
  const real = entregados.reduce((s, p) => s + gananciaPedido(p, flete), 0) - devueltos.length * flete;
  const esperada = Math.round(real + enCurso.reduce((s, p) => s + 0.8 * gananciaPedido(p, flete) - 0.2 * flete, 0));
  const tasaEntrega = entregados.length + devueltos.length ? Math.round((entregados.length / (entregados.length + devueltos.length)) * 100) : null;
  if (new Date(ahora).getDay() === 1) tarea(`pagos-${hoy}`, 'finanzas', 'Revisar pagos y saldo en Dropi', 'Compara lo entregado con lo que Dropi te pagó.', 6);
  const finanzas = {
    id: 'finanzas', nombre: 'Finanzas', cargo: 'Ganancias y meta', ia: true,
    estado: tasaEntrega !== null && tasaEntrega < 75 ? 'alerta' : delMes.length ? 'trabajando' : 'esperando',
    actividad: `Meta del mes: ${Math.min(100, Math.round((Math.max(0, real) / META_MES) * 100))}% de ${pesos(META_MES)}`,
    kpis: [['Ganancia real', pesos(real)], ['Esperada', pesos(esperada)], ['Entregas', tasaEntrega === null ? '—' : `${tasaEntrega}%`]],
  };

  // ---------- Gerencia ----------
  let foco;
  if (!conectada) foco = 'Nea está desconectada: reconectar WhatsApp es lo primero, sin eso no hay ventas.';
  else if (porCrear.length) foco = `Hay ${porCrear.length} pedido(s) esperando: créalos en Dropi antes de cualquier otra cosa.`;
  else if (pausados.length) foco = `${pausados.length} cliente(s) esperan que les respondas tú.`;
  else if (chatsHoy.length < 10) foco = 'Falta gente que vea los productos: hoy lo más importante es publicar y subir el video.';
  else if (esperando.length >= 3) foco = `${esperando.length} clientes casi compran: Nea les hará seguimiento; revisa precio y fotos si no responden.`;
  else foco = 'Todo en orden: repite lo que trajo más mensajes y prueba un producto nuevo.';
  tareas.sort((a, b) => a.prioridad - b.prioridad);
  const hechasN = tareas.filter((t) => t.hecha).length;
  const gerencia = {
    id: 'gerencia', nombre: 'Gerente', cargo: 'Dirige la oficina', ia: true,
    estado: tareas.some((t) => t.prioridad === 0 && !t.hecha) ? 'alerta' : 'trabajando',
    actividad: `Repartió ${tareas.length} tareas · ${hechasN} hechas`,
    kpis: [['Tareas', tareas.length], ['Hechas', hechasN]],
  };

  return { fecha: hoy, foco, puestos: [gerencia, ventas, marketing, pedidosPuesto, finanzas], tareas };
}

export function resumenWhatsApp(of) {
  const pend = of.tareas.filter((t) => !t.hecha).slice(0, 6);
  return `🏢 *Oficina The Neas · plan de hoy*\n\n🎯 ${of.foco}\n\n` +
    (pend.length ? pend.map((t, i) => `${i + 1}. ${t.texto}`).join('\n') : 'No hay tareas pendientes. ¡Buen trabajo!') +
    `\n\n---\nMira la oficina completa en el tablero (pestaña *Oficina*).`;
}
