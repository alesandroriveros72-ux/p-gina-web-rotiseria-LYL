# Segundo Cerebro

Partículas 3D (red, cerebro, galaxias, cuadrado y planeta Tierra) con el cuadrado editable en el medio, gestos con la cámara y, ahora, un asistente de voz (Claude) con apartados flotantes.

## Qué tiene

- **Arriba**, como siempre:
  - 📷 activa la cámara;
  - **Editar / Fijo / Oculto** cambia el cuadrado;
  - ↺ reinicia el cuadrado;
  - **?** abre la ayuda.
- **Abajo**: Red · Cerebro · Galaxias · Cuadrado · Tierra.
- **Botones de la derecha**:
  - ✨ **Asistente**: hablale o escribile.
    - Los pedidos simples se hacen al instante, sin esperar a la IA: "abrí el clima", "temporizador de 5 minutos", "llevame a Tokio", "poné el cerebro".
    - Lo demás lo responde Claude, en voz y frase por frase.
    - Claude puede abrir y cerrar apartados, cambiar la forma, poner temporizadores y recordatorios, mostrar lugares y distancias, mirar por la cámara, buscar cosas en la memoria visual, diseñar en 3D y mandarte avisos.
  - ▦ **Apartados**: Asistente, Reloj y alarmas, Avisos, Clima, Noticias, Notas, Música, Memoria visual, Sistema, Holograma, Planeta Tierra, Taller 3D, Escritorio con cámara, Dormir, Ajustes y Cerrar todo.
    - Los paneles se mueven desde su barra.
    - Se cierran con la ✕, tirándolos fuera de la pantalla o con el puño.
  - 🔔 **Avisos**: temporizadores, alarmas, recordatorios, lluvia cercana, batería baja y pérdida de conexión. Llegan dentro de la app y como notificación del sistema.
- **Gestos con la cámara**:
  - pellizcar sirve para girar, tocar botones o mover paneles;
  - el puño atrae las partículas, y sobre un panel lo cierra;
  - la mano abierta empuja, y quieta un segundo abre el menú;
  - ✌️ cambia de forma;
  - con dos manos hacés zoom.
- **Tierra**: hora, clima, viento y humedad de cualquier lugar, y la distancia entre dos ciudades con el tiempo de vuelo.
- **Taller 3D**: piezas en milímetros que se descargan como STL, OBJ o GLB. No manda nada a ninguna impresora.
- **Clic derecho** sobre las partículas: menú rápido. **Tecla /**: escribir al asistente.

## Subirlo a Netlify (recomendado: desde GitHub)

1. En Netlify: **Add new site → Import from Git**, elegí este repositorio.
2. **Base directory**: `segundo-cerebro`. Dejá vacío el comando de build. El directorio de publicación es `.`.
3. En **Site configuration → Environment variables** agregá:
   - `ANTHROPIC_API_KEY`: tu clave de la consola de Anthropic.
   - `PROXY_TOKEN`: una contraseña larga que inventes, por ejemplo de 30 caracteres.
4. Deploy. Abrí el sitio, entrá en **▦ → Ajustes → Token del sitio** y pegá el mismo `PROXY_TOKEN`.

La clave queda en el servidor de Netlify, nunca en la página. Sin el token nadie puede usar tu asistente.

### Alternativa rápida: Netlify Drop

Arrastrá la carpeta `segundo-cerebro` a app.netlify.com/drop. Así no se instalan las funciones del servidor. Para usar el asistente, entrá en **Ajustes → Conexión: Mi clave en este dispositivo** y pegá tu clave. Queda guardada solo en ese navegador. Las noticias usan Hacker News como respaldo.

## Límites a tener en cuenta

- Cámara, micrófono y notificaciones necesitan **https**. Netlify ya lo da.
- Las notificaciones llegan mientras la página o la app instalada esté abierta, aunque sea en segundo plano. Con todo cerrado no llegan, porque no hay servidor de push. Los temporizadores que vencieron con la página cerrada avisan al volver a abrirla.
- El navegador no deja ver el uso de CPU. El panel Sistema muestra batería, FPS, memoria, red y almacenamiento.
- El reconocimiento de voz funciona mejor en Chrome (Android o computadora). En iPhone conviene Safari actualizado.
- La memoria visual guarda fotos solo en tu dispositivo. Las que el asistente necesita para responder se le envían a Claude en ese momento.
