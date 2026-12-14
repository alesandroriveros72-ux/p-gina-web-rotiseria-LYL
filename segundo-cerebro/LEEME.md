# Nexo · HUD holográfico

Holograma de partículas + escritorio con paneles que se controlan con las manos + asistente de voz (Claude) que maneja todo el HUD.

## Qué tiene

- **Holograma**: red de nodos, cerebro, galaxias, cuadrado editable y planeta Tierra. Se mueve con el dedo, el mouse o la mano.
- **Paneles**: reloj (temporizador, alarma, cronómetro), sistema, clima, noticias, notas, música, visión (memoria de la cámara), conversación, avisos, ajustes y holograma.
- **Manos (botón de la cámara)**:
  - pellizcar = tocar, arrastrar paneles o girar el holograma;
  - puño sobre un panel = cerrarlo;
  - mano abierta quieta = menú radial;
  - dos manos = zoom;
  - ✌️ = cambiar de forma.
- **Escritorio holográfico**: la cámara de fondo, con un visor que sigue tu cara.
- **Asistente**: hablale o escribile. Los comandos simples ("abrí el clima", "temporizador de 5 minutos", "llevame a Tokio") son instantáneos. Lo demás lo responde Claude en streaming y en voz, frase por frase. Claude puede abrir y cerrar paneles, poner temporizadores y recordatorios, mostrar lugares y distancias, mirar por la cámara, buscar objetos en la memoria visual, diseñar en 3D y mandarte notificaciones.
- **Avisos**: notificaciones dentro del HUD y del sistema. Cubren temporizadores, alarmas, recordatorios, lluvia próxima, batería baja y pérdida de conexión.
- **Tierra**: hora local, clima, viento y humedad de cualquier lugar, y distancia con tiempo de vuelo.
- **Taller 3D**: piezas básicas en milímetros que se exportan a STL, OBJ o GLB para descargar. No se manda nada a ninguna impresora.

## Subirlo a Netlify (recomendado: desde GitHub)

1. En Netlify: **Add new site → Import from Git**, elegí este repositorio.
2. **Base directory**: `segundo-cerebro`. Dejá vacío el comando de build. El directorio de publicación es `.`.
3. En **Site configuration → Environment variables** agregá:
   - `ANTHROPIC_API_KEY`: tu clave de la consola de Anthropic.
   - `PROXY_TOKEN`: una contraseña larga que inventes, por ejemplo de 30 caracteres.
4. Deploy. Abrí el sitio, entrá en **Ajustes → Token del HUD** y pegá el mismo `PROXY_TOKEN`.

La clave queda en el servidor de Netlify, nunca en la página. Sin el token nadie puede usar tu asistente.

### Alternativa rápida: Netlify Drop

Arrastrá la carpeta `segundo-cerebro` a app.netlify.com/drop. Así no se instalan las funciones del servidor. Para usar el asistente, entrá en **Ajustes → Conexión: Mi clave en este dispositivo** y pegá tu clave. Queda guardada solo en ese navegador. Las noticias usan Hacker News como respaldo.

## Límites a tener en cuenta

- Cámara, micrófono y notificaciones necesitan **https**. Netlify ya lo da.
- Las notificaciones llegan mientras la página o la app instalada esté abierta, aunque sea en segundo plano. Con todo cerrado no llegan, porque no hay servidor de push. Los temporizadores que vencieron con la página cerrada avisan al volver a abrirla.
- El navegador no deja ver el uso de CPU. El panel Sistema muestra batería, FPS, memoria, red y almacenamiento.
- El reconocimiento de voz funciona mejor en Chrome (Android o computadora). En iPhone conviene Safari actualizado.
- La memoria visual guarda fotos solo en tu dispositivo (IndexedDB). Las que el asistente necesita para responder se le envían a Claude en ese momento.
