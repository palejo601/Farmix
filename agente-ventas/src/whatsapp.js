// Conecta el agente a tu WhatsApp (como "dispositivo vinculado", igual que WhatsApp Web).
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import makeWASocket, {
  useMultiFileAuthState, DisconnectReason, Browsers, downloadMediaMessage, jidNormalizedUser, fetchLatestBaileysVersion,
} from 'baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import qrTerminal from 'qrcode-terminal';
import { config, RAIZ, soloDigitos } from './config.js';
import { Estado } from './estado.js';
import { Agente } from './agente.js';
import { transcribir } from './llm.js';
import { descargarFotos } from './catalogo.js';
import * as estados from './estados.js';
import { elegirSeguimientos, textoSeguimiento } from './seguimiento.js';
import { armarOficina, leerHechas, resumenWhatsApp } from './oficina.js';
import { leerPedidos } from './pedidos.js';

const DATOS = path.join(RAIZ, 'datos');
const SESION = path.join(DATOS, 'sesion-whatsapp');
const BANDERA_APAGADO = path.join(DATOS, 'apagado.flag');
fs.mkdirSync(DATOS, { recursive: true });

// Lo que la ventana de la aplicación muestra en vivo.
export const vivo = { conexion: 'iniciando', qr: '', codigo: '', numero: '', proximoIntento: 0, eventos: [], enlace: '' };

const log = (...a) => {
  const hora = new Date().toLocaleString('es-CO', { timeZone: 'America/Bogota' });
  const linea = `[${hora}] ${a.join(' ')}`;
  console.log(linea);
  vivo.eventos.push({ t: Date.now(), texto: a.join(' ') });
  if (vivo.eventos.length > 150) vivo.eventos.shift();
  try { fs.appendFileSync(path.join(DATOS, 'registro.log'), linea + '\n'); } catch {}
};
export { log };
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

const estado = new Estado(DATOS);
const enviadosPorBot = new Set();
const buffers = new Map(); // chatId -> { textos, timer, numero }
const colas = new Map(); // chatId -> promesa (procesa un mensaje a la vez por chat)
let sock;
let yo = { pn: '', lid: '' };
let pidioCodigo = false;
let intentosSinVincular = 0;
let reinicioInmediato = false;
let timerReconexion = null;

function recordarEnviado(m) {
  if (m?.key?.id) {
    enviadosPorBot.add(m.key.id);
    if (enviadosPorBot.size > 2000) enviadosPorBot.delete(enviadosPorBot.values().next().value);
  }
}

async function escribirComoHumano(jid, texto) {
  try { await sock.sendPresenceUpdate('composing', jid); } catch {}
  await dormir(Math.min(6000, 1200 + texto.length * 25));
  try { await sock.sendPresenceUpdate('paused', jid); } catch {}
}

const duenoJid = () => `${config.duenoNumero || yo.pn}@s.whatsapp.net`;

const acciones = {
  async enviarTexto(jid, texto) {
    await escribirComoHumano(jid, texto);
    recordarEnviado(await sock.sendMessage(jid, { text: texto }));
    log('🤖 →', jid, JSON.stringify(texto.slice(0, 120)));
  },
  async enviarFoto(jid, ruta, pie) {
    recordarEnviado(await sock.sendMessage(jid, { image: fs.readFileSync(ruta), caption: pie || undefined }));
    await dormir(800);
  },
  async avisarDueno(texto) {
    recordarEnviado(await sock.sendMessage(duenoJid(), { text: texto }));
    log('📣 aviso al dueño:', JSON.stringify(texto.slice(0, 80)));
  },
};

const agente = new Agente({ estado, acciones, dirDatos: DATOS });

