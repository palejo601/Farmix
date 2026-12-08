// Memoria de cada chat (historial, pedido en curso, pausas) guardada en disco.
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ } from './config.js';

export class Estado {
  constructor(dir = path.join(RAIZ, 'datos')) {
    this.dir = dir;
    fs.mkdirSync(dir, { recursive: true });
    this.archivo = path.join(dir, 'chats.json');
    this.chats = fs.existsSync(this.archivo) ? JSON.parse(fs.readFileSync(this.archivo, 'utf8')) : {};
    this._t = null;
  }
  chat(id) {
    if (!this.chats[id]) this.chats[id] = { historial: [], borrador: null, pausadoHasta: 0, nombre: '' };
    return this.chats[id];
  }
  pausado(id) {
    const c = this.chats[id];
    return !!c && c.pausadoHasta > Date.now();
  }
  pausar(id, minutos) {
    this.chat(id).pausadoHasta = Date.now() + minutos * 60_000;
    this.guardar();
  }
  reactivar(id) {
    this.chat(id).pausadoHasta = 0;
    this.guardar();
  }
  guardar() {
    clearTimeout(this._t);
    this._t = setTimeout(() => this.guardarYa(), 500);
  }
  guardarYa() {
    const tmp = this.archivo + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.chats, null, 1));
    fs.renameSync(tmp, this.archivo);
  }
}
