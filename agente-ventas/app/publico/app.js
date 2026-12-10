// Tablero de The Neas: habla con el backend local (/api/...).
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const pesos = (n) => '$' + Math.round(n || 0).toLocaleString('es-CO');
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const formato = (t) => esc(t).replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
const telefono = (n) => (n ? '+' + String(n).replace(/^(\d{2})(\d{3})(\d{3})(\d{4})$/, '$1 $2 $3 $4') : '');

async function api(ruta, metodo = 'GET', datos) {
  const r = await fetch('/api/' + ruta, {
    method: metodo,
    headers: metodo === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Agente': '1' },
    body: datos ? JSON.stringify(datos) : undefined,
  });
  if (r.status === 401) { location.href = '/entrar.html'; throw new Error('Inicia sesión'); }
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || 'Error');
  return j;
}

function toast(t) {
  const el = $('#toast');
  el.textContent = t;
  el.classList.add('ver');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('ver'), 2400);
}

// ---------------- navegación ----------------
const TITULOS = { resumen: 'Resumen del negocio', oficina: 'Oficina virtual', chats: 'Conversaciones', pedidos: 'Pedidos', catalogo: 'Catálogo', ajustes: 'Ajustes' };
let vista = 'resumen';
function irA(v) {
  vista = v;
  $$('.menu button').forEach((b) => b.classList.toggle('activo', b.dataset.vista === v));
  $$('.vista').forEach((s) => s.classList.toggle('oculto', s.id !== 'vista-' + v));
  $('#titulo-vista').textContent = TITULOS[v];
  refrescar();
}
$$('.menu button').forEach((b) => b.addEventListener('click', () => irA(b.dataset.vista)));