function textoDe(msg) {
  const m = msg.message || {};
  const cuerpo = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m;
  if (cuerpo.conversation) return { texto: cuerpo.conversation };
  if (cuerpo.extendedTextMessage?.text) {
    const ctx = cuerpo.extendedTextMessage.contextInfo;
    if (ctx?.remoteJid === 'status@broadcast') {
      const q = ctx.quotedMessage || {};
      const cap = (q.imageMessage?.caption || q.extendedTextMessage?.text || q.conversation || '').split('\n')[0].replace(/[*🔥]/g, '').trim();
      return { texto: `[El cliente respondió a tu estado de WhatsApp${cap ? ` del producto: ${cap}` : ''}] ${cuerpo.extendedTextMessage.text}` };
    }
    return { texto: cuerpo.extendedTextMessage.text };
  }
  if (cuerpo.imageMessage) return { texto: `[El cliente envió una foto]${cuerpo.imageMessage.caption ? ' ' + cuerpo.imageMessage.caption : ''}` };
  if (cuerpo.videoMessage) return { texto: `[El cliente envió un video]${cuerpo.videoMessage.caption ? ' ' + cuerpo.videoMessage.caption : ''}` };
  if (cuerpo.audioMessage) return { audio: true };
  if (cuerpo.locationMessage) return { texto: `[El cliente envió su ubicación: ${cuerpo.locationMessage.degreesLatitude},${cuerpo.locationMessage.degreesLongitude}${cuerpo.locationMessage.address ? ' ' + cuerpo.locationMessage.address : ''}]` };
  if (cuerpo.contactMessage) return { texto: `[El cliente compartió un contacto: ${cuerpo.contactMessage.displayName}]` };
  if (cuerpo.buttonsResponseMessage) return { texto: cuerpo.buttonsResponseMessage.selectedDisplayText };
  if (cuerpo.listResponseMessage) return { texto: cuerpo.listResponseMessage.title };
  return null; // stickers, reacciones, etc.
}

async function numeroDe(msg) {
  for (const j of [msg.key.remoteJid, msg.key.remoteJidAlt, msg.key.senderPn]) {
    if (j && j.endsWith('@s.whatsapp.net')) return soloDigitos(j.split('@')[0].split(':')[0]);
  }
  try { const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(msg.key.remoteJid); if (pn) return soloDigitos(pn.split('@')[0].split(':')[0]); } catch {}
  return '';
}

function buscarChatPorNumero(num) {
  num = soloDigitos(num);
  if (!num) return null;
  return Object.keys(estado.chats).find((id) => estado.chats[id].numero === num || id.startsWith(num + '@') || (num.length === 10 && estado.chats[id].numero === '57' + num));
}

async function comando(texto) {
  const [cmd, arg1, arg2] = texto.trim().split(/\s+/);
  const responder = (t) => acciones.avisarDueno(t);
  switch (cmd.toLowerCase()) {
    case '#apagar':
      fs.writeFileSync(BANDERA_APAGADO, '1');
      return responder('⏸️ Bot APAGADO. No responderá a nadie hasta que escribas #encender');
    case '#encender':
      fs.rmSync(BANDERA_APAGADO, { force: true });
      return responder('▶️ Bot ENCENDIDO. Ya está respondiendo.');
    case '#pausa': case '#pausar': {
      const id = buscarChatPorNumero(arg1);
      if (!id) return responder('No encontré ese número. Usa: #pausa 3001234567 [minutos]');
      estado.pausar(id, Number(arg2) || 24 * 60);
      return responder(`⏸️ Bot en pausa con ${arg1} por ${Number(arg2) || 1440} min.`);
    }
    case '#activar': {
      const id = buscarChatPorNumero(arg1);
      if (!id) return responder('No encontré ese número. Usa: #activar 3001234567');
      estado.reactivar(id);
      return responder(`▶️ Bot activo de nuevo con ${arg1}.`);
    }
    case '#estado': {
      const pausados = Object.entries(estado.chats).filter(([id]) => estado.pausado(id)).map(([id, c]) => c.numero || id);
      const pendientes = Object.entries(estado.chats).filter(([, c]) => c.borrador).map(([id, c]) => `${c.numero || id} (${c.borrador.nombre})`);
      return responder(
        `📊 Bot ${fs.existsSync(BANDERA_APAGADO) ? 'APAGADO' : 'ENCENDIDO'} · modo ${config.modo}\nChats atendidos: ${Object.keys(estado.chats).length}\n` +
          `Esperando el SÍ: ${pendientes.join(', ') || 'ninguno'}\nEn pausa: ${pausados.join(', ') || 'ninguno'}`,
      );
    }
    case '#pedidos': {
      const archivo = path.join(DATOS, 'pedidos.csv');
      if (!fs.existsSync(archivo)) return responder('Aún no hay pedidos confirmados.');
      const filas = fs.readFileSync(archivo, 'utf8').trim().split('\n').slice(1).slice(-5);
      return responder('🧾 Últimos pedidos:\n' + filas.map((f) => { const c = f.split('";"'); return `• ${c[0].replace('"', '')} · ${c[1]} · ${c[8]} · $${c[10]}`; }).join('\n'));
    }
    case '#publicar':
      try { return responder(`📢 Publiqué en tus estados: ${await publicarEstadoAhora()}`); }
      catch (e) { return responder('No pude publicar el estado: ' + e.message); }
    case '#estados': {
      if (arg1 === 'on' || arg1 === 'off') {
        const { guardarAjustes } = await import('./ajustes.js');
        guardarAjustes({ ESTADOS_AUTO: arg1 === 'on' ? '1' : '0' });
      }
      const i = estados.infoEstados();
      return responder(`📢 Estados automáticos: ${i.activo ? 'ACTIVOS' : 'apagados'} · horas ${i.horas.join(', ')} · ${i.contactos} contactos · ${i.total} publicados.\nUsa #estados on / #estados off · #publicar para subir uno ya.`);
    }
    case '#enlace':
      enlaceAvisado = '';
      if (!vivo.enlace) return responder('Todavía no hay enlace para el celular. Espera un minuto y vuelve a escribir #enlace.');
      return avisarEnlace();
    default:
      return responder('Comandos: #publicar (estado ya) · #estados on/off · #enlace (tablero en el celular) · #estado · #pedidos · #pausa 300... [min] · #activar 300... · #apagar · #encender');
  }
}

