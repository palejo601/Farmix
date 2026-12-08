// Chatea con el agente en esta ventana, sin conectar WhatsApp. Sirve para probarlo.
import readline from 'node:readline';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { config } from './src/config.js';
import { Estado } from './src/estado.js';
import { Agente } from './src/agente.js';

if (!config.groqKey && !config.geminiKey) {
  console.error('Falta GROQ_API_KEY en config.env');
  process.exit(1);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'neas-prueba-'));
const agente = new Agente({
  estado: new Estado(dir),
  dirDatos: dir,
  acciones: {
    enviarTexto: async (_c, t) => console.log(`\n🤖 ${t}\n`),
    enviarFoto: async (_c, f) => console.log(`🖼️  [foto: ${path.basename(f)}]`),
    avisarDueno: async (t) => console.log(`\n📣 (aviso para ti)\n${t}\n`),
  },
});
console.log('Escribe como si fueras un cliente. "salir" para terminar.\n');
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: '👤 ' });
rl.prompt();
rl.on('line', async (l) => {
  if (l.trim().toLowerCase() === 'salir') process.exit(0);
  rl.pause();
  try { await agente.responder('prueba', l); } catch (e) { console.log('⚠️', e.message); }
  rl.resume();
  rl.prompt();
});
