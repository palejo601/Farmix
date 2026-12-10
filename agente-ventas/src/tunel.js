// Enlace seguro (https) para abrir el tablero desde el celular, con Cloudflare Quick Tunnel (gratis, sin cuenta).
// El enlace cambia cuando se reinicia; cada vez que cambia, el agente te lo manda por WhatsApp.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { RAIZ } from './config.js';

export function rutaCloudflared() {
  const candidatos = process.platform === 'win32'
    ? [path.join(RAIZ, 'app', 'cloudflared.exe')]
    : [path.join(RAIZ, 'app', 'cloudflared'), '/usr/local/bin/cloudflared', '/usr/bin/cloudflared'];
  return candidatos.find((c) => fs.existsSync(c)) || '';
}

export function extraerEnlace(texto) {
  const m = String(texto).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  return m ? m[0] : '';
}

/** Mantiene el túnel vivo. alCambiar(url) se llama con cada enlace nuevo. */
export function iniciarTunel({ puerto, alCambiar, log = console.log }) {
  const exe = rutaCloudflared();
  if (!exe) { log('ℹ️ Sin enlace para el celular (falta cloudflared).'); return null; }
  let actual = '';
  let proceso;
  const arrancar = () => {
    proceso = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${puerto}`], { windowsHide: true });
    const leer = (d) => {
      const url = extraerEnlace(d);
      if (url && url !== actual) { actual = url; alCambiar(url); }
    };
    proceso.stdout.on('data', leer);
    proceso.stderr.on('data', leer);
    proceso.on('exit', () => {
      actual = '';
      alCambiar('');
      log('🔁 El enlace para el celular se cayó; lo vuelvo a crear en 30 s.');
      setTimeout(arrancar, 30_000);
    });
  };
  arrancar();
  const cerrar = () => { try { proceso?.kill(); } catch {} };
  process.on('exit', cerrar);
  return { cerrar };
}
