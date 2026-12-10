import test from 'node:test';
import assert from 'node:assert/strict';
import { textoEstado, tocaPublicar, siguienteProducto, enlaceWhatsApp } from '../src/estados.js';
import { catalogo } from '../src/catalogo.js';

test('texto del estado con precio, envío y enlace', () => {
  const p = catalogo.productos[7];
  const t = textoEstado(p, '573043052840');
  assert.match(t, /\$69\.900/);
  assert.match(t, /Envío GRATIS/);
  assert.match(t, /wa\.me\/573043052840\?text=Hola%2C%20me%20interesa/);
  assert.ok(enlaceWhatsApp('57300', p).startsWith('https://wa.me/57300?text='));
});

test('publica solo a las horas elegidas y una vez por hora', () => {
  const a9 = new Date('2026-12-10T14:05:00Z'); // 9:05 am Bogotá
  assert.equal(tocaPublicar({}, a9), '2026-12-10 9');
  assert.equal(tocaPublicar({ publicados: ['2026-12-10 9'] }, a9), null);
  assert.equal(tocaPublicar({}, new Date('2026-12-10T15:05:00Z')), null); // 10 am
});

test('rota los productos', () => {
  const a = siguienteProducto({ siguiente: 0 });
  const b = siguienteProducto({ siguiente: a.siguiente });
  assert.notEqual(a.producto.id, b.producto.id);
});
