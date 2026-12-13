# Informe de validación

## Voleibol de playa 2 contra 2

Las secuencias de sensores sostienen el mismo gesto ascendente a tres alturas de recepción y comprueban un único toque con los pies en el suelo. El mismo gesto activa el salto en un bloqueo y prepara un remate aéreo de tercer toque. La prueba de trayectoria compara el vuelo y el rebote a 1,0× y 0,8×. El paso más lento conserva la posición y rotación en puntos equivalentes de la trayectoria y tarda un 25 % más en alcanzar el suelo.

Las pruebas de control directo usan orientaciones y pulsos simulados para reproducir los dos saques por movimiento, un salto sin golpe, pases hacia delante, hacia atrás y hacia los lados y cruces en el primer o segundo toque. Verifican un remate desde el suelo, contactos barridos sin atravesar el balón, la reacción de malla y cinta y el cruce al lado de las antenas. El marcador se mide en dos anchuras de ventana. El agarre, los umbrales de gesto y el rendimiento en dispositivos físicos necesitan una prueba en pista.

Los ensayos del motor cubren los cuatro objetivos de puntuación, la ventaja de dos puntos, la secuencia de tres toques, el cuarto toque, el doble contacto y la exclusión del bloqueo en la variante arcade. Se completan saques de abajo, por arriba, en salto y flotantes mediante contactos reales del motor. También se comprueban un saque ancho, un saque directo, la continuación tras OUT, el barrido de cápsulas de contacto, la cinta, la malla y la antena. Una partida sembrada con cuatro personajes de IA encadena recepción, colocación y remate, registra bloqueos y termina con un ganador. El seguimiento se comprueba con cuaterniones y lecturas de un mando zurdo simulados.

Playwright prueba la interfaz del saque, el marcador y el aviso OUT. El emparejamiento de navegadores independientes comprueba las configuraciones de equipos, cuatro conexiones WebRTC, el saque desde un mando y las dos vistas del mismo partido. El ensayo del transporte comprueba cuatro poses simultáneas después de pasar de tenis a voleibol. Se conserva la suite de regresión de tenis.

La validación de sensores usa datos sintéticos. Queda por medir en móviles reales la facilidad de cada gesto, el timing de saltos y bloqueos, el retardo de extremo a extremo y los FPS en una tablet. La revisión de imagen 3D se realizó con renderizado por software.

## Vinculación local y recuperación de WebRTC

Se observó en navegadores Linux que una consola Chromium podía informar de un estado agregado fallido al recibir una respuesta de Firefox, incluso cuando ICE terminaba seleccionando una ruta milisegundos después. El cierre inmediato de `Wire` destruía esa misma conexión. El momento de las comprobaciones cambia al invertir quién crea la oferta y quién prepara la respuesta. Esta reproducción identifica un fallo concreto del código, mientras que los equipos Windows y Android del usuario y su cortafuegos quedan por verificar.

La consola instala las credenciales antes de entregar los candidatos a WebRTC y conserva el intento hasta la confirmación del canal fiable o su plazo real de negociación. Se prueban invitaciones duplicadas, una respuesta de una invitación cancelada, un nuevo intento tras el rechazo, cuatro mandos simultáneos y el regreso al mismo puesto. Los ensayos con navegador inyectan estados transitorios de ICE sobre conexiones WebRTC reales y verifican que el canal vuelva a transportar acciones. Las poses siguen usando el canal no fiable de baja latencia.

El diagnóstico distingue QR inválido, incompatibilidad, negociación rechazada, tiempo de espera, ausencia de ruta y cierre de canales. Los registros conservan solo fases, tiempos, estados y recuentos. La prueba de interfaz recupera el código correcto tras pegar uno inválido y comprueba la decodificación de los QR publicados en ambos sentidos.

En un ensayo adicional en Linux se completaron 44 de 45 intentos repartidos entre las nueve combinaciones de roles de Chromium, Firefox y WebKit. En el intento restante, Firefox como consola y Chromium como mando no establecieron una ruta ICE. En otros ensayos con respuestas demoradas, Chromium como consola recuperó una transición fallida al aplicar la respuesta tras 30 segundos. Dos intentos con esperas de 35 y 45 segundos se quedaron sin pares ICE. Volver a entregar los mismos candidatos al navegador no recuperó esos intentos.

