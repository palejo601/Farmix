// Pide la contraseña del tablero y la guarda (como hash, nunca en texto) en config.env.
import readline from 'node:readline';
import { guardarHash } from '../src/ajustes.js';
import { hashClave } from '../src/servidor.js';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl._writeToOutput = (s) => { if (s.includes('Contraseña')) process.stdout.write(s); };
rl.question('Contraseña para el tablero (mínimo 8 caracteres): ', (clave) => {
  rl.close();
  process.stdout.write('\n');
  if (clave.length < 8) { console.log('Muy corta. Vuelve a intentarlo.'); process.exit(1); }
  guardarHash(hashClave(clave));
  console.log('✅ Contraseña guardada.');
  process.exit(0);
});