function debeResponder(numero) {
  if (fs.existsSync(BANDERA_APAGADO)) return false;
  if (numero && config.noResponder.some((n) => numero.endsWith(n))) return false;
  if (config.modo === 'prueba') return !!numero && config.numerosPrueba.some((n) => numero.endsWith(n));
  return true;
}

function encolar(jid) {
  const b = buffers.get(jid);
  buffers.delete(jid);
  const anterior = colas.get(jid) || Promise.resolve();
  const sig = anterior.then(async () => {
    if (estado.pausado(jid)) return;
    const texto = b.textos.join('\n');
    log('👤', b.numero || jid, '→', JSON.stringify(texto.slice(0, 160)));
    try {
      await agente.responder(jid, texto, { numero: b.numero });
    } catch (e) {
      log('⚠️ Error con la IA:', e.message);
      const c = estado.chat(jid);
      c.historial.pop();
      if (!c.avisoError || Date.now() - c.avisoError > 30 * 60_000) {
        c.avisoError = Date.now();
        await acciones.enviarTexto(jid, '¡Hola! Ya te leí 🙌 Dame un momentico y te respondo.');
        await acciones.avisarDueno(`⚠️ El bot no pudo responder a ${b.numero || jid} (${e.message.slice(0, 120)}). Atiéndelo tú, por favor.`);
      }
    }
  });
  colas.set(jid, sig.catch(() => {}));
}