function saludo() {
  const h = new Date().getHours();
  $('#saludo').textContent = (h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') + ' · ' + new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
}

// ---------------- estado / conexión ----------------
let estado = {};
let modoCodigo = false;
async function cargarEstado() {
  estado = await api('estado');
  const p = $('#pastilla');
  const textos = {
    conectado: 'WhatsApp conectado · ' + telefono(estado.numero), qr: 'Falta vincular WhatsApp', codigo: 'Esperando el código',
    esperando: 'Esperando para reintentar', reconectando: 'Reconectando…', conectando: 'Conectando…', iniciando: 'Iniciando…',
  };
  p.className = 'pastilla ' + (estado.conexion === 'conectado' ? 'ok' : ['qr', 'codigo', 'esperando'].includes(estado.conexion) ? 'mal' : '');
  p.querySelector('span').textContent = textos[estado.conexion] || estado.conexion;
  $('#sw-respondiendo').checked = estado.respondiendo;
  $('#sw-texto').textContent = estado.respondiendo ? `${estado.vendedora} atendiendo` : `${estado.vendedora} en pausa`;
  $('#nombre-v').textContent = estado.vendedora;
  $('#avatar-v').textContent = (estado.vendedora || 'N')[0].toUpperCase();

  const avisos = [];
  if (!estado.claveIA) avisos.push('Falta la clave de la IA: pégala en <b>Ajustes</b> para que Nea pueda responder.');
  if (estado.modo === 'prueba') avisos.push(estado.numerosPrueba.length ? `Modo prueba: solo responde a ${estado.numerosPrueba.map(telefono).join(', ')}. Cuando estés listo, cámbialo en <b>Ajustes → Todos los clientes</b>.` : 'Modo prueba sin números: Nea no le responde a nadie. Agrega un número de prueba o elige <b>Todos los clientes</b> en Ajustes.');
  if (!estado.respondiendo) avisos.push('Las respuestas automáticas están apagadas. Nadie recibe respuesta de Nea.');
  $('#aviso').innerHTML = avisos.join('<br>');
  $('#aviso').classList.toggle('oculto', !avisos.length);
  pintarVincular();
}

function pintarVincular() {
  const necesita = ['qr', 'codigo', 'esperando'].includes(estado.conexion);
  $('#capa-vincular').classList.toggle('oculto', !necesita);
  if (!necesita) return;
  const c = $('#vincular-cuerpo');
  if (estado.conexion === 'qr' && estado.qr) {
    c.innerHTML = `<div class="qr-caja"><img src="${estado.qr}" alt="Código QR"></div>`;
    $('#paso-3').innerHTML = 'Apunta la cámara a este código (se renueva solo)';
  } else if (estado.conexion === 'codigo' && estado.codigo) {
    c.innerHTML = `<div class="codigo-grande">${esc(estado.codigo)}</div>`;
    $('#paso-3').innerHTML = 'Toca <b>Vincular con el número de teléfono</b> y escribe este código';
  } else {
    const min = Math.max(0, Math.ceil((estado.proximoIntento - Date.now()) / 60000));
    c.innerHTML = `<div class="espera">El código anterior venció. Nuevo intento en ${min} min.<br><br><button class="btn" id="btn-qr-ya">Mostrar QR ahora</button></div>`;
    $('#btn-qr-ya').onclick = () => api('control', 'POST', { accion: 'qrAhora' }).then(() => toast('Generando QR…'));
  }
}
$('#btn-usar-codigo').onclick = () => { modoCodigo = !modoCodigo; $('#form-codigo').classList.toggle('oculto', !modoCodigo); };
$('#btn-pedir-codigo').onclick = async () => {
  const numero = $('#num-negocio').value.replace(/\D/g, '');
  if (numero.length < 11) return toast('Escribe el número con 57 adelante');
  await api('control', 'POST', { accion: 'codigo', numero });
  toast('Pidiendo código a WhatsApp…');
};

$('#sw-respondiendo').addEventListener('change', async (e) => {
  await api('control', 'POST', { accion: 'respuestas', encender: e.target.checked });
  toast(e.target.checked ? 'Nea vuelve a atender' : 'Nea quedó en pausa');
  cargarEstado();
});

// ---------------- resumen ----------------
function grafico(dias) {
  const W = 720, H = 190, pad = 26, n = dias.length, ancho = (W - pad * 2) / n;
  const maxV = Math.max(1, ...dias.map((d) => d.ventas));
  const maxP = Math.max(1, ...dias.map((d) => d.pedidos));
  let barras = '', puntos = '';
  dias.forEach((d, i) => {
    const x = pad + i * ancho + ancho * 0.22, w = ancho * 0.56;
    const h = (d.ventas / maxV) * (H - 50);
    const y = H - 22 - h;
    const etq = new Date(d.dia + 'T12:00').toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric' });
    barras += `<rect x="${x}" y="${y}" width="${w}" height="${Math.max(h, 2)}" rx="6" fill="url(#gv)"/>`;
    if (d.ventas) barras += `<text class="valor" x="${x + w / 2}" y="${y - 6}" text-anchor="middle">${pesos(d.ventas).replace('.000', 'k')}</text>`;
    barras += `<text class="eje" x="${x + w / 2}" y="${H - 4}" text-anchor="middle">${etq}</text>`;
    const py = H - 22 - (d.pedidos / maxP) * (H - 60) * 0.9;
    puntos += `${i ? 'L' : 'M'}${x + w / 2},${py} `;
  });
  $('#grafico').innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <defs><linearGradient id="gv" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#3be397"/><stop offset="1" stop-color="#064d2e"/></linearGradient></defs>
    <line x1="${pad}" x2="${W - pad}" y1="${H - 22}" y2="${H - 22}" stroke="#1b2a20"/>
    ${barras}<path d="${puntos}" fill="none" stroke="#f2f7f4" stroke-width="2" stroke-dasharray="4 4" opacity=".7"/></svg>`;
}

const COLOR_ESTADO = { confirmado: '#f2b544', 'creado en Dropi': '#6cc4ff', enviado: '#9b8cff', entregado: '#08ca73', devuelto: '#ff6b6b', cancelado: '#5c7365' };

async function cargarResumen() {
  const m = await api('metricas');
  $('#k-ventas').textContent = pesos(m.ventas);
  $('#k-ventas-hoy').textContent = pesos(m.ventasHoy);
  $('#k-pedidos').textContent = m.pedidos;
  $('#k-pedidos-hoy').textContent = m.pedidosHoy;
  $('#k-esperando').textContent = m.esperandoSi;
  $('#k-chats').textContent = m.conversaciones;
  $('#k-chats-hoy').textContent = m.conversacionesHoy;
  $('#k-conversion').textContent = m.conversion + '%';
  $('#k-ticket').textContent = pesos(m.ticketPromedio);
  $('#badge-pedidos').textContent = m.porEstado.confirmado || '';
  grafico(m.porDia);
  const maxU = Math.max(1, ...m.topProductos.map((p) => p.unidades));
  $('#top').innerHTML = m.topProductos.length
    ? m.topProductos.map((p, i) => `<li><span class="pos">${i + 1}</span><span class="nom">${esc(p.nombre)}</span><span class="cant">${p.unidades} und · ${pesos(p.ventas)}</span><span class="barra-p"><i style="width:${(p.unidades / maxU) * 100}%"></i></span></li>`).join('')
    : '<li class="vacio" style="display:block;padding:30px 0">Aún no hay ventas. ¡La primera está cerca!</li>';
  const totalE = Math.max(1, ...Object.values(m.porEstado));
  const etapas = ['confirmado', 'creado en Dropi', 'enviado', 'entregado', 'devuelto'];
  $('#embudo').innerHTML = etapas.map((e) => `<div class="etapa"><span class="n">${m.porEstado[e] || 0}</span><span class="t">${e}</span><span class="linea"><i style="width:${((m.porEstado[e] || 0) / totalE) * 100}%;background:${COLOR_ESTADO[e]}"></i></span></div>`).join('');
  const ev = await api('eventos');
  $('#eventos').innerHTML = ev.map((e) => `<li><time>${new Date(e.t).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' })}</time><span>${esc(e.texto)}</span></li>`).join('') || '<li><span></span><span class="vacio">Sin actividad todavía</span></li>';
}

// ---------------- chats ----------------
let chats = [];
let chatActual = null;
async function cargarChats() {
  chats = await api('chats');
  const q = $('#buscar-chat').value.toLowerCase();
  const lista = chats.filter((c) => !q || (c.numero + c.nombre).toLowerCase().includes(q));
  $('#badge-chats').textContent = chats.filter((c) => c.esperandoSi).length || '';
  $('#lista-chats').innerHTML = lista.map((c) => {
    const nombre = c.nombre || telefono(c.numero) || 'Cliente';
    const etq = c.pausado ? '<span class="etq pausa">En pausa</span>' : c.esperandoSi ? '<span class="etq si">Espera SÍ</span>' : '';
    return `<li data-id="${esc(c.id)}" class="${c.id === chatActual ? 'activo' : ''}"><span class="ini">${esc(c.nombre ? c.nombre.trim()[0].toUpperCase() : String(c.numero).slice(-2) || 'C')}</span><span class="c-nom">${esc(nombre)}</span>${etq || '<span></span>'}<span class="c-ult">${c.deQuien === 'assistant' ? 'Nea: ' : ''}${esc(c.ultimo)}</span></li>`;
  }).join('') || '<li class="vacio" style="display:block">Todavía no hay conversaciones.</li>';
  $$('#lista-chats li[data-id]').forEach((li) => (li.onclick = () => abrirChat(li.dataset.id)));
  if (chatActual) pintarChat();
}
$('#buscar-chat').addEventListener('input', cargarChats);

async function abrirChat(id) { chatActual = id; await cargarChats(); }
async function pintarChat() {
  const c = chats.find((x) => x.id === chatActual);
  if (!c) return;
  const msgs = await api('chats/' + encodeURIComponent(c.id));
  const nombre = c.nombre || telefono(c.numero) || 'Cliente';
  $('#chat-panel').innerHTML = `
    <div class="chat-cab"><div><div class="quien">${esc(nombre)}</div><div class="sub">${esc(telefono(c.numero))} · ${c.mensajes} mensajes</div></div>
    <div>${c.pausado ? `<span class="etq pausa">Nea no responde aquí</span> <button class="btn mini" id="b-act">Que Nea vuelva a atender</button>` : `<button class="btn sec mini" id="b-pau">Atender yo (pausar a Nea)</button>`}</div></div>
    <div class="mensajes" id="mensajes">${msgs.flatMap((m) => {
      const sis = /^\(.*\)$/.test(m.content.trim());
      const partes = m.role === 'user' ? [m.content] : m.content.split(/\n\s*-{3,}\s*\n/);
      return partes.map((t) => `<div class="burbuja ${sis ? 'sis' : m.role === 'user' ? 'cli' : 'bot'}">${formato(t.trim())}</div>`);
    }).join('')}</div>`;
  const caja = $('#mensajes');
  caja.scrollTop = caja.scrollHeight;
  if ($('#b-act')) $('#b-act').onclick = () => api(`chats/${encodeURIComponent(c.id)}/activar`, 'POST', {}).then(() => { toast('Nea vuelve a atender este chat'); cargarChats(); });
  if ($('#b-pau')) $('#b-pau').onclick = () => api(`chats/${encodeURIComponent(c.id)}/pausar`, 'POST', { minutos: 1440 }).then(() => { toast('Pausada 24 h en este chat'); cargarChats(); });
}

// ---------------- pedidos ----------------
let filtro = 'todos';
async function cargarPedidos() {
  const { pedidos, estados } = await api('pedidos');
  $('#filtros-pedidos').innerHTML = ['todos', ...estados].map((e) => `<button data-f="${e}" class="${e === filtro ? 'activo' : ''}">${e}${e === 'todos' ? ` (${pedidos.length})` : ` (${pedidos.filter((p) => p.estado === e).length})`}</button>`).join('');
  $$('#filtros-pedidos button').forEach((b) => (b.onclick = () => { filtro = b.dataset.f; cargarPedidos(); }));
  const lista = pedidos.filter((p) => filtro === 'todos' || p.estado === filtro);
  $('#sin-pedidos').classList.toggle('oculto', pedidos.length > 0);
  $('#tabla-pedidos').innerHTML = lista.map((p) => `<tr>
      <td><div class="id">${esc(p.id)}</div><div class="fecha">${new Date(p.fecha).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })}</div></td>
      <td><b>${esc(p.nombre)}</b><div class="muted">${esc(telefono('57' + p.celular))}</div></td>
      <td>${p.items.map((i) => `${i.cantidad} × ${esc(i.nombre)}${i.opcion ? ` <span class="muted">(${esc(i.opcion)})</span>` : ''}<div class="muted">ID Dropi ${esc(i.dropi_id)}</div>`).join('')}</td>
      <td>${esc(p.ciudad)}, ${esc(p.departamento)}<div class="muted">${esc(p.direccion)} · ${esc(p.barrio)}</div></td>
      <td class="der total">${pesos(p.total)}</td>
      <td><select data-id="${esc(p.id)}" style="border-color:${COLOR_ESTADO[p.estado]}">${estados.map((e) => `<option ${e === p.estado ? 'selected' : ''}>${e}</option>`).join('')}</select></td>
    </tr>`).join('');
  $$('#tabla-pedidos select').forEach((s) => (s.onchange = () => api('pedidos/' + s.dataset.id, 'PATCH', { estado: s.value }).then(() => { toast('Pedido ' + s.value); cargarPedidos(); })));
}
const enEstePC = ['localhost', '127.0.0.1'].includes(location.hostname);
$('#btn-excel').onclick = () => !enEstePC ? (location.href = '/api/pedidos.csv') : api('control', 'POST', { accion: 'abrirExcel' }).then(() => toast('Abriendo en Excel…')).catch(() => toast('Aún no hay pedidos'));

// ---------------- catálogo ----------------
async function cargarCatalogo() {
  const productos = await api('catalogo');
  $('#catalogo').innerHTML = productos.map((p) => `<article class="producto"><span class="num">PRODUCTO ${p.id} · DROPI ${esc(p.dropi_id)}</span><h3>${esc(p.nombre)}</h3><span class="precio">${pesos(p.precio)}</span><p>${esc(p.descripcion)}</p>${p.opciones.length ? `<div class="ops">${p.opciones.map((o) => `<span>${esc(o)}</span>`).join('')}</div>` : ''}</article>`).join('');
}

// ---------------- ajustes ----------------
let modoElegido = 'prueba';
async function cargarAjustes() {
  const a = await api('ajustes');
  const f = $('#form-ajustes');
  f.NUMEROS_PRUEBA.value = a.numerosPrueba.join(', ');
  f.NO_RESPONDER.value = a.noResponder.join(', ');
  f.NOMBRE_VENDEDOR.value = a.nombreVendedor;
  f.DUENO_NUMERO.value = a.duenoNumero;
  f.PAUSA_MANUAL_MIN.value = a.pausaManualMin;
  f.GROQ_API_KEY.value = '';
  f.ESTADOS_AUTO.checked = !!a.estadosAuto;
  f.ESTADOS_HORAS.value = (a.estadosHoras.length ? a.estadosHoras : [9, 13, 19]).join(', ');
  cargarEstados();
  if ($('#chk-inicio')) $('#chk-inicio').checked = a.inicioWindows;
  const ec = $('#estado-clave');
  ec.textContent = a.claveIA ? '✓ Clave de IA configurada' : '⚠ Falta la clave de IA';
  ec.className = 'estado-clave ' + (a.claveIA ? 'ok' : 'mal');
  ponerModo(a.modo);
  cargarEnlace();
}
async function cargarEstados() {
  const e = await api('estados');
  const ult = e.ultimo ? ` Último: ${esc(e.ultimo.producto)} (${new Date(e.ultimo.t).toLocaleString('es-CO')}).` : '';
  $('#estados-info').innerHTML = `Rota tus productos con foto, precio y enlace para pedir. Lo ven ${e.contactos} contactos guardados.${ult}<br><small>Siguiente: ${esc(e.vista[0]?.nombre || '—')}</small>`;
}
$('#btn-estado-ahora').onclick = async (ev) => {
  ev.target.disabled = true;
  try { const r = await api('estados/publicar', 'POST', {}); toast('Publicado: ' + r.producto); cargarEstados(); }
  finally { ev.target.disabled = false; }
};
async function cargarEnlace() {
  if (!$('#enlace-qr')) return;
  const e = await api('enlace');
  $('#enlace-qr').innerHTML = e.qr ? `<img src="${e.qr}" alt="QR del enlace">` : '';
  $('#enlace-texto').innerHTML = e.enlace
    ? `Escanea el código con la cámara del celular o abre:<br><b>${esc(e.enlace)}</b><br><small>${e.claveTablero ? 'Pide tu contraseña del tablero.' : 'La primera vez te pedirá crear una contraseña (te llegó el enlace por WhatsApp).'} El enlace cambia si el PC se reinicia: te llega el nuevo por WhatsApp.</small>`
    : 'Creando el enlace seguro… (necesita internet). Vuelve en un minuto.';
}
if ($('#btn-reenviar')) $('#btn-reenviar').onclick = () => api('enlace/reenviar', 'POST', {}).then(() => toast('Te lo mandé a tu WhatsApp'));
function ponerModo(m) { modoElegido = m; $$('#seg-modo button').forEach((b) => b.classList.toggle('activo', b.dataset.modo === m)); }
$$('#seg-modo button').forEach((b) => (b.onclick = () => ponerModo(b.dataset.modo)));
$('#form-ajustes').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (modoElegido === 'todos' && estado.modo !== 'todos' && !confirm('Desde ahora Nea le responderá a TODOS los que te escriban. ¿Seguro?')) return;
  await api('ajustes', 'PUT', {
    MODO: modoElegido, NUMEROS_PRUEBA: f.NUMEROS_PRUEBA.value, NO_RESPONDER: f.NO_RESPONDER.value, NOMBRE_VENDEDOR: f.NOMBRE_VENDEDOR.value,
    DUENO_NUMERO: f.DUENO_NUMERO.value, PAUSA_MANUAL_MIN: f.PAUSA_MANUAL_MIN.value, GROQ_API_KEY: f.GROQ_API_KEY.value,
    ESTADOS_AUTO: f.ESTADOS_AUTO.checked, ESTADOS_HORAS: f.ESTADOS_HORAS.value,
  });
  $('#guardado').textContent = '✓ Guardado';
  setTimeout(() => ($('#guardado').textContent = ''), 2500);
  cargarAjustes();
  cargarEstado();
});
$('#chk-inicio')?.addEventListener('change', async (e) => {
  const r = await api('control', 'POST', { accion: 'inicioWindows', activar: e.target.checked });
  toast(r.inicioWindows ? 'Se encenderá solo con el PC' : 'Ya no arranca con el PC');
});
if ($('#btn-carpeta')) $('#btn-carpeta').onclick = () => api('control', 'POST', { accion: 'abrirCarpeta' });
$('#btn-desvincular').onclick = () => { if (confirm('¿Desvincular WhatsApp? Tendrás que escanear el QR otra vez.')) api('control', 'POST', { accion: 'desvincular' }).then(() => toast('Desvinculando…')); };
$('#btn-cerrar').onclick = () => { if (confirm('¿Apagar el agente? Nadie recibirá respuestas hasta que lo vuelvas a abrir.')) api('control', 'POST', { accion: 'cerrarAgente' }).then(() => { document.body.innerHTML = '<div class="vacio" style="padding-top:30vh">Agente apagado. Ábrelo de nuevo desde el ícono del Escritorio.</div>'; }); };