Con Chromium como consola y mandos Firefox y WebKit simultáneos se transmitieron poses durante dos minutos sin desconexiones. La consola recibió 6225 de 6226 poses de Firefox y 6200 de 6201 de WebKit. Todas estas mediciones son de navegadores en una sola máquina Linux.

## Locutor en inglés y apoyos del tenis

Las pruebas completan un partido ganado y otro perdido y verifican que el punto final emita una sola frase de resultado. Playwright carga la pista inglesa con la interfaz en español, intercepta la programación de los efectos de ambos botes y comprueba que «2nd Bounce» siga en pantalla mientras el locutor anuncia solo la puntuación.

Las pruebas de locomoción recorren la marcha, el esprint, la inversión de sentido, la preparación del golpe y la parada a 30, 60 y 120 FPS simulados. Comprueban el orden talón, planta, punta y despegue, la posición fija en pista de los pivotes de apoyo, la altura de los vértices del pie sobre el suelo y la longitud constante del muslo y la pantorrilla. La percepción de las transiciones y la fluidez en dispositivos físicos quedan pendientes.

Se revisó la unión entre el pie y el tobillo en vistas 3D de navegador. La misma escena, con una cámara y dos tenistas, registra 28 llamadas de dibujo antes y después del cambio y pasa de 26 618 a 26 730 triángulos.

## Sonido, locutor, red y expresiones del tenis

Las pruebas comparan golpes preparados y mal ejecutados, y separan la malla de la cinta mediante un barrido de la pelota. Incluyen rebote hacia el sacador, pelota casi parada, roce que sigue y cinta que eleva la pelota. El primer bote del saque distingue entre let y falta según el cuadro. También se comprueba la deformación amortiguada de la red, anclada en ambos postes.

El motor publica el golpe, los botes y los contactos del estadio desde el paso de física que los detecta. La consola programa el audio antes de dibujar ese fotograma. Las pruebas comprueban dos botes con intensidades distintas y un balanceo de un mando simulado sin golpe de pelota. Playwright inspecciona el inicio del locutor, los efectos, la puntuación y los tres controles de volumen. En Firefox headless el ensayo usa el renderizador de audio sin salida física y comprueba también la señal resultante.

La pista inglesa se precalcula y forma parte de la caché PWA. La cara se pinta sobre una única superficie curva por avatar y se actualiza al cambiar la expresión. Se inspeccionaron los perfiles faciales en una captura de Chromium. Queda por comprobar con móviles físicos si la mezcla, la latencia percibida y la dificultad junto a la red resultan cómodas.

## Pantalla dividida y presentación del tenis

En un individual con dos mandos conectados, la consola crea dos cámaras sobre el mismo estado de juego. Playwright vincula dos contextos por WebRTC, comprueba los dos encuadres en horizontal y vertical, provoca un segundo bote compartido y comprueba la vuelta a una cámara al cerrar un mando. El ensayo activa también el respaldo Canvas tras perder WebGL. Las pruebas de cámara prueban ambos fondos, incluidas pelotas profundas detrás del jugador.

La animación de carrera gira el cuerpo hacia el desplazamiento y lo devuelve a la postura de golpeo. Se comprueba el apoyo de los pies, las longitudes de ambas piernas y la coincidencia del agarre y las cuerdas con la pose medida durante el giro, con ambas manos. La pelota conserva su radio y rotación. La costura curva usa una banda fina blanca entre el panel amarillo y el rojo.

En una escena 3D de referencia, el estadio lleno registra 26 llamadas de dibujo y 23 986 triángulos por cámara. Ambas vistas usan un solo lienzo y comparten la simulación, los modelos y las sombras de cada fotograma. Quedan por medir FPS y latencia de mano a pantalla en hardware físico.

## IA por poses, piernas articuladas, sets y vinculación compacta