async function alRecibir(msg) {
  const jid = msg.key.remoteJid;
  if (jid && !msg.message && !msg.key.fromMe && !jid.endsWith('@g.us') && !jid.endsWith('@broadcast')) log('📥 Llegó un mensaje que aún no se pudo leer de', jid, '(WhatsApp lo reenvía en segundos)');
  if (!jid || !msg.message) return;
  if (jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter') || jid === 'status@broadcast') return;
  const numero = await numeroDe(msg);
  const esChatPropio = [yo.pn, yo.lid].filter(Boolean).some((x) => jidNormalizedUser(jid).startsWith(x + '@'));
  const contenido = textoDe(msg);

  if (msg.key.fromMe) {
    if (enviadosPorBot.has(msg.key.id)) return;
    if (esChatPropio) { if (contenido?.texto?.startsWith('#')) await comando(contenido.texto); return; }
    // Tú escribiste a mano en el chat de un cliente: el bot se hace a un lado.
    if (config.pausaManualMin > 0 && !estado.pausado(jid)) {
      estado.pausar(jid, config.pausaManualMin);
      log(`✋ Respondiste tú en ${numero || jid}: bot en pausa ${config.pausaManualMin} min en ese chat.`);
    }
    return;
  }

  // Mensajes desde tu número personal (DUENO_NUMERO) = comandos, nunca cliente.
  if (config.duenoNumero && numero === config.duenoNumero) {
    if (contenido?.texto?.startsWith('#')) await comando(contenido.texto);
    return;
  }
  if (esChatPropio || !contenido) return;
  if (!debeResponder(numero)) { log('🙈 No respondo a', numero || jid, fs.existsSync(BANDERA_APAGADO) ? '(respuestas apagadas)' : config.modo === 'prueba' ? '(modo prueba: no es número de prueba)' : '(está en la lista de no responder)'); return; }
  if (estado.pausado(jid)) { log('⏸️ Chat en pausa, no respondo a', numero || jid); return; }

  const c = estado.chat(jid);
  if (numero) c.numero = numero;
  c.actualizado = Date.now();
  try { await sock.readMessages([msg.key]); } catch {}

  let texto = contenido.texto;
  if (contenido.audio) {
    try {
      const buf = await downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
      const t = await transcribir(buf);
      texto = t ? `[Nota de voz del cliente]: ${t}` : '[El cliente envió una nota de voz que no se pudo escuchar. Pídele amablemente que lo escriba.]';
    } catch (e) {
      texto = '[El cliente envió una nota de voz que no se pudo escuchar. Pídele amablemente que lo escriba.]';
    }
  }

  const b = buffers.get(jid) || { textos: [], timer: null, numero };
  b.textos.push(texto);
  clearTimeout(b.timer);
  b.timer = setTimeout(() => encolar(jid), config.esperaAgruparSeg * 1000);
  buffers.set(jid, b);
}

export async function iniciar() {
  clearTimeout(timerReconexion);
  if (vivo.conexion !== 'qr') vivo.conexion = vivo.conexion === 'conectado' ? 'reconectando' : 'conectando';
  if (!globalThis.__fotos) { globalThis.__fotos = true; descargarFotos({ log }).catch(() => {}); }
  const { state, saveCreds } = await useMultiFileAuthState(SESION);
  authKeys = state.keys;
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch {}
  sock = makeWASocket({
    auth: state,
    version,
    logger: pino({ level: 'silent' }),
    browser: Browsers.windows('Agente The Neas'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
  });
  sock.ev.on('creds.update', saveCreds);
  const juntar = (lista) => estados.agregarContactos((lista || []).flatMap((c) => [c.id, c.phoneNumber, c.jid]).filter(Boolean));
  sock.ev.on('contacts.upsert', juntar);
  sock.ev.on('contacts.update', juntar);
  sock.ev.on('messaging-history.set', ({ contacts, chats }) => { juntar(contacts); juntar(chats); });
  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr && config.numeroNegocio && !state.creds.registered) {
      if (!pidioCodigo) {
        pidioCodigo = true;
        try {
          const codigo = await sock.requestPairingCode(config.numeroNegocio);
          const bonito = codigo.match(/.{1,4}/g).join('-');
          const txt = path.join(DATOS, 'CODIGO-WHATSAPP.txt');
          fs.writeFileSync(txt, `Tu codigo para vincular WhatsApp Business es:\r\n\r\n        ${bonito}\r\n\r\nEn el celular: WhatsApp Business > tres puntos > Dispositivos vinculados > Vincular un dispositivo >\r\n"Vincular con el numero de telefono" (abajo) y escribe el codigo. Vence en unos 2 minutos.\r\n`);
          log(`🔢 CÓDIGO PARA VINCULAR: ${bonito}  (WhatsApp Business > ⋮ > Dispositivos vinculados > Vincular un dispositivo > Vincular con el número de teléfono)`);
          vivo.codigo = bonito;
          vivo.conexion = 'codigo';
        } catch (e) {
          log('No se pudo pedir el código de vinculación:', e.message);
        }
      }
      return;
    }
    if (qr) {
      vivo.qr = await QRCode.toDataURL(qr, { width: 420, margin: 2 });
      vivo.conexion = 'qr';
      if (!process.env.AGENTE_APP) {
        qrTerminal.generate(qr, { small: true });
        const png = path.join(DATOS, 'qr.png');
        await QRCode.toFile(png, qr, { width: 420, margin: 2 });
      }
      if (!globalThis.__qrLog) { globalThis.__qrLog = true; log('📱 Falta vincular WhatsApp: escanea el QR (WhatsApp Business > ⋮ > Dispositivos vinculados).'); }
    }
    if (connection === 'open') {
      yo = { pn: soloDigitos(jidNormalizedUser(sock.user.id).split('@')[0]), lid: sock.user.lid ? jidNormalizedUser(sock.user.lid).split('@')[0] : '' };
      fs.rmSync(path.join(DATOS, 'qr.png'), { force: true });
      fs.rmSync(path.join(DATOS, 'qr.html'), { force: true });
      fs.rmSync(path.join(DATOS, 'CODIGO-WHATSAPP.txt'), { force: true });
      intentosSinVincular = 0;
      Object.assign(vivo, { conexion: 'conectado', qr: '', codigo: '', numero: yo.pn, proximoIntento: 0 });
      globalThis.__qrLog = false;
      log(`✅ Conectado a WhatsApp como +${yo.pn}. Modo: ${config.modo}${config.modo === 'prueba' ? ` (solo responde a ${config.numerosPrueba.join(', ') || 'nadie: pon NUMEROS_PRUEBA'})` : ' (responde a todos)'}`);
      setTimeout(() => avisarEnlace().catch(() => {}), 3000);
      setTimeout(() => cargarContactos().catch(() => {}), 15000);
      if (!globalThis.__avisado) { globalThis.__avisado = true; acciones.avisarDueno(`✅ Agente de ventas conectado (modo ${config.modo}). Escribe #ayuda aquí para ver comandos.`).catch(() => {}); }
    }
    if (connection === 'close') {
      const codigo = lastDisconnect?.error?.output?.statusCode;
      vivo.qr = '';
      vivo.codigo = '';
      if (codigo === DisconnectReason.loggedOut) {
        log('🚪 WhatsApp desvinculó el agente. Hay que volver a escanear el QR.');
        borrarSesion();
        vivo.conexion = 'iniciando';
        clearTimeout(timerReconexion);
        timerReconexion = setTimeout(() => iniciar().catch((e) => log('Error al reconectar:', e.message)), 2000);
        return;
      }
      let espera = codigo === DisconnectReason.restartRequired ? 500 : 5000;
      if (reinicioInmediato) { reinicioInmediato = false; espera = 500; pidioCodigo = false; }
      else if (!state.creds.registered && codigo !== DisconnectReason.restartRequired) {
        // Aún no vinculado: esperar más para que WhatsApp no bloquee los intentos.
        intentosSinVincular++;
        pidioCodigo = false;
        espera = Math.min(15 * 60_000, 60_000 * intentosSinVincular);
        vivo.conexion = 'esperando';
        vivo.proximoIntento = Date.now() + espera;
        log(`⏳ No se vinculó a tiempo. Nuevo QR en ${Math.round(espera / 60000)} min (o toca "Mostrar QR ahora").`);
      } else {
        vivo.conexion = 'reconectando';
        log(`🔌 Conexión cerrada (${codigo ?? 'sin código'}). Reconectando...`);
      }
      clearTimeout(timerReconexion);
      timerReconexion = setTimeout(() => iniciar().catch((e) => log('Error al reconectar:', e.message)), espera);
    }
  });
  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    for (const msg of messages) {
      if (type !== 'notify' && !(type === 'append' && msg.key?.fromMe)) continue;
      const ts = Number(msg.messageTimestamp || 0) * 1000;
      if (ts && Date.now() - ts > 3 * 60_000) continue; // ignora mensajes viejos al reconectar
      alRecibir(msg).catch((e) => log('Error procesando mensaje:', e.message));
    }
  });
}