// En el servidor ya corre 24/7: no aplica lo de Windows.
if (!enEstePC) {
  $('#tarjeta-celular')?.remove();
  const chk = $('#chk-inicio').closest('label');
  chk.outerHTML = '<p class="estado-clave ok">✓ Corriendo en el servidor en internet, 24/7, aunque apagues el PC.</p>';
  $('#btn-carpeta').remove();
}

// ---------------- ciclo ----------------
// ---------------- oficina virtual ----------------
const ICONOS_PUESTO = {
  gerencia: '<path d="M12 3l8 4v2H4V7l8-4zM5 10h2v7H5zm6 0h2v7h-2zm6 0h2v7h-2zM4 18h16v2H4z"/>',
  ventas: '<path d="M4 4h16v11H7l-3 3V4zm4 4v2h8V8H8zm0 3v2h5v-2H8z"/>',
  marketing: '<path d="M3 10v4h3l5 4V6L6 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/>',
  pedidos: '<path d="M3 7l9-4 9 4v10l-9 4-9-4V7zm9 2.2L6.2 6.7 12 4.2l5.8 2.5L12 9.2zM5 8.5v7.2l6 2.7v-7.2L5 8.5z"/>',
  finanzas: '<path d="M4 19h16v2H4zM6 10h3v7H6zm5-4h3v11h-3zm5 7h3v4h-3z"/>',
};
const ESTADO_PUESTO = { trabajando: 'Trabajando', esperando: 'En espera', alerta: 'Necesita atención' };
async function cargarOficina() {
  const o = await api('oficina');
  $('#of-foco').textContent = o.foco;
  $('#of-piso').innerHTML = o.puestos.map((p) => `
    <article class="puesto ${p.id === 'gerencia' ? 'jefe' : ''} ${p.estado}">
      <div class="puesto-cab">
        <div class="monitor"><svg viewBox="0 0 24 24">${ICONOS_PUESTO[p.id] || ''}</svg><span class="luz"></span></div>
        <div>
          <div class="puesto-nombre">${esc(p.nombre)} ${p.ia ? '<span class="chip-ia">IA</span>' : ''}</div>
          <div class="puesto-cargo">${esc(p.cargo)}</div>
        </div>
        <div class="puesto-estado">${ESTADO_PUESTO[p.estado] || ''}</div>
      </div>
      <div class="puesto-act">${esc(p.actividad)}</div>
      <div class="puesto-kpis">${p.kpis.map(([k, v]) => `<div><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('')}</div>
      <div class="escritorio"></div>
    </article>`).join('');
  const pend = o.tareas.filter((t) => !t.hecha).length;
  $('#badge-oficina').textContent = pend || '';
  $('#of-avance').textContent = `${o.tareas.length - pend} de ${o.tareas.length} hechas`;
  $('#of-tareas').innerHTML = o.tareas.map((t) => `
    <li class="${t.hecha ? 'hecha' : ''}">
      <label><input type="checkbox" data-tarea="${esc(t.id)}" ${t.hecha ? 'checked' : ''}>
        <span><b>${esc(t.texto)}</b><small>${esc(t.detalle)}</small></span>
        <em class="tag-${esc(t.puesto)}">${esc(t.puesto)}</em>
      </label>
    </li>`).join('') || '<li class="vacio">Sin tareas por ahora.</li>';
}
$('#of-tareas')?.addEventListener('change', async (e) => {
  const id = e.target.dataset.tarea;
  if (!id) return;
  await api('oficina/tarea', 'POST', { id, hecho: e.target.checked });
  toast(e.target.checked ? 'Tarea hecha ✓' : 'Tarea pendiente');
  cargarOficina();
});

async function refrescar() {
  try {
    await cargarEstado();
    if (vista === 'resumen') await cargarResumen();
    if (vista === 'oficina') await cargarOficina();
    if (vista === 'chats') await cargarChats();
    if (vista === 'pedidos') await cargarPedidos();
    if (vista === 'catalogo' && !$('#catalogo').children.length) await cargarCatalogo();
    if (vista === 'ajustes' && !refrescar.ajustes) { refrescar.ajustes = true; await cargarAjustes(); }
    if (vista !== 'ajustes') refrescar.ajustes = false;
  } catch {
    const p = $('#pastilla');
    p.className = 'pastilla mal';
    p.querySelector('span').textContent = 'El agente no está corriendo';
  }
}
saludo();
refrescar();
setInterval(refrescar, 3000);