La IA planifica una intercepción y envía poses por el mismo búfer temporal que un mando. Las pruebas verifican contacto de cuerdas para derecha, revés, liftado, cortado, globo, dejada, ambas voleas y remate. Un partido simulado comprueba también el saque por encima de la cabeza de la IA y el resultado final. Las longitudes de muslo y pantorrilla son constantes y las pruebas comprueban frenadas, cambios de sentido y apoyo sin estiramiento en ambos extremos de la pista.

La configuración permite un juego normal a cuatro puntos con ventaja. Los sets de dos a seis conservan la diferencia de dos juegos y el desempate de siete puntos con diferencia de dos al igualar el objetivo. Se comprueba cada opción, incluido el caso de ventaja en el desempate. Las poses de resultado son decorativas y las pruebas comprueban variantes de celebración y de derrota.

Antes de cambiar el QR revisamos que la invitación añade la URL a un bloque codificado en bytes y que el ancho de presentación podía bajar a 190 píxeles. La nueva codificación conserva los mismos datos comprimidos y la corrección M. Usa el modo alfanumérico para el bloque variable, negro sobre blanco, seis módulos de margen y escalado entero por módulo. Las pruebas comparan versiones del QR, reconstruyen fragmentos y decodifican imágenes de oferta y respuesta, incluido el QR dibujado por los tres navegadores. Las pruebas de red se ejecutan con navegadores de escritorio, no con cámaras, iOS o Android físicos.

Las gradas y el personal se dibujan en grupos. El público de las cinco filas superiores conserva la silueta y los colores con geometría simplificada. En la misma vista de dos jugadores, el estadio anterior registró 22 llamadas de dibujo y 23 690 triángulos. La ampliación sin este ajuste registró 27 llamadas y 32 800 triángulos. Con el ajuste registró 27 llamadas y 23 278 triángulos. La fluidez, la comodidad de la cámara de resultado y el alcance de lectura con teléfonos físicos requieren una prueba del equipo del usuario.

## Estadio cerrado, personajes y final de punto

Las pruebas de representación verifican que la costura siga una curva en ambos sentidos sobre la esfera y que cambie el color visible al girarla. Los perfiles de mando admiten ambos personajes y mantienen compatibilidad con mensajes anteriores. Las pruebas de extremo a extremo cambian el personaje en el mando conectado y comprueban que la consola recoja la elección antes de iniciar la partida.

Las pruebas de partido comprueban que la pelota avanza y rebota después de OUT y del segundo bote, que el marcador puntúa una sola vez, que el indicador conserva su coordenada original durante cerca de dos segundos y que la transición termina antes del nuevo saque. Se comprueba también el rebote amortiguado en la barrera y que dos partidos consecutivos elijan rivales sin repetir sus nombres.

La costura, el estadio escalonado, la cinta de la red, las líneas planas y las dos siluetas de personaje se revisaron en capturas de navegador. El coste gráfico y la percepción del giro a velocidad real requieren validación en los dispositivos que se van a usar.

## Marcador, avisos de bote e iluminación

El marcador toma la puntuación y los juegos de los dos lados directamente del estado del partido. Prepara la transición al primer saque, permanece oculto durante el vuelo del punto y vuelve a aparecer al terminar. Las pruebas comprueban cuatro puntos consecutivos, el paso a un juego ganado y el reinicio de la puntuación de puntos. Las pruebas de navegador cubren la desaparición al sacar, el aviso OUT en un servicio fuera y el aviso 2nd Bounce al dejar pasar un saque válido.

Los avisos se anclan en la posición física del bote y duran aproximadamente un segundo. Las pruebas comparan sus coordenadas con las del contacto y verifican la limpieza al preparar el saque siguiente. La flecha queda en el borde visible si el contacto cae fuera de la cámara.

Se probaron partidas consecutivas para comprobar que la dirección de luz cambia dentro de un rango acotado y que se aplica a la sombra de la red y a los objetos móviles. En la escena 3D de dos jugadores, la nueva presentación conserva 22 llamadas de dibujo. Las gradas adicionales y los detalles de modelos elevan la escena de unos 19 200 a 28 000 triángulos. Los materiales de tenis comparten una textura procedural de 128 × 128 con filtrado por niveles de detalle. Se revisó el aspecto en capturas de navegador. El coste real en dispositivos móviles queda por medir.