// ===================== Controles para la aplicación =====================
function borrarSesion() {
  try { fs.rmSync(SESION, { recursive: true, force: true }); }
  catch { try { fs.renameSync(SESION, SESION + '-vieja-' + Date.now()); } catch {} }
}

/** Cierra la conexión y vuelve a conectar ya (sirve para mostrar QR o código nuevo). */
export function reconectarAhora() {
  intentosSinVincular = 0;
  clearTimeout(timerReconexion);
  if (sock && vivo.conexion !== 'esperando') { reinicioInmediato = true; try { sock.end(undefined); } catch {} }
  else iniciar().catch((e) => log('Error al reconectar:', e.message));
}

export async function desvincular() {
  log('🔗 Desvinculando WhatsApp a pedido tuyo...');
  try { await sock?.logout(); } catch { borrarSesion(); reconectarAhora(); }
}

export const respuestasApagadas = () => fs.existsSync(BANDERA_APAGADO);
export function apagarRespuestas(apagar) {
  if (apagar) fs.writeFileSync(BANDERA_APAGADO, '1'); else fs.rmSync(BANDERA_APAGADO, { force: true });
  log(apagar ? '⏸️ Respuestas automáticas APAGADAS.' : '▶️ Respuestas automáticas ENCENDIDAS.');
}

