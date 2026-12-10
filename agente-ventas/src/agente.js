// El "cerebro" del vendedor: decide qué responder y usa herramientas para pedidos.
import { chat } from './llm.js';
import { promptSistema } from './prompt.js';
import { buscarProducto, fotosDe } from './catalogo.js';
import { armarPedido, mensajeConfirmacion, mensajeDueno, guardarCsv } from './pedidos.js';
import { config } from './config.js';

const HERRAMIENTAS = [
  {
    type: 'function',
    function: {
      name: 'enviar_fotos',
      description: 'Envía al cliente las fotos de un producto del catálogo.',
      parameters: { type: 'object', properties: { producto_id: { type: 'string', description: 'Número del producto entre corchetes, ej. "8"' } }, required: ['producto_id'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'guardar_pedido',
      description: 'Guarda el pedido cuando ya tienes todos los datos. El sistema le envía al cliente el resumen para que confirme con SÍ.',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                producto_id: { type: 'string' },
                cantidad: { type: 'integer' },
                opcion: { type: 'string', description: 'Color u opción, si el producto tiene' },
              },
              required: ['producto_id', 'cantidad'],
            },
          },
          nombre: { type: 'string', description: 'Nombre completo' },
          celular: { type: 'string' },
          departamento: { type: 'string' },
          ciudad: { type: 'string', description: 'Ciudad o municipio' },
          direccion: { type: 'string' },
          barrio: { type: 'string' },
          referencia: { type: 'string', description: 'Punto de referencia (opcional)' },
        },
        required: ['items', 'nombre', 'celular', 'departamento', 'ciudad', 'direccion', 'barrio'],
      },
    },
  },
  {
    type: 'function',
    function: { name: 'confirmar_pedido', description: 'Úsala solo cuando el cliente respondió SÍ al resumen del pedido.', parameters: { type: 'object', properties: {} } },
  },
  {
    type: 'function',
    function: { name: 'cancelar_pedido', description: 'El cliente ya no quiere el pedido.', parameters: { type: 'object', properties: { motivo: { type: 'string' } } } },
  },
  {
    type: 'function',
    function: {
      name: 'pasar_a_humano',
      description: 'Avisa a la encargada para que atienda ella este chat (reclamos, estado de pedidos, mayoristas, dudas sin respuesta).',
      parameters: { type: 'object', properties: { motivo: { type: 'string' } }, required: ['motivo'] },
    },
  },
];

export class Agente {
  /**
   * acciones: { enviarTexto(chatId, texto), enviarFoto(chatId, ruta, pie), avisarDueno(texto) }
   */
  constructor({ estado, acciones, chatFn = chat, dirDatos }) {
    this.estado = estado;
    this.acciones = acciones;
    this.chatFn = chatFn;
    this.dirDatos = dirDatos;
  }

  async responder(chatId, textoCliente, { numero = '' } = {}) {
    const c = this.estado.chat(chatId);
    c.historial.push({ role: 'user', content: textoCliente });
    const contexto = [];
    if (c.borrador) contexto.push(`(Nota interna: hay un pedido esperando el SÍ del cliente: ${JSON.stringify(c.borrador)})`);
    const mensajes = [
      { role: 'system', content: promptSistema() + (contexto.length ? '\n\n' + contexto.join('\n') : '') },
      ...c.historial.slice(-config.maxHistorial),
    ];

    let enviado = false;
    for (let vuelta = 0; vuelta < 5; vuelta++) {
      const { mensaje } = await this.chatFn(mensajes, HERRAMIENTAS);
      const llamadas = mensaje.tool_calls || [];
      if (!llamadas.length) {
        if (mensaje.content) await this._decir(chatId, mensaje.content);
        break;
      }
      mensajes.push({ role: 'assistant', content: mensaje.content || null, tool_calls: llamadas });
      let terminar = false;
      for (const ll of llamadas) {
        let args = {};
        try { args = JSON.parse(ll.function.arguments || '{}'); } catch { /* argumentos rotos */ }
        const r = await this._herramienta(ll.function.name, args, chatId, numero);
        if (r.terminar) terminar = true;
        mensajes.push({ role: 'tool', tool_call_id: ll.id, content: r.resultado });
      }
      if (terminar) { enviado = true; break; }
    }
    c.historial = c.historial.slice(-40);
    this.estado.guardar();
    return enviado;
  }

