// Cliente para IA gratuita (Groq y, opcional, Gemini) con API compatible con OpenAI.
// Si un modelo se queda sin cupo del día, pasa al siguiente.
import { config } from './config.js';

export function proveedores() {
  const lista = [];
  if (config.groqKey)
    for (const modelo of config.groqModelos)
      lista.push({ nombre: `groq:${modelo}`, url: 'https://api.groq.com/openai/v1/chat/completions', key: config.groqKey, modelo });
  if (config.geminiKey)
    lista.push({ nombre: `gemini:${config.geminiModelo}`, url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', key: config.geminiKey, modelo: config.geminiModelo });
  return lista;
}

const agotados = new Map(); // nombre -> hasta cuándo no usarlo

export async function chat(mensajes, herramientas, { fetchFn = fetch, lista = proveedores() } = {}) {
  if (!lista.length) throw new Error('No hay clave de IA. Pon GROQ_API_KEY en config.env.');
  let ultimoError;
  for (const p of lista) {
    if ((agotados.get(p.nombre) || 0) > Date.now()) continue;
    const cuerpo = { model: p.modelo, messages: mensajes, temperature: 0.4, max_tokens: 700 };
    if (herramientas?.length) { cuerpo.tools = herramientas; cuerpo.tool_choice = 'auto'; }
    if (p.modelo.includes('gpt-oss')) cuerpo.reasoning_effort = 'low';
    if (p.nombre.startsWith('groq:') && p.modelo.includes('qwen')) cuerpo.reasoning_format = 'hidden';
    try {
      const r = await fetchFn(p.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.key}` },
        body: JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(45_000),
      });
      if (r.status === 429 || r.status >= 500) {
        const espera = Number(r.headers?.get?.('retry-after')) || 60;
        agotados.set(p.nombre, Date.now() + Math.max(espera, 30) * 1000);
        ultimoError = new Error(`${p.nombre} respondió ${r.status}`);
        continue;
      }
      const data = await r.json();
      if (!r.ok) { ultimoError = new Error(`${p.nombre}: ${JSON.stringify(data).slice(0, 300)}`); continue; }
      const msg = data.choices?.[0]?.message || {};
      msg.content = limpiar(msg.content);
      return { mensaje: msg, proveedor: p.nombre };
    } catch (e) {
      ultimoError = e;
    }
  }
  throw ultimoError || new Error('Todos los modelos están sin cupo por ahora.');
}

export const limpiar = (t) => (t || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();

// Transcribe notas de voz con Whisper de Groq (gratis).
export async function transcribir(buffer, { fetchFn = fetch } = {}) {
  if (!config.groqKey) return '';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'audio/ogg' }), 'nota.ogg');
  form.append('model', config.groqModeloAudio);
  form.append('language', 'es');
  const r = await fetchFn('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.groqKey}` },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!r.ok) return '';
  const d = await r.json();
  return (d.text || '').trim();
}