export function listarChats() {
  return Object.entries(estado.chats)
    .map(([id, c]) => {
      const ultimo = [...c.historial].reverse().find((m) => typeof m.content === 'string');
      return {
        id, numero: c.numero || '', nombre: c.nombre || '', pausado: estado.pausado(id), pausadoHasta: c.pausadoHasta || 0,
        esperandoSi: !!c.borrador, ultimo: ultimo ? ultimo.content.slice(0, 140) : '', deQuien: ultimo?.role || '', mensajes: c.historial.length,
        actualizado: c.actualizado || 0,
      };
    })
    .sort((a, b) => b.actualizado - a.actualizado);
}
export function verChat(id) {
  const c = estado.chats[id];
  return c ? c.historial.filter((m) => typeof m.content === 'string' && m.content) : [];
}
export function pausarChat(id, minutos) { estado.pausar(id, minutos); }
export function activarChat(id) { estado.reactivar(id); }
export function marcarActividad(id) { estado.chat(id).actualizado = Date.now(); }

// ===================== Enlace para el celular =====================
let enlaceAvisado = '';
export async function avisarEnlace() {
  const url = vivo.enlace;
  if (!url || url === enlaceAvisado || vivo.conexion !== 'conectado') return;
  enlaceAvisado = url;
  let texto = `📱 *Tu tablero de The Neas desde el celular*\n${url}\n\nÁbrelo en Chrome. Si el PC se reinicia, te mando el enlace nuevo aquí mismo.`;
  if (!config.panelClaveHash) {
    if (!config.panelCodigoInicial) {
      const { guardarAjustesInternos } = await import('./ajustes.js');
      guardarAjustesInternos({ PANEL_CODIGO_INICIAL: (await import('node:crypto')).randomBytes(12).toString('hex') });
    }
    texto += `\n\n🔐 Primero crea tu contraseña aquí (sirve una sola vez):\n${url}/entrar.html?codigo=${config.panelCodigoInicial}`;
  }
  try { await acciones.avisarDueno(texto); log('📱 Te mandé por WhatsApp el enlace del tablero para el celular.'); }
  catch { enlaceAvisado = ''; }
}
export function ponerEnlace(url) {
  vivo.enlace = url;
  if (url) log('🔗 Enlace para el celular listo.');
  avisarEnlace();
}
export async function reenviarEnlace() { enlaceAvisado = ''; await avisarEnlace(); }