## Presentación de la pista de tenis

Las pruebas proyectan la cabeza y los pies del jugador, la pelota y la línea de fondo rival en ambos sentidos de la pista y con proporciones de pantalla de 0,80, 1,33 y 1,90. Incluyen una pelota profunda detrás de un jugador que ha subido a la red. La prueba de animación verifica que un pie permanezca apoyado en la misma coordenada de pista durante pasos laterales, cambios de sentido y una frenada. También se comprueba que la mano y las cuerdas dibujadas coincidan con el gesto medido para ambas manos dominantes y que el color visible de la pelota cambie al girar.

La pista proyecta las sombras hacia el suelo con la dirección de la luz principal. La malla de sombra de la red es estática y las sombras suaves de los objetos se dibujan en una sola llamada agrupada. El modo Canvas usa el mismo encuadre y aplica la proyección a la pelota, jugadores, raquetas y red. Queda por comprobar en los dispositivos físicos la lectura de los golpes con mucho efecto, la comodidad de la cámara, la naturalidad de los apoyos y el rendimiento y la latencia de mano a pantalla.

## Preparación, calibración horizontal y saque alto

El ensayo de colocación incluye tres líneas de saque desde ambos extremos de pista, con receptores zurdos y diestros. Cada receptor juega derechas y cambia la preparación a revés después de la salida de la pelota. Con la misma reacción al aviso y cinco variaciones temporales entre −40 y +40 ms, entraron 60/60 derechas y 60/60 reveses sintéticos. El motor mueve los pies con velocidad y aceleración limitadas. La regresión incluye cambios de preparación demasiado tardíos, temblores y movimientos después del paso de la pelota.

Las pruebas de calibración parten de dos rumbos diferentes, rechazan una postura vertical y verifican los ejes de la cara y el mango con siete orientaciones de golpe o espera. El saque usa un lanzamiento vertical y contacto alto tras una preparación hacia atrás. La prueba de saque compara cadencias de captura y pantalla entre 30 y 120 Hz, y comprueba el rechazo del antiguo movimiento lateral bajo. Se conservan las pruebas de remate, efectos, rebotes y dirección. El funcionamiento físico se debe contrastar con teléfono y consola reales.

## Devoluciones de tenis

Se repitieron 132 jugadas en la tablet simulada con la versión publicada anterior (`954955c`) y el motor de esta entrega. Cada jugada usa la API normal de la partida. El sacador usa el control táctil para repetir exactamente el mismo envío y el receptor envía poses con su reloj de captura. Se cuentan devoluciones después de un bote legal cuyo vector de salida apunta hacia el campo contrario.

| Ensayo | Versión anterior | Esta entrega |
| --- | ---: | ---: |
| Golpes intencionados que devolvieron la pelota | 26/60 | 60/60 |
| Golpes intencionados que entraron con llegada irregular de los paquetes | 4/12 | 12/12 |
| Contactos indebidos al dejarla pasar, temblar, sacudir, golpear tarde o por el lado contrario | 26/60 | 0/60 |

El gesto intencionado es un arco de 54° en 260 ms, con tres direcciones de saque, ambas manos y ambos extremos de pista. Se desplaza el inicio del arco en −100, −50, 0, +50 y +100 ms respecto a una referencia de la trayectoria entrante. Son cinco instantes de inicio de ese gesto completo. En el ensayo de red, algunos paquetes llegan un fotograma más tarde a 60 Hz. Entre los controles negativos están una sacudida de ±5° a 12 Hz y un movimiento iniciado 650 ms tarde. Para reproducir las jugadas, ejecuta `npx vitest run tests/tennis-contact-scenarios.test.ts`.

