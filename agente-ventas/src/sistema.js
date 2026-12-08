// Cosas de Windows: arrancar con el PC, no dormir, abrir archivos.
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { RAIZ } from './config.js';

const esWindows = process.platform === 'win32';
const carpetaInicio = () => path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
const archivoInicio = () => path.join(carpetaInicio(), 'AgenteTheNeas.vbs');

export const iniciaConWindows = () => esWindows && fs.existsSync(archivoInicio());

export function ponerInicioConWindows(activar) {
  if (!esWindows) throw new Error('Solo en Windows');
  if (activar) {
    const vbs = path.join(RAIZ, 'app', 'arrancar-oculto.vbs');
    fs.writeFileSync(archivoInicio(), `CreateObject("WScript.Shell").Run "wscript ""${vbs}""", 0, False\r\n`);
    // Que el PC no se duerma enchufado (ni al cerrar la tapa), para atender 24/7.
    exec('powercfg /change standby-timeout-ac 0 & powercfg /change hibernate-timeout-ac 0 & powercfg /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0 & powercfg /setactive SCHEME_CURRENT');
  } else {
    fs.rmSync(archivoInicio(), { force: true });
  }
  return iniciaConWindows();
}

export function abrir(ruta) {
  if (esWindows) exec(`start "" "${ruta}"`);
}
