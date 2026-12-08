# Agente de ventas de The Neas Business (WhatsApp)

Una vendedora virtual ("Nea") que contesta sola tu WhatsApp Business, día y noche:

- Resuelve dudas de los 9 productos con los precios exactos (nunca inventa precios).
- Entiende notas de voz, y manda fotos si las pones en la carpeta `fotos`.
- Toma los datos del pedido (nombre, celular, departamento, ciudad, dirección y barrio).
- Le manda al cliente el resumen y **solo registra el pedido cuando el cliente responde "SÍ"**. Así evitas devoluciones.
- Te avisa por WhatsApp con el pedido listo para crearlo en Dropi, y lo guarda en `datos/pedidos.csv` (se abre con Excel).
- Si un cliente reclama, pregunta por un pedido viejo o pide hablar con una persona, te avisa y se queda callado en ese chat.
- Si tú contestas a mano en un chat, el bot se hace a un lado 2 horas en ese chat.

Costo: $0. Usa la IA gratuita de Groq (unas 1.000 respuestas al día por modelo, y rota entre 3 modelos) y se conecta a WhatsApp como "dispositivo vinculado", igual que WhatsApp Web.

## Ponerlo a andar (una sola vez)

1. Crea tu clave gratis en https://console.groq.com/keys (entra con tu Google) y cópiala.
2. Abre `iniciar-agente.bat`. La primera vez instala lo necesario y abre `config.env`.
3. En `config.env` pega la clave en `GROQ_API_KEY=`, pon tu número personal en `DUENO_NUMERO=` (ej. `573001234567`) y en `NUMEROS_PRUEBA=` el número con el que vas a probar. Guarda.
4. Abre otra vez `iniciar-agente.bat`. Sale un código QR: en el celular abre **WhatsApp Business > ⋮ > Dispositivos vinculados > Vincular un dispositivo** y escanéalo.
5. Escríbele desde tu número de prueba a tu WhatsApp Business y mira cómo responde.
6. Cuando te guste, cambia en `config.env` `MODO=prueba` por `MODO=todos`, cierra la ventana negra y abre `activar-24-7.bat`.

Desde ahí el agente arranca solo cada vez que prendes el PC, sin ventana, y se reinicia solo si se cae. `activar-24-7.bat` también evita que el PC se duerma mientras está conectado a la corriente (y que se apague al cerrar la tapa).

**Importante:** funciona mientras el PC esté prendido y con internet. El celular puede estar apagado.

## Comandos (escríbelos en tu chat contigo mismo "Tú" de WhatsApp Business, o desde tu número personal)

| Comando | Qué hace |
|---|---|
| `#estado` | Cuántos chats atendió, quién falta por decir SÍ, chats en pausa |
| `#pedidos` | Últimos 5 pedidos confirmados |
| `#pausa 3001234567` | El bot no le contesta a ese cliente (24 h, o pon los minutos después) |
| `#activar 3001234567` | El bot vuelve a contestarle |
| `#apagar` / `#encender` | Apaga o prende el bot para todos |

## Otros archivos

- `probar-en-pantalla.bat`: chatea con Nea en la ventana, sin WhatsApp, para probar respuestas.
- `detener-agente.bat`: lo apaga ahora. `desactivar-24-7.bat`: quita el arranque automático.
- `src/catalogo.json`: productos y precios. Si cambias un precio o agregas un producto, edítalo ahí y reinicia.
- `fotos/<número de producto>/`: pon hasta 3 fotos (jpg/png) por producto, ej. `fotos/8/1.jpg` para el combo moto.
- `datos/registro.log`: lo que el bot ha hecho. `datos/pedidos.csv`: pedidos confirmados.

## Riesgos que debes conocer

- Esta conexión no es la API oficial de WhatsApp. Para cuidar tu número, el bot solo **responde** a quien te escribe (nunca manda mensajes masivos), escribe con pausas como una persona y no entra a grupos. Aun así, WhatsApp puede bloquear números que usan automatizaciones; no hagas difusiones masivas desde el mismo número.
- La IA puede equivocarse. Por eso el precio y el total los pone el sistema (no la IA) y tú revisas cada pedido antes de crearlo en Dropi.
- Si quieres que funcione aunque el PC esté apagado, se puede pasar a un celular Android viejo con Termux o a un servidor gratis (Oracle Cloud Always Free). Pídeselo a Claude.
