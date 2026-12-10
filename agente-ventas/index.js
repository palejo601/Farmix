import fs from 'node:fs';
import path from 'node:path';
import { config, RAIZ } from './src/config.js';

if (!config.groqKey && !config.geminiKey) {
  console.error('\n⚠️  Falta la clave de IA. Pégala en la aplicación (Ajustes) o en config.env.\n');
}

// Solo un agente a la vez (si no, WhatsApp los desconecta a los dos).
const datos = path.join(RAIZ, 'datos');
fs.mkdirSync(datos, { recursive: true });
const candado = path.join(datos, 'agente.pid');
try {
  const pid = Number(fs.readFileSync(candado, 'utf8'));
  const esAgente = () => process.platform !== 'linux' || fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('index.js');
  if (pid && pid !== process.pid && (process.kill(pid, 0), esAgente())) { console.error('Ya hay un agente corriendo (quizá en segundo plano). Usa detener-agente.bat si quieres cerrarlo.'); process.exit(3); }
} catch { /* no hay otro corriendo */ }
fs.writeFileSync(candado, String(process.pid));
process.on('exit', () => { try { if (fs.readFileSync(candado, 'utf8') === String(process.pid)) fs.rmSync(candado); } catch {} });
for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(s, () => process.exit(0));
process.on('unhandledRejection', (e) => console.error('Error:', e?.message || e));

const wa = await import('./src/whatsapp.js');
const { arrancarServidor } = await import('./src/servidor.js');
const { PUERTO } = await import('./src/servidor.js');
arrancarServidor(wa, wa.log);
wa.iniciar();
if (config.tunel) {
  const { iniciarTunel } = await import('./src/tunel.js');
  iniciarTunel({ puerto: PUERTO, alCambiar: wa.ponerEnlace, log: wa.log });
}
