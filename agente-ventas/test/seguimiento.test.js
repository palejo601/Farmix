import test from 'node:test';
import assert from 'node:assert/strict';
import { elegirSeguimientos, textoSeguimiento, productoDelChat } from '../src/seguimiento.js';

const H = 3600_000;
const ahora = new Date('2026-12-10T15:00:00Z').getTime(); // 10 am Bogotá
const chat = (extra) => ({ actualizado: ahora - 21 * H, historial: [{ role: 'user', content: 'cuánto vale el cojín para moto?' }], ...extra });

test('elige a quien preguntó hace ~21 h y no compró', () => {
  const ids = elegirSeguimientos({ a: chat(), b: chat({ compro: 1 }), c: chat({ seguimiento: 1 }), d: chat({ actualizado: ahora - 2 * H }), e: chat({ actualizado: ahora - 30 * H }), f: chat({ noSeguir: true }) }, { ahora });
  assert.deepEqual(ids, ['a']);
});

test('no escribe de noche ni a chats en pausa', () => {
  assert.deepEqual(elegirSeguimientos({ a: chat() }, { ahora: new Date('2026-12-10T03:00:00Z').getTime() }), []);
  assert.deepEqual(elegirSeguimientos({ a: chat() }, { ahora, pausado: () => true }), []);
});

test('mensaje menciona el producto y el precio', () => {
  assert.equal(productoDelChat(chat()).id, '8');
  const t = textoSeguimiento(chat({ nombre: 'Carlos Pérez' }));
  assert.match(t, /Carlos/);
  assert.match(t, /\$69\.900/);
});
