// Backend local de la aplicación: API REST + el tablero (solo accesible desde este PC).
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ, config } from './config.js';
import QRCode from 'qrcode';
import { catalogo } from './catalogo.js';
import { leerPedidos, cambiarEstadoPedido, metricas, ESTADOS_PEDIDO } from './pedidos.js';
import { ajustesPublicos, guardarAjustes, guardarHash, guardarAjustesInternos } from './ajustes.js';
import { armarOficina, leerHechas, marcarTarea } from './oficina.js';
import { iniciaConWindows, ponerInicioConWindows, abrir } from './sistema.js';

export const PUERTO = Number(process.env.AGENTE_PUERTO || 3434);
// Modo servidor (en internet): pide contraseña. La contraseña se guarda como hash en config.env (PANEL_CLAVE_HASH).
const PUBLICO_INTERNET = process.env.AGENTE_PUBLICO === '1';
const sesiones = new Map(); // token -> vence
const intentos = new Map(); // ip -> { n, hasta }

export function hashClave(clave, sal = crypto.randomBytes(16).toString('hex')) {
  return `${sal}:${crypto.scryptSync(String(clave), sal, 32).toString('hex')}`;
}
function claveCorrecta(clave, guardado) {
  const [sal, h] = String(guardado || '').split(':');
  if (!sal || !h) return false;
  const a = Buffer.from(h, 'hex');
  const b = crypto.scryptSync(String(clave), sal, 32);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const leerCookie = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((x) => x[0]));
const esLocal = (req) => ['localhost', '127.0.0.1'].includes((req.headers.host || '').split(':')[0]) && !req.headers['cf-connecting-ip'] && !req.headers['x-forwarded-for'];
function autenticado(req) {
  if (!PUBLICO_INTERNET && esLocal(req)) return true;
  const t = leerCookie(req).neas;
  const vence = t && sesiones.get(t);
  return !!vence && vence > Date.now();
}
const DATOS = path.join(RAIZ, 'datos');
const PUBLICO = path.join(RAIZ, 'app', 'publico');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

function responder(res, codigo, datos) {
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(datos));
}

async function cuerpo(req) {
  let t = '';
  for await (const parte of req) { t += parte; if (t.length > 100_000) throw new Error('Muy grande'); }
  return t ? JSON.parse(t) : {};
}

