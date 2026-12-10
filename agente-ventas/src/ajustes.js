// Lee y guarda los ajustes en config.env desde la aplicación (sin reiniciar).
import fs from 'node:fs';
import path from 'node:path';
import { config, RAIZ, soloDigitos } from './config.js';

const ARCHIVO = path.join(RAIZ, 'config.env');
const lista = (v) => String(v || '').split(',').map((x) => soloDigitos(x)).filter(Boolean);

const CAMPOS = {
  GROQ_API_KEY: { clave: 'groqKey', aTexto: (v) => String(v).trim() },
  GEMINI_API_KEY: { clave: 'geminiKey', aTexto: (v) => String(v).trim() },
  DUENO_NUMERO: { clave: 'duenoNumero', aTexto: soloDigitos },
  MODO: { clave: 'modo', aTexto: (v) => (v === 'todos' ? 'todos' : 'prueba') },
  NUMEROS_PRUEBA: { clave: 'numerosPrueba', aTexto: (v) => lista(Array.isArray(v) ? v.join(',') : v).join(','), aValor: lista },
  NO_RESPONDER: { clave: 'noResponder', aTexto: (v) => lista(Array.isArray(v) ? v.join(',') : v).join(','), aValor: lista },
  NOMBRE_VENDEDOR: { clave: 'nombreVendedor', aTexto: (v) => String(v).replace(/[\r\n]/g, ' ').trim().slice(0, 30) || 'Nea' },
  PAUSA_MANUAL_MIN: { clave: 'pausaManualMin', aTexto: (v) => String(Math.max(0, Math.min(1440, parseInt(v, 10) || 0))), aValor: Number },
  ESTADOS_AUTO: { clave: 'estadosAuto', aTexto: (v) => (v === true || v === '1' || v === 1 ? '1' : '0'), aValor: (t) => t === '1' },
  ESTADOS_HORAS: { clave: 'estadosHoras', aTexto: (v) => lista(Array.isArray(v) ? v.join(',') : v).map(Number).filter((h) => h >= 0 && h < 24).join(','), aValor: (t) => lista(t).map(Number) },
  NUMERO_WHATSAPP_NEGOCIO: { clave: 'numeroNegocio', aTexto: soloDigitos },
};

export function ajustesPublicos() {
  return {
    claveIA: !!config.groqKey,
    claveGemini: !!config.geminiKey,
    duenoNumero: config.duenoNumero,
    modo: config.modo,
    numerosPrueba: config.numerosPrueba,
    noResponder: config.noResponder,
    nombreVendedor: config.nombreVendedor,
    pausaManualMin: config.pausaManualMin,
    estadosAuto: config.estadosAuto,
    estadosHoras: config.estadosHoras,
  };
}

/** cambios: { NOMBRE_ENV: valor }. Las claves vacías no borran la existente. */
export function guardarAjustes(cambios) {
  const lineas = fs.existsSync(ARCHIVO) ? fs.readFileSync(ARCHIVO, 'utf8').split(/\r?\n/) : [];
  for (const [nombre, valor] of Object.entries(cambios)) {
    const campo = CAMPOS[nombre];
    if (!campo || valor === undefined || valor === null) continue;
    if (nombre.endsWith('_API_KEY') && !String(valor).trim()) continue;
    const texto = campo.aTexto(valor);
    const i = lineas.findIndex((l) => l.startsWith(nombre + '='));
    if (i >= 0) lineas[i] = `${nombre}=${texto}`; else lineas.push(`${nombre}=${texto}`);
    config[campo.clave] = campo.aValor ? campo.aValor(texto) : texto;
  }
  fs.writeFileSync(ARCHIVO, lineas.join('\r\n'));
  return ajustesPublicos();
}

export function guardarAjustesInternos(valores) {
  const lineas = fs.existsSync(ARCHIVO) ? fs.readFileSync(ARCHIVO, 'utf8').split(/\r?\n/) : [];
  for (const [k, v] of Object.entries(valores)) {
    const i = lineas.findIndex((l) => l.startsWith(k + '='));
    if (i >= 0) lineas[i] = `${k}=${v}`; else lineas.push(`${k}=${v}`);
  }
  fs.writeFileSync(ARCHIVO, lineas.join('\n'));
  if ('PANEL_CLAVE_HASH' in valores) config.panelClaveHash = valores.PANEL_CLAVE_HASH;
  if ('PANEL_CODIGO_INICIAL' in valores) config.panelCodigoInicial = valores.PANEL_CODIGO_INICIAL;
}
export const guardarHash = (hash) => guardarAjustesInternos({ PANEL_CLAVE_HASH: hash });