  async _decir(chatId, texto) {
    const c = this.estado.chat(chatId);
    c.historial.push({ role: 'assistant', content: texto });
    for (const parte of partirMensaje(texto)) await this.acciones.enviarTexto(chatId, parte);
  }

  async _herramienta(nombre, args, chatId, numero) {
    const c = this.estado.chat(chatId);
    switch (nombre) {
      case 'enviar_fotos': {
        const p = buscarProducto(args.producto_id);
        if (!p) return { resultado: 'Ese producto no existe.' };
        const fotos = fotosDe(p.id);
        if (!fotos.length) return { resultado: 'No hay fotos guardadas de ese producto. Dile al cliente que en un momento se las envía la encargada, y descríbelo mientras.' };
        for (const [i, f] of fotos.entries()) await this.acciones.enviarFoto(chatId, f, i === 0 ? p.nombre : '');
        c.historial.push({ role: 'assistant', content: `(Envié ${fotos.length} fotos de ${p.nombre})` });
        return { resultado: `Fotos enviadas (${fotos.length}). Ahora escribe un mensaje corto invitando a pedirlo.` };
      }
      case 'guardar_pedido': {
        const r = armarPedido(args);
        if (r.error) return { resultado: r.error };
        c.borrador = r.pedido;
        c.nombre = r.pedido.nombre;
        await this._decir(chatId, mensajeConfirmacion(r.pedido));
        return { resultado: 'Resumen enviado. Espera la respuesta del cliente.', terminar: true };
      }
      case 'confirmar_pedido': {
        if (!c.borrador) return { resultado: 'No hay pedido pendiente. Si el cliente quiere comprar, toma los datos y usa guardar_pedido.' };
        const p = c.borrador;
        c.borrador = null;
        c.compro = Date.now();
        guardarCsv(p, chatId, this.dirDatos);
        await this.acciones.avisarDueno(mensajeDueno(p, chatId, numero));
        c.historial.push({ role: 'assistant', content: '(Pedido confirmado y registrado)' });
        return { resultado: 'Pedido registrado. Agradece al cliente en un mensaje corto y dile que le avisaremos cuando salga el envío.' };
      }
      case 'cancelar_pedido': {
        c.borrador = null;
        c.noSeguir = true;
        await this.acciones.avisarDueno(`❌ Cliente ${numero || chatId} canceló su pedido. Motivo: ${args.motivo || 'no dijo'}`);
        return { resultado: 'Pedido cancelado. Responde amable y deja la puerta abierta.' };
      }
      case 'pasar_a_humano': {
        this.estado.pausar(chatId, config.pausaManualMin);
        await this.acciones.avisarDueno(`🙋 Un cliente necesita que lo atiendas tú (${numero || chatId}).\nMotivo: ${args.motivo || ''}\nEl bot quedó en pausa en ese chat ${config.pausaManualMin} min. Para reactivarlo escribe aquí: #activar ${numero || ''}`);
        return { resultado: 'Avisado a la encargada. Dile al cliente, en un mensaje corto, que ya lo comunicas con ella y que le responde en breve.' };
      }
      default:
        return { resultado: 'Herramienta desconocida.' };
    }
  }
}

// Limpia el formato para WhatsApp y separa en varios mensajes (máx. 3) donde la IA puso "---".
export function partirMensaje(texto) {
  const limpio = String(texto || '')
    .replace(/\*\*(.+?)\*\*/g, '*$1*') // **negrita** -> *negrita*
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const partes = limpio.split(/\n\s*-{3,}\s*\n|^\s*-{3,}\s*$/m).map((p) => p.trim()).filter(Boolean);
  if (partes.length <= 3) return partes;
  return [...partes.slice(0, 2), partes.slice(2).join('\n\n')];
}
