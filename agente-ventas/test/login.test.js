import test from 'node:test';
import assert from 'node:assert/strict';

process.env.AGENTE_PUBLICO = '1';
const { crearServidor, hashClave } = await import('../src/servidor.js');
const { config } = await import('../src/config.js');
config.panelClaveHash = hashClave('claveSegura123');

const wa = { vivo: { conexion: 'conectado', eventos: [] }, respuestasApagadas: () => false, listarChats: () => [], verChat: () => [] };

test('en internet el tablero pide contraseña y la valida', async () => {
  const s = crearServidor(wa);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    assert.equal((await fetch(base + '/api/estado')).status, 401);
    const pag = await fetch(base + '/', { redirect: 'manual' });
    assert.equal(pag.status, 302);
    const mal = await fetch(base + '/api/login', { method: 'POST', body: JSON.stringify({ clave: 'otra' }) });
    assert.equal(mal.status, 401);
    const bien = await fetch(base + '/api/login', { method: 'POST', body: JSON.stringify({ clave: 'claveSegura123' }) });
    assert.equal(bien.status, 200);
    const cookie = bien.headers.get('set-cookie').split(';')[0];
    assert.match(bien.headers.get('set-cookie'), /HttpOnly/);
    const e = await fetch(base + '/api/estado', { headers: { cookie } });
    assert.equal(e.status, 200);
  } finally { s.close(); }
});

test('enlace de un solo uso para crear la primera contraseña', async () => {
  config.panelClaveHash = '';
  config.panelCodigoInicial = 'abc123xyz';
  const fs = await import('node:fs');
  const ruta = new URL('../config.env', import.meta.url);
  const antes = fs.existsSync(ruta) ? fs.readFileSync(ruta, 'utf8') : null;
  const s = crearServidor(wa);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    const mal = await fetch(base + '/api/primera-clave', { method: 'POST', body: JSON.stringify({ codigo: 'otro', clave: '12345678' }) });
    assert.equal(mal.status, 403);
    const bien = await fetch(base + '/api/primera-clave', { method: 'POST', body: JSON.stringify({ codigo: 'abc123xyz', clave: 'nuevaClave99' }) });
    assert.equal(bien.status, 200);
    const otraVez = await fetch(base + '/api/primera-clave', { method: 'POST', body: JSON.stringify({ codigo: 'abc123xyz', clave: 'hackeo1234' }) });
    assert.equal(otraVez.status, 403);
    const login = await fetch(base + '/api/login', { method: 'POST', body: JSON.stringify({ clave: 'nuevaClave99' }) });
    assert.equal(login.status, 200);
  } finally {
    s.close();
    if (antes === null) fs.rmSync(ruta, { force: true }); else fs.writeFileSync(ruta, antes);
  }
});
