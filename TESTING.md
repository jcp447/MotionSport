# Informe de validación

Validación del 4 de diciembre de 2026 en Linux cloud. Los navegadores de escritorio fueron Chromium 141, Firefox 142 y WebKit 26 de Playwright. No se usaron dispositivos físicos.

## Análisis estático y pruebas de software

- TypeScript y compilación de producción ejecutados con Node 24.
- 35 pruebas Vitest. Cubren puntuación de tenis y bolos, colisiones Rapier y canal, detección con muestras de sensores simuladas, turnos y reglas de los seis deportes adicionales, fragmentación de QR y rechazo de mensajes inválidos. Rapier emite un aviso de inicialización de su propia capa WebAssembly, con simulación operativa.
- La auditoría npm de dependencias de ejecución reportó cero vulnerabilidades conocidas.
- La PWA se empaqueta con sus fuentes, iconos, escenarios, código diferido, licencias y Service Worker. El script comprueba cada entrada del ZIP contra su original.

## Navegadores

Las pruebas de Playwright abren la compilación real. Comprueban catálogo a 390 px, entrenamiento de bolos con tirada que cambia el marcador, pausa, interfaz en inglés, arranque y tenis con el servidor inaccesible, caché completa, y vinculación por texto desde la consola. La prueba WebRTC independiente abre cuatro contextos de control por navegador, mide RTT, rechaza un quinto mando, entrega una acción de cada mando, conserva el puesto al reconectar y comprueba la expulsión.

La prueba offline corta las conexiones al servidor de prueba y verifica que una solicitud sin Service Worker falla. Todos los recursos de la compilación siguen disponibles desde el navegador y la prueba comprueba que no se solicitan recursos a otros orígenes. Para reproducir las pruebas usa los comandos del [README](README.md). El historial y los reportes descargables se encuentran en [GitHub Actions](https://github.com/jcp447/MotionSport/actions).

### Medición de red local en cloud

| Navegador | RTT observado en cuatro mandos |
|---|---:|
| Chromium | 2–4 ms |
| Firefox | 1–5 ms |
| WebKit | 7–18 ms |

Se observaron 0 % de sondeos perdidos al capturar la muestra. Son conexiones WebRTC reales entre contextos del mismo equipo, con un canal de datos y candidatos ICE locales. El RTT de sondeo no incluye el gesto físico, la cámara, la red Wi-Fi doméstica, el renderizado ni el retardo de pantalla. El rendimiento gráfico se registra como dato en los informes E2E y depende del controlador y de la aceleración disponible.

## Pendiente en dispositivos físicos

- iPhone, iPad, Android y tablet Android, cruzando consola y mando en ambos sentidos.
- Cámara real, QR completos y fragmentados, permisos de movimiento, suspensión y recuperación en Safari/Chrome y PWA instalada.
- Wi-Fi con cuatro dispositivos, redes de invitados, pérdida controlada, RTT y latencia completa de gesto a pantalla. El objetivo de 50 ms de latencia física está pendiente de verificación.
- FPS sostenidos, batería y temperatura en hardware móvil de gama media.
