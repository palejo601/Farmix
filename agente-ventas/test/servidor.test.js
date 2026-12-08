import test from 'node:test';
import assert from 'node:assert/strict';
import { crearServidor } from '../src/servidor.js';
import { metricas } from '../src/pedidos.js';

const wa = {
  vivo: { conexion: 'conectado', qr: '', codigo: '', numero: '573043052840', proximoIntento: 0, eventos: [{ t: 1, texto: 'hola' }] },
  respuestasApagadas: () => false, listarChats: () => [{ id: 'a', esperandoSi: true, actualizado: Date.now() }], verChat: () => [],
  apagadas: null, apagarRespuestas(x) { this.apagadas = x; }, pausarChat() {}, activarChat() {}, reconectarAhora() {}, desvincular() {},
};

async function conServidor(fn) {
  const s = crearServidor(wa);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${s.address().port}`;
  try { await fn(base); } finally { s.close(); }
}

test('la API entrega estado, métricas y el tablero', () => conServidor(async (base) => {
  const e = await (await fetch(base + '/api/estado')).json();
  assert.equal(e.conexion, 'conectado');
  assert.equal('groqKey' in e, false, 'nunca expone la clave');
  const m = await (await fetch(base + '/api/metricas')).json();
  assert.equal(m.esperandoSi, 1);
  const html = await (await fetch(base + '/')).text();
  assert.match(html, /Centro de ventas/);
}));

test('las acciones exigen la cabecera del tablero (protege de páginas externas)', () => conServidor(async (base) => {
  const sin = await fetch(base + '/api/control', { method: 'POST', body: '{"accion":"respuestas"}' });
  assert.equal(sin.status, 403);
  const con = await fetch(base + '/api/control', { method: 'POST', headers: { 'X-Agente': '1' }, body: '{"accion":"respuestas","encender":false}' });
  assert.equal(con.status, 200);
  assert.equal(wa.apagadas, true);
}));

test('no sirve archivos fuera de la carpeta pública', () => conServidor(async (base) => {
  const r = await fetch(base + '/..%2f..%2fconfig.env');
  assert.notEqual(r.status, 200);
}));

test('métricas: ventas, top productos y sin contar devueltos', () => {
  const it = (n, c) => ({ nombre: n, cantidad: c, precio: 69900 });
  const hoy = new Date().toISOString();
  const m = metricas([
    { fecha: hoy, estado: 'entregado', total: 139800, items: [it('Combo moto', 2)] },
    { fecha: hoy, estado: 'devuelto', total: 69900, items: [it('Combo moto', 1)] },
    { fecha: hoy, estado: 'confirmado', total: 69900, items: [it('Ventilador', 1)] },
  ], [{}, {}, {}, {}]);
  assert.equal(m.ventas, 209700);
  assert.equal(m.pedidos, 2);
  assert.equal(m.topProductos[0].nombre, 'Combo moto');
  assert.equal(m.topProductos[0].unidades, 2);
  assert.equal(m.conversion, 50);
  assert.equal(m.porDia.length, 7);
});
