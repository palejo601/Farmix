// Backend local de la aplicación: API REST + el tablero (solo accesible desde este PC).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { RAIZ, config } from './config.js';
import { catalogo } from './catalogo.js';
import { leerPedidos, cambiarEstadoPedido, metricas, ESTADOS_PEDIDO } from './pedidos.js';
import { ajustesPublicos, guardarAjustes } from './ajustes.js';
import { iniciaConWindows, ponerInicioConWindows, abrir } from './sistema.js';

export const PUERTO = Number(process.env.AGENTE_PUERTO || 3434);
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
    })],
    ['GET', /^\/api\/metricas$/, () => metricas(leerPedidos(DATOS), wa.listarChats())],
    ['GET', /^\/api\/chats$/, () => wa.listarChats()],
    ['GET', /^\/api\/chats\/([^/]+)$/, (m) => wa.verChat(decodeURIComponent(m[1]))],
    ['POST', /^\/api\/chats\/([^/]+)\/pausar$/, (m, b) => { wa.pausarChat(decodeURIComponent(m[1]), Number(b.minutos) || 1440); return { ok: true }; }],
    ['POST', /^\/api\/chats\/([^/]+)\/activar$/, (m) => { wa.activarChat(decodeURIComponent(m[1])); return { ok: true }; }],
    ['GET', /^\/api\/pedidos$/, () => ({ pedidos: leerPedidos(DATOS).reverse(), estados: ESTADOS_PEDIDO })],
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
        case 'abrirCarpeta': abrir(RAIZ); break;
        case 'cerrarAgente': setTimeout(() => process.exit(4), 300); break;
        default: throw new Error('Acción desconocida');
      }
      return { ok: true };
    }],
  ];

  return http.createServer(async (req, res) => {
    try {
      // Solo este PC: evita que una página web externa use la API.
      const host = (req.headers.host || '').split(':')[0];
      if (!['localhost', '127.0.0.1'].includes(host)) return responder(res, 403, { error: 'Prohibido' });
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.headers['x-agente'] !== '1') return responder(res, 403, { error: 'Falta cabecera' });
        for (const [metodo, patron, fn] of rutas) {
          const m = url.pathname.match(patron);
          if (m && metodo === req.method) {
            const b = req.method === 'GET' ? {} : await cuerpo(req);
            return responder(res, 200, await fn(m, b));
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
