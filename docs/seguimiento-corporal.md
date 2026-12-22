# Seguimiento corporal de MotionSport

## Uso

1. Empareja y calibra los teléfonos como de costumbre. En la consola, comprueba **Cámara ON** en la barra superior o **Seguimiento corporal con cámara** en la pausa. Acepta el permiso de vídeo. El audio de la cámara no se solicita.
2. Encuadra a todos de frente, sin solapar los torsos, con las manos, las caderas y las rodillas visibles. Los pies pueden quedar fuera del encuadre. Cuando aparezca tu nombre, levanta únicamente la mano del mando por encima del hombro durante medio segundo. Espera al siguiente nombre. Si aún no llega la señal del móvil, la mano levantada sirve como referencia inicial.
3. Mantén la postura hasta que termine la cuenta atrás de dos segundos. La partida se reanuda automáticamente. En la pausa puedes ocultar la imagen, moverla entre las esquinas inferiores, cambiar su tamaño, recalibrar o apagar la cámara. El indicador permanece visible al ocultar el vídeo. Los puntos rojos y las líneas a trazos indican incertidumbre. Los jugadores asignados tienen nombre y color. Las poses grises no controlan personajes.
4. Si aparece una petición tras un cruce, separaos, bajad las manos y repetid la señal por turnos. El teléfono sigue funcionando durante este proceso. Si la persona vinculada es incorrecta, pulsa **Recalibrar**. Evita que otras personas hagan la señal durante la asociación.

## Elección y límites

| Modelo | Datos y jugadores | Coste y compatibilidad |
| --- | --- | --- |
| [MoveNet](https://www.tensorflow.org/hub/tutorials/movenet) | 17 puntos 2D. Lightning y Thunder de una persona. [MultiPose Lightning](https://github.com/tensorflow/tfjs-models/tree/master/pose-detection/src/movenet) permite hasta seis. | TensorFlow.js en navegador. Lightning prioriza velocidad, Thunder precisión. Exige estimaciones adicionales para profundidad, manos y pies. |
| [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker/web_js) | 33 puntos por persona en imagen y espacio estimado relativo a la pelvis. Número de poses configurable. | WebAssembly y procesamiento local. Se eligió Lite por el coste de procesar varias poses. Las variantes Full y Heavy priorizan detalle a mayor coste. |

Esta comparación se basa en las interfaces y documentación. Falta medir precisión y rendimiento comparados en hardware real. El cuello se estima entre los hombros. La estatura se aproxima por segmentos y la distancia es relativa al tamaño aparente del torso durante la calibración. La profundidad de una mano escondida detrás de la espalda puede ser imprecisa. Una cámara monocular sin identidad biométrica no garantiza mantener la identidad en todos los cruces.

## Integración

El worker clásico en `downloads/body/` ejecuta la inferencia local. Usa vídeo frontal de 640 × 480 como objetivo inicial, una sola imagen en curso y cadencia adaptativa. La vista está reflejada, las medidas anatómicas se calculan antes de ese reflejo. Los datos no se envían a otros dispositivos. Las imágenes no entran en la repetición. Se libera el flujo al terminar, ocultar la página o abandonar la partida. La preferencia ON/OFF se guarda localmente. El navegador gestiona su propio permiso de cámara.

La consola necesita HTTPS o localhost, cámara accesible, WebAssembly, Worker, ImageBitmap y OffscreenCanvas con soporte gráfico. Los recursos opcionales se sirven desde el propio origen y se incluyen en el ZIP de distribución. No forman parte de la precarga mínima sin conexión. Si no están disponibles o falla la captura se puede jugar con el móvil.

Los deportes consultan `config.body?.get(indiceHumano)`. El índice corresponde a la posición del mando en la partida, nunca al orden del detector. `BodyFusion` combina marcas temporales locales de captura y recepción. Suaviza el movimiento por articulación y reduce la influencia de medidas antiguas y de la muñeca dominante cuando aumenta la rapidez del móvil. El cuaternión sigue la calibración del teléfono. Las coordenadas de alcance parten del hombro, con X hacia la izquierda anatómica, Y hacia arriba y Z hacia delante. `fuseArm` conserva la orientación y resuelve dos segmentos de longitudes fijas. Para futuros deportes, `tracks` ofrece los 33 puntos con confianza en imagen y espacio estimado. No se habilitan modos adicionales.

En tenis se mueve la misma superficie que se dibuja y la velocidad de impacto procede del móvil. En bolos la bola y la mano comparten la posición hasta soltar el botón. En voleibol se conservan la guía superior y el salto por botón. El bloqueo con manos separadas comprueba las dos palmas y elige un único impacto. En béisbol se ajusta el agarre común antes de resolver los dos brazos. La corrección del mango se retira al acercarse la pelota para proteger la precisión del swing.

## Validación física pendiente

En Diagnóstico, compara los alcances L/R con el alcance fusionado y su diferencia Δ en metros. Revisa la confianza por índice de MediaPipe, el cuaternión, la frecuencia, el tiempo de captura a respuesta y las pérdidas. Prueba diestros y zurdos, oclusiones, cruces, pantalla dividida y completa, cámaras de baja frecuencia y permisos denegados. Compara los mismos movimientos con y sin cámara en Android e iPhone. Comprueba especialmente los saques, la altura al soltar la bola, los bloqueos asimétricos, los remates y la sincronización del bate.

## Latencia y estabilidad

En Diagnóstico, compara las actualizaciones del juego, los fotogramas de vídeo observados por el navegador, los dibujos de la minicámara y las poses aceptadas por segundo. La inferencia mide solo el modelo. La latencia incluye la preparación y el regreso desde el worker. Si el navegador no ofrece la hora de captura, se estima desde la presentación del vídeo y puede faltar el retraso interno de la cámara. La edad de la última muestra sigue creciendo si no se reciben resultados válidos.

Se procesa una sola imagen a la vez. Los descartes incluyen imágenes omitidas por ritmo, trabajo en curso o antigüedad superior a 250 ms. Es normal que suban si la cámara es más rápida que el modelo. El ancho objetivo baja de 640 a 512, 384 y 320 píxeles bajo carga. El navegador puede elegir otra resolución de captura. Para comparar la CPU predeterminada con WebGL en un dispositivo compatible, abre la consola con `?bodyGPU=1`. Se vuelve a CPU si la GPU falla o supera 230 ms en dos inferencias consecutivas.
