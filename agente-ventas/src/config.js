// Lee la configuración desde config.env (o variables de entorno).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function leerEnv(archivo) {
  const vars = {};
  if (!fs.existsSync(archivo)) return vars;
  for (const linea of fs.readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    vars[m[1]] = v;
  }
  return vars;
}

const env = { ...leerEnv(path.join(RAIZ, 'config.env')), ...process.env };

const lista = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);
export const soloDigitos = (s) => String(s || '').replace(/\D/g, '');

export const config = {
  groqKey: env.GROQ_API_KEY || '',
  groqModelos: lista(env.GROQ_MODELOS || 'openai/gpt-oss-120b,openai/gpt-oss-20b,qwen/qwen3.8-27b'),
  groqModeloAudio: env.GROQ_MODELO_AUDIO || 'whisper-large-v3-turbo',
  geminiKey: env.GEMINI_API_KEY || '',
  geminiModelo: env.GEMINI_MODELO || 'gemini-flash-latest',
  duenoNumero: soloDigitos(env.DUENO_NUMERO),
  numeroNegocio: soloDigitos(env.NUMERO_WHATSAPP_NEGOCIO), // si está, vincula con código en vez de QR
  modo: (env.MODO || 'prueba').toLowerCase(), // prueba | todos
  numerosPrueba: lista(env.NUMEROS_PRUEBA).map(soloDigitos),
  noResponder: lista(env.NO_RESPONDER).map(soloDigitos),
  pausaManualMin: Number(env.PAUSA_MANUAL_MIN || 120),
  esperaAgruparSeg: Number(env.ESPERA_AGRUPAR_SEG || 5),
  maxHistorial: Number(env.MAX_HISTORIAL || 14),
  nombreVendedor: env.NOMBRE_VENDEDOR || 'Nea',
  panelClaveHash: env.PANEL_CLAVE_HASH || '',
  panelCodigoInicial: env.PANEL_CODIGO_INICIAL || '',
  estadosAuto: (env.ESTADOS_AUTO || '0') === '1', // publicar estados de WhatsApp solos
  estadosHoras: lista(env.ESTADOS_HORAS).map(Number).filter((h) => h >= 0 && h < 24),
  seguimiento: (env.SEGUIMIENTO || '1') === '1', // recordatorio a quien preguntó y no compró
  seguimientoHoras: Number(env.SEGUIMIENTO_HORAS || 20),
  oficinaResumen: (env.OFICINA_RESUMEN || '1') === '1', // plan del día por WhatsApp a las 8 am
  oficinaHora: Number(env.OFICINA_HORA || 8),
  tunel: (env.TUNEL || '1') !== '0' && env.AGENTE_PUBLICO !== '1', // enlace para el celular
};