// ===================== Estados de WhatsApp automáticos =====================
let contactosPedidos = false;
let authKeys = null;
async function cargarContactos() {
  // Clientes que ya escribieron
  estados.agregarContactos(Object.values(estado.chats).map((c) => c.numero && `${c.numero}@s.whatsapp.net`).filter(Boolean));
  // Contactos guardados del celular (una vez por arranque, si tenemos pocos)
  if (!contactosPedidos && estados.totalContactos() < 20 && sock?.resyncAppState) {
    contactosPedidos = true;
    try {
      // Bajar de nuevo la lista completa de contactos guardados (sin tocar la vinculación).
      const cols = ['critical_unblock_low', 'regular_high', 'regular_low', 'regular'];
      await authKeys?.set({ 'app-state-sync-version': Object.fromEntries(cols.map((c) => [c, null])) });
      await sock.resyncAppState(cols, true);
      await dormir(3000);
    } catch (e) { log('No pude leer tus contactos:', e.message); }
  }
  log(`👥 Contactos para los estados: ${estados.totalContactos()}`);
}

async function publicarEnEstados(producto, texto, foto) {
  if (vivo.conexion !== 'conectado') throw new Error('WhatsApp no está conectado');
  const lista = estados.listaContactos();
  const propio = `${yo.pn}@s.whatsapp.net`;
  if (!lista.includes(propio)) lista.push(propio);
  const imagen = /^https?:/.test(foto) ? { url: foto } : fs.readFileSync(foto);
  await sock.sendMessage('status@broadcast', { image: imagen, caption: texto }, { statusJidList: lista, broadcast: true });
  log(`📢 Estado publicado: ${producto.nombre} (lo pueden ver ${lista.length - 1} contactos)`);
}
const numeroNegocio = () => config.numeroNegocio || yo.pn;
export async function publicarEstadoAhora() {
  const p = await estados.publicarSiguiente(publicarEnEstados, numeroNegocio());
  return p.nombre;
}
export const infoEstados = estados.infoEstados;
export const vistaEstados = () => estados.vistaPrevia(numeroNegocio(), 3);

setInterval(async () => {
  if (!config.estadosAuto || vivo.conexion !== 'conectado') return;
  const marca = estados.tocaPublicar(estados.registroEstados());
  if (!marca) return;
  try { await estados.publicarSiguiente(publicarEnEstados, numeroNegocio(), marca); }
  catch (e) { estados.marcarRevisado(marca); log('No se pudo publicar el estado:', e.message); }
}, 60_000).unref();

// ===================== Seguimiento a quien no compró =====================
setInterval(async () => {
  if (!config.seguimiento || vivo.conexion !== 'conectado') return;
  const ids = elegirSeguimientos(estado.chats, { horas: config.seguimientoHoras, pausado: (id) => estado.pausado(id), permitido: debeResponder });
  for (const id of ids.slice(0, 5)) {
    const c = estado.chat(id);
    c.seguimiento = Date.now();
    const texto = textoSeguimiento(c);
    try {
      await acciones.enviarTexto(id, texto);
      c.historial.push({ role: 'assistant', content: texto });
      log(`🔁 Seguimiento enviado a ${c.numero || id}`);
    } catch (e) { log('No se pudo enviar el seguimiento:', e.message); }
    estado.guardar();
    await dormir(20_000 + Math.random() * 40_000);
  }
}, 10 * 60_000).unref();

// ===================== Oficina: el gerente manda el plan del día =====================
const MARCA_RESUMEN = path.join(RAIZ, 'datos', 'oficina-resumen.txt');
setInterval(async () => {
  if (!config.oficinaResumen || vivo.conexion !== 'conectado') return;
  const { dia, hora } = estados.horaBogota();
  if (hora !== config.oficinaHora) return;
  let ultimo = '';
  try { ultimo = fs.readFileSync(MARCA_RESUMEN, 'utf8').trim(); } catch { /* primera vez */ }
  if (ultimo === dia) return;
  fs.writeFileSync(MARCA_RESUMEN, dia);
  try {
    const of = armarOficina({ pedidos: leerPedidos(), chats: listarChats(), vivo, respondiendo: !respuestasApagadas(), estados: estados.infoEstados() }, new Date(), leerHechas());
    await acciones.avisarDueno(resumenWhatsApp(of));
    log('🏢 Plan del día enviado a tu WhatsApp.');
  } catch (e) { log('No se pudo enviar el plan del día:', e.message); }
}, 60_000).unref();
