import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Estado } from '../src/estado.js';
import { Agente } from '../src/agente.js';
import { armarPedido, mensajeConfirmacion } from '../src/pedidos.js';
import { chat } from '../src/llm.js';
import { promptSistema } from '../src/prompt.js';

const datos = {
  items: [{ producto_id: '8', cantidad: 1 }],
  nombre: 'Carlos Pérez', celular: '300 123 4567', departamento: 'Sucre', ciudad: 'Sincelejo', direccion: 'Cra 20 # 15-30', barrio: 'La Ford',
};

const llamada = (nombre, args = {}) => ({ content: null, tool_calls: [{ id: 'c' + Math.random(), type: 'function', function: { name: nombre, arguments: JSON.stringify(args) } }] });

function montar(guion) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neas-test-'));
  const salida = { textos: [], avisos: [], fotos: [] };
  let i = 0;
  const vistos = [];
  const agente = new Agente({
    estado: new Estado(dir),
    dirDatos: dir,
    chatFn: async (mensajes) => { vistos.push(mensajes); return { mensaje: guion[i++] ?? { content: 'ok' } }; },
    acciones: {
      enviarTexto: async (_c, t) => salida.textos.push(t),
      enviarFoto: async (_c, f) => salida.fotos.push(f),
      avisarDueno: async (t) => salida.avisos.push(t),
    },
  });
  return { agente, salida, dir, vistos };
}

test('precio y total salen del catálogo, no de la IA', () => {
  const r = armarPedido({ ...datos, items: [{ producto_id: '8', cantidad: 2 }, { producto_id: '9', cantidad: 1 }] });
  assert.equal(r.pedido.total, 69900 * 2 + 49900);
  assert.equal(r.pedido.celular, '3001234567');
  assert.match(mensajeConfirmacion(r.pedido), /\$189\.700/);
});

test('promo 2 por: dos ventiladores de distinto color pagan 119.900', () => {
  const r = armarPedido({ ...datos, items: [{ producto_id: '1', cantidad: 1, opcion: 'azul' }, { producto_id: '1', cantidad: 1, opcion: 'gris' }] });
  assert.equal(r.pedido.total, 119900);
  assert.equal(r.pedido.descuento, 19900);
  assert.match(mensajeConfirmacion(r.pedido), /Descuento promo 2 por: -\$19\.900/);
  const tres = armarPedido({ ...datos, items: [{ producto_id: '1', cantidad: 3, opcion: 'azul' }] });
  assert.equal(tres.pedido.total, 119900 + 69900);
});

test('pide datos que faltan y valida color y celular', () => {
  assert.match(armarPedido({ ...datos, barrio: '' }).error, /barrio/);
  assert.match(armarPedido({ ...datos, items: [{ producto_id: '1', cantidad: 1 }] }).error, /color/);
  assert.match(armarPedido({ ...datos, items: [{ producto_id: '1', cantidad: 1, opcion: 'rojo' }] }).error, /no es una opción/);
  assert.match(armarPedido({ ...datos, celular: '12345' }).error, /10 dígitos/);
  assert.match(armarPedido({ ...datos, items: [{ producto_id: '99', cantidad: 1 }] }).error, /no existe/);
  assert.equal(armarPedido({ ...datos, celular: '+57 300 123 4567' }).pedido.celular, '3001234567');
});

test('flujo completo: pregunta, pedido, SÍ, aviso al dueño y CSV', async () => {
  const { agente, salida, dir } = montar([
    { content: '¡Hola! El combo moto cuesta $69.900 con envío gratis 🏍️ ¿Te lo envío?' },
    llamada('guardar_pedido', datos),
    llamada('confirmar_pedido'),
    { content: '¡Gracias Carlos! Te avisamos cuando salga 🙌' },
  ]);
  await agente.responder('573001234567@s.whatsapp.net', 'cuanto vale el cojin para moto');
  await agente.responder('573001234567@s.whatsapp.net', 'Carlos Pérez 3001234567 Sincelejo Sucre Cra 20 # 15-30 La Ford');
  assert.match(salida.textos.at(-1), /Total a pagar al recibir: \$69\.900/);
  assert.equal(salida.avisos.length, 0, 'no avisa antes del SÍ');
  await agente.responder('573001234567@s.whatsapp.net', 'sí');
  assert.equal(salida.avisos.length, 1);
  assert.match(salida.avisos[0], /PEDIDO CONFIRMADO[\s\S]*2319217[\s\S]*Carlos Pérez/);
  const csv = fs.readFileSync(path.join(dir, 'pedidos.csv'), 'utf8');
  assert.match(csv, /Carlos Pérez/);
  assert.match(salida.textos.at(-1), /Gracias/);
});

test('confirmar sin pedido pendiente no registra nada', async () => {
  const { agente, salida, dir } = montar([llamada('confirmar_pedido'), { content: '¿Qué producto te interesa?' }]);
  await agente.responder('x@s.whatsapp.net', 'sí');
  assert.equal(salida.avisos.length, 0);
  assert.equal(fs.existsSync(path.join(dir, 'pedidos.csv')), false);
});

test('pasar a humano pausa el chat y avisa', async () => {
  const { agente, salida } = montar([llamada('pasar_a_humano', { motivo: 'reclamo' }), { content: 'Ya te comunico con la encargada 🙏' }]);
  await agente.responder('y@s.whatsapp.net', 'mi pedido llegó dañado');
  assert.equal(agente.estado.pausado('y@s.whatsapp.net'), true);
  assert.match(salida.avisos[0], /reclamo/);
});

test('el pedido pendiente se le recuerda a la IA en el siguiente mensaje', async () => {
  const { agente, vistos } = montar([llamada('guardar_pedido', datos), { content: '¿Confirmas?' }]);
  await agente.responder('z@s.whatsapp.net', 'datos...');
  await agente.responder('z@s.whatsapp.net', 'y cuándo llega?');
  assert.match(vistos.at(-1)[0].content, /esperando el SÍ/);
});

test('si un modelo está sin cupo, usa el siguiente', async () => {
  const urls = [];
  const fetchFn = async (url, op) => {
    const m = JSON.parse(op.body).model;
    urls.push(m);
    if (m === 'a') return { status: 429, ok: false, headers: new Map(), json: async () => ({}) };
    return { status: 200, ok: true, json: async () => ({ choices: [{ message: { content: '<think>x</think>Hola' } }] }) };
  };
  const lista = [{ nombre: 'g:a', url: 'u', key: 'k', modelo: 'a' }, { nombre: 'g:b', url: 'u', key: 'k', modelo: 'b' }];
  const r = await chat([], [], { fetchFn, lista });
  assert.equal(r.mensaje.content, 'Hola');
  assert.deepEqual(urls, ['a', 'b']);
});

test('el prompt trae los 9 productos con precio', () => {
  const p = promptSistema();
  assert.equal((p.match(/^- \[\d\]/gm) || []).length, 9);
  assert.match(p, /\$49\.900/);
});

test('las respuestas se ven limpias: negrita de WhatsApp, viñetas y varios mensajes', async () => {
  const { partirMensaje } = await import('../src/agente.js');
  const partes = partirMensaje('**Combo moto** 🏍️\n- Cojín\n- Masajeador\n\n\n\n*$69.900*\n---\n¿Te lo envío?');
  assert.equal(partes.length, 2);
  assert.equal(partes[0], '*Combo moto* 🏍️\n• Cojín\n• Masajeador\n\n*$69.900*');
  assert.equal(partes[1], '¿Te lo envío?');
  assert.equal(partirMensaje('a\n---\nb\n---\nc\n---\nd').length, 3);
});
