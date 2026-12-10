import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { armarOficina, marcarTarea, leerHechas, gananciaPedido, resumenWhatsApp } from '../src/oficina.js';

const ahora = new Date('2026-12-10T15:00:00Z');
const pedido = (id, estado, extra = {}) => ({ id, estado, fecha: ahora.toISOString(), nombre: 'Ana', ciudad: 'Sincelejo', total: 119900, items: [{ id: '1', nombre: 'Ventilador', cantidad: 2 }], ...extra });

test('el gerente pone primero los pedidos por crear en Dropi', () => {
  const o = armarOficina({ pedidos: [pedido('a', 'confirmado')], chats: [], vivo: { conexion: 'conectado' }, estados: { activo: true, horas: [9, 13, 19] } }, ahora);
  assert.match(o.foco, /Dropi/);
  assert.equal(o.tareas[0].id, 'dropi-a');
  assert.equal(o.puestos.length, 5);
  assert.match(resumenWhatsApp(o), /Crear en Dropi el pedido de Ana/);
});

test('sin WhatsApp conectado, lo primero es reconectar', () => {
  const o = armarOficina({ pedidos: [], chats: [], vivo: { conexion: 'qr' } }, ahora);
  assert.equal(o.tareas[0].id, 'wa-conectar');
  assert.equal(o.puestos.find((p) => p.id === 'ventas').estado, 'alerta');
});

test('finanzas: ganancia de un combo entregado descuenta costo y flete', () => {
  assert.equal(gananciaPedido(pedido('b', 'entregado')), 119900 - 29900 * 2 - 15000);
});

test('marcar tareas como hechas se guarda por día', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'of-'));
  marcarTarea('video-2026-12-10', true, ahora, dir);
  const o = armarOficina({ pedidos: [], chats: [], vivo: { conexion: 'conectado' } }, ahora, leerHechas(dir));
  assert.equal(o.tareas.find((t) => t.id === 'video-2026-12-10').hecha, true);
  assert.match(o.tareas.find((t) => t.puesto === 'marketing').texto, /Lámpara/);
});
