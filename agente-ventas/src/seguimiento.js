// Seguimiento: un solo recordatorio amable a quien preguntó y no compró.
import { catalogo, pesos } from './catalogo.js';
import { horaBogota } from './estados.js';

const HORA = 3600_000;

// Producto del que más habló el cliente (último mencionado en el historial).
export function productoDelChat(chat) {
  const textos = (chat.historial || []).map((m) => String(m.content || '').toLowerCase()).reverse();
  for (const t of textos) {
    for (const p of catalogo.productos) {
      const claves = [p.nombre.toLowerCase().split(/[,(]/)[0].trim(), ...(p.claves || []).map((c) => c.toLowerCase())];
      if (claves.some((c) => c && c.length > 3 && t.includes(c))) return p;
    }
  }
  return null;
}

/** Devuelve los ids de chat a los que toca escribir ahora. */
export function elegirSeguimientos(chats, { ahora = Date.now(), horas = 20, pausado = () => false, permitido = () => true } = {}) {
  const { hora } = horaBogota(new Date(ahora));
  if (hora < 9 || hora >= 20) return []; // solo en horario decente
  return Object.entries(chats)
    .filter(([id, c]) => {
      if (!c.actualizado || c.compro || c.noSeguir || c.seguimiento) return false;
      if (!(c.historial || []).some((m) => m.role === 'user')) return false;
      const pasado = ahora - c.actualizado;
      // Dentro de las 24 h de WhatsApp: entre `horas` y 23 h después del último mensaje.
      if (pasado < horas * HORA || pasado > 23 * HORA) return false;
      return !pausado(id) && permitido(c.numero || '');
    })
    .map(([id]) => id);
}

export function textoSeguimiento(chat) {
  const nombre = (chat.nombre || '').split(' ')[0];
  const hola = nombre ? `¡Hola, ${nombre}! 👋` : '¡Hola! 👋';
  if (chat.borrador) {
    return `${hola}\nTu pedido de *${chat.borrador.producto || 'tu producto'}* sigue apartado.\n\n¿Te lo confirmo para enviarlo? Solo responde *SÍ* y sale hoy mismo.`;
  }
  const p = productoDelChat(chat);
  if (p) {
    return `${hola}\nAyer me preguntaste por el *${p.nombre}*.\nTodavía lo tengo disponible a *${pesos(p.precio)}*:\n\n• 🚚 Envío gratis\n• 💳 Pagas cuando te llega\n\n¿Te lo aparto?`;
  }
  return `${hola}\n¿Te quedó alguna duda de nuestros productos?\nRecuerda: envío gratis y pagas cuando te llega. Aquí estoy para ayudarte 🙌`;
}
