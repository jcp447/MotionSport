# Informe de validación

## Tenis por movimiento · diciembre de 2026

Las pruebas de esta versión usan sensores sintéticos con gravedad y rotación coherentes, dos navegadores enlazados por WebRTC y la autoridad de partido de la tablet. Las siguientes comprobaciones se pueden reproducir con `npm test` y `npm run test:e2e` después de compilar la PWA.

| Comprobación | Resultado observado |
| --- | --- |
| Agarre y mano dominante | Un giro longitudinal sintético de 60° giró las cuerdas 60° y conservó la posición de la muñeca para ambas manos. |
| Móvil y tablet por WebRTC | Un giro lento de 42° movió la raqueta en reposo sin producir un golpe. Tras recalibrar se recuperó la orientación neutra. Cambiar a táctil permitió sacar con el botón. |
| Saque y devolución | Un lanzamiento sin mover la raqueta volvió al primer servicio. En pruebas independientes, un arco medido tocó la pelota lanzada al aire, y dos jugadores devolvieron un saque válido tanto con liftado como con cortado. |
| Frecuencia de muestreo | Se compararon el saque y la devolución con distintas cadencias del teléfono y la pantalla entre 30 y 120 Hz. El cálculo de velocidad usa el tiempo de captura del mando. |
| Contacto y vuelo | Se verificó el cruce entre muestras, el contacto al girar las cuerdas y el fallo por fuera del marco. Las pruebas comprobaron el sentido de la fuerza Magnus, la pérdida de velocidad por arrastre, la fricción en el bote y el giro de la pelota. |
| Cuatro mandos | La consola recibió las poses de cuatro participantes. Se probaron pausa, reconexión, expulsión y vuelta al control táctil. WebRTC usó candidatos locales en la misma máquina cloud. |

Las pruebas del renderizador comprueban que la cara visible de la raqueta coincida con los datos del brazo en WebGL y en Canvas 2D. La prueba de extremo a extremo del saque utiliza Canvas 2D para evitar que la GPU por software del entorno cloud interfiera en el instante del golpe. El panel y el informe de Playwright registran RTT. La demora del sensor físico, la Wi-Fi, la pantalla y la sensación de control de un jugador aún requieren medición con dispositivos reales. La [guía del tenis](docs/tenis-por-movimiento.md) indica qué comprobar en la tablet y en el teléfono.

## Referencia anterior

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