/** wa: funciones del módulo de WhatsApp (se inyectan para poder probar sin WhatsApp). */
export function crearServidor(wa) {
  const rutas = [
    ['GET', /^\/api\/estado$/, () => ({
      conexion: wa.vivo.conexion, qr: wa.vivo.qr, codigo: wa.vivo.codigo, numero: wa.vivo.numero, proximoIntento: wa.vivo.proximoIntento,
      respondiendo: !wa.respuestasApagadas(), modo: config.modo, numerosPrueba: config.numerosPrueba, claveIA: !!config.groqKey,
      inicioWindows: iniciaConWindows(), tienda: catalogo.tienda, vendedora: config.nombreVendedor,
      enlace: wa.vivo.enlace || '', claveTablero: !!config.panelClaveHash,
    })],
    ['GET', /^\/api\/enlace$/, async () => ({ enlace: wa.vivo.enlace || '', qr: wa.vivo.enlace ? await QRCode.toDataURL(wa.vivo.enlace, { width: 300, margin: 1 }) : '', claveTablero: !!config.panelClaveHash })],
    ['POST', /^\/api\/enlace\/reenviar$/, async () => { await wa.reenviarEnlace?.(); return { ok: true }; }],
    ['GET', /^\/api\/estados$/, () => ({ ...wa.infoEstados(), vista: wa.vistaEstados() })],
    ['POST', /^\/api\/estados\/publicar$/, async () => ({ ok: true, producto: await wa.publicarEstadoAhora() })],
    ['GET', /^\/api\/oficina$/, () => armarOficina({
      pedidos: leerPedidos(DATOS), chats: wa.listarChats(), vivo: wa.vivo, respondiendo: !wa.respuestasApagadas(), estados: wa.infoEstados?.() || {},
    }, new Date(), leerHechas(DATOS))],
    ['POST', /^\/api\/oficina\/tarea$/, (m, b) => marcarTarea(b.id, !!b.hecho, new Date(), DATOS)],
    ['GET', /^\/api\/metricas$/, () => metricas(leerPedidos(DATOS), wa.listarChats())],
    ['GET', /^\/api\/chats$/, () => wa.listarChats()],
    ['GET', /^\/api\/chats\/([^/]+)$/, (m) => wa.verChat(decodeURIComponent(m[1]))],
    ['POST', /^\/api\/chats\/([^/]+)\/pausar$/, (m, b) => { wa.pausarChat(decodeURIComponent(m[1]), Number(b.minutos) || 1440); return { ok: true }; }],
    ['POST', /^\/api\/chats\/([^/]+)\/activar$/, (m) => { wa.activarChat(decodeURIComponent(m[1])); return { ok: true }; }],
    ['GET', /^\/api\/pedidos$/, () => ({ pedidos: leerPedidos(DATOS).reverse(), estados: ESTADOS_PEDIDO })],
    ['GET', /^\/api\/pedidos\.csv$/, () => ({ __archivo: path.join(DATOS, 'pedidos.csv') })],
    ['PATCH', /^\/api\/pedidos\/([^/]+)$/, (m, b) => cambiarEstadoPedido(decodeURIComponent(m[1]), b.estado, DATOS)],
    ['GET', /^\/api\/catalogo$/, () => catalogo.productos.map(({ id, nombre, precio, opciones, descripcion, dropi_id }) => ({ id, nombre, precio, opciones, descripcion, dropi_id }))],
    ['GET', /^\/api\/eventos$/, () => wa.vivo.eventos.slice(-80).reverse()],
    ['GET', /^\/api\/ajustes$/, () => ({ ...ajustesPublicos(), inicioWindows: iniciaConWindows() })],
    ['PUT', /^\/api\/ajustes$/, (m, b) => guardarAjustes(b)],
    ['POST', /^\/api\/control$/, (m, b) => {
      switch (b.accion) {
        case 'respuestas': wa.apagarRespuestas(!b.encender); break;
        case 'qrAhora': guardarAjustes({ NUMERO_WHATSAPP_NEGOCIO: '' }); wa.reconectarAhora(); break;
        case 'codigo': guardarAjustes({ NUMERO_WHATSAPP_NEGOCIO: b.numero }); wa.reconectarAhora(); break;
        case 'desvincular': wa.desvincular(); break;
        case 'inicioWindows': return { inicioWindows: ponerInicioConWindows(!!b.activar) };
        case 'abrirExcel': abrir(path.join(DATOS, 'pedidos.csv')); break;
        case 'salir': sesiones.clear(); break;
        case 'abrirCarpeta': abrir(RAIZ); break;
        case 'cerrarAgente': setTimeout(() => process.exit(4), 300); break;
        default: throw new Error('Acción desconocida');
      }
      return { ok: true };
    }],
  ];

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      // Desde este PC entra directo; desde el celular (enlace seguro) o internet pide contraseña.
      if (PUBLICO_INTERNET || !esLocal(req)) {
        if (url.pathname === '/api/primera-clave' && req.method === 'POST') {
          // Enlace de un solo uso para crear la contraseña la primera vez.
          const b = await cuerpo(req);
          if (config.panelClaveHash || !config.panelCodigoInicial || b.codigo !== config.panelCodigoInicial) return responder(res, 403, { error: 'Este enlace ya no sirve' });
          if (String(b.clave || '').length < 8) return responder(res, 400, { error: 'Mínimo 8 caracteres' });
          guardarHash(hashClave(b.clave));
          guardarAjustesInternos({ PANEL_CODIGO_INICIAL: '' });
          return responder(res, 200, { ok: true });
        }
        if (url.pathname === '/api/login' && req.method === 'POST') {
          const ip = String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim();
          const reg = intentos.get(ip) || { n: 0, hasta: 0 };
          if (reg.hasta > Date.now()) return responder(res, 429, { error: 'Demasiados intentos. Espera 15 minutos.' });
          const b = await cuerpo(req);
          if (!claveCorrecta(b.clave, config.panelClaveHash)) {
            reg.n++; if (reg.n >= 5) { reg.n = 0; reg.hasta = Date.now() + 15 * 60_000; }
            intentos.set(ip, reg);
            return responder(res, 401, { error: 'Contraseña incorrecta' });
          }
          intentos.delete(ip);
          const token = crypto.randomBytes(32).toString('hex');
          sesiones.set(token, Date.now() + 30 * 86400_000);
          res.setHeader('Set-Cookie', `neas=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${30 * 86400}`);
          return responder(res, 200, { ok: true });
        }
        if (!autenticado(req)) {
          if (url.pathname.startsWith('/api/')) return responder(res, 401, { error: 'Inicia sesión' });
          const libres = ['/entrar.html', '/estilos.css', '/favicon.png', '/logo.png', '/marca-n.png'];
          if (!libres.includes(url.pathname) && !url.pathname.startsWith('/fuentes/')) { res.writeHead(302, { Location: '/entrar.html' }); return res.end(); }
        }
      }
      if (url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.headers['x-agente'] !== '1') return responder(res, 403, { error: 'Falta cabecera' });
        for (const [metodo, patron, fn] of rutas) {
          const m = url.pathname.match(patron);
          if (m && metodo === req.method) {
            const b = req.method === 'GET' ? {} : await cuerpo(req);
            const r = await fn(m, b);
            if (r && r.__archivo) {
              if (!fs.existsSync(r.__archivo)) return responder(res, 404, { error: 'Aún no hay pedidos' });
              res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="pedidos-the-neas.csv"' });
              return fs.createReadStream(r.__archivo).pipe(res);
            }
            return responder(res, 200, r);
          }
        }
        return responder(res, 404, { error: 'No existe' });
      }
      const archivo = path.join(PUBLICO, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname).replace(/^([/\\])+/, ''));
      if (!archivo.startsWith(PUBLICO) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) { res.writeHead(404); return res.end('No existe'); }
      res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream' });
      fs.createReadStream(archivo).pipe(res);
    } catch (e) {
      responder(res, 400, { error: e.message });
    }
  });
}

export function arrancarServidor(wa, log = console.log) {
  const s = crearServidor(wa);
  s.on('error', (e) => log('⚠️ No pude abrir el tablero en el puerto', PUERTO, e.message));
  s.listen(PUERTO, '127.0.0.1', () => log(`🖥️  Tablero listo en http://localhost:${PUERTO}`));
  return s;
}