Las pruebas de golpes calculan el contacto y siguen la pelota hasta el suelo con la física del partido. Comprueban dirección al botar, altura sobre la red, potencia, tiempo de vuelo, efecto y rebote. Incluyen derechas y reveses paralelos, centrales y cruzados, voleas, globos ofensivos y defensivos, liftados, cortados, dejadas, remates y saques en ambos cuadros. Se repiten con ambas manos y desde ambos extremos. Para el remate, la dejada y el revés también se alimenta el modelo del brazo con giros de teléfono a 60 Hz. [Pruebas de golpes](tests/tennis-shots.test.ts)

Dos mandos simulados consiguieron un saque y trece devoluciones consecutivas en cada una de las cuatro combinaciones de mano dominante. En individual, un mando con agarre neutro devolvió tres bolas consecutivas a la IA del partido y perdió el punto al dejar pasar la cuarta. El ensayo de navegador usa WebRTC entre dos contextos, una pelota de servicio legal y un solo gesto sintético del receptor. Comprueba el fallo con la raqueta quieta, el impacto al moverla y la inversión de la velocidad después del impacto. [Peloteos con dos mandos](tests/tennis-rallies.test.ts) · [Individual contra la IA](tests/tennis-solo-rally.test.ts) · [Mando conectado por WebRTC](tests/e2e/tennis-tracking.spec.ts)

Pasaron 187 pruebas de Vitest y la comprobación de TypeScript en Linux cloud. En una medición local de 23 040 fotogramas simulados por versión, el percentil 95 del tiempo de CPU para recibir dos poses, avanzar la física y producir el estado de pantalla fue 0,009 ms en la versión anterior y 0,012 ms en esta. Se descartaron 30 partidas de calentamiento. Esta medición se reproduce con `npm exec vite-node -- scripts/bench-tennis.ts`. El dibujo, la captura del sensor y WebRTC quedan fuera de ese cronómetro.

Para comprobar la experiencia física, actualiza ambos dispositivos y entra en **Tenis → Entrenamiento**. Intenta primero un intercambio de derechas. Repite con reveses, alterna un paralelo y un cruzado, y deja pasar una pelota con el móvil quieto. Si falla un movimiento que parecía alcanzable, **Diagnóstico → Contacto** muestra la separación registrada y los vectores del último impacto. Los ensayos cloud usan sensores sintéticos; la tasa de aciertos con jugadores, la comodidad y la latencia de mano a pantalla requieren el teléfono, la red y la tablet físicos.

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

## Béisbol por movimiento

Las pruebas nuevas pasan secuencias sintéticas por el mismo procesamiento de poses, geometría barrida y cálculo de contacto del jugador. Hubo 100/100 contactos en swings sincronizados y alcanzables y 114/120 en 120 ensayos imperfectos con ambas manos, cuatro lanzamientos, inclinaciones, variación de agarre, cadencias de 30–120 Hz, latencia y pérdida de muestras. Los fallos tardíos y la ausencia de movimiento siguen siendo posibles; no es una tasa de éxito de jugadores. También se comprueba que los controles táctiles no produzcan impactos, se ejercita el swing de IA por el mismo barrido, se comparan trayectorias físicas y se verifica el giro de la pelota. El ensayo de partido recorre las tres eliminaciones de la primera mitad, el cambio de roles y una victoria por carrera forzada en la mitad final. Las pruebas del motor recorren persecución, recogida y tiro animado; tag-up y doble eliminación se resuelven con ventanas temporales simplificadas.

La suite Vitest y la compilación validan la aplicación local. Se añadió una prueba WebRTC de dos navegadores para roles simultáneos, intercambio de mitad, filtrado de acciones en el cliente y el host, y cierre del seguimiento durante una jugada, pero no pudo completarse en esta sesión: el Chromium local finalizó ICE sin producir candidatos host utilizables (la interfaz disponible solo tenía una dirección link-local). Por tanto, el intercambio real de roles entre dos móviles sigue pendiente de verificación. Ninguna de estas pruebas valida teléfonos físicos. Siguen pendientes la facilidad real del bateo, agarre, latencia, háptica, rendimiento Android/iOS y la comparación visual fotograma a fotograma con Wii Sports. La defensa no modela todos los relevos ni las reglas profesionales completas. Las locuciones son síntesis del navegador/sistema, no grabaciones; no se incorporan activos de Nintendo.
