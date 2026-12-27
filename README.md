# MotionSport

MotionSport es un club deportivo 3D para jugar en casa. Usa una tablet como consola y hasta cuatro teléfonos Android o iOS como mandos por movimiento. También puedes jugar en la consola con controles táctiles. La aplicación está disponible en español e inglés.

[Abre MotionSport](https://jcp447.github.io/MotionSport/) · [Distribución PWA (.zip)](https://jcp447.github.io/MotionSport/downloads/MotionSport-PWA.zip) · [Pruebas y publicación](https://github.com/jcp447/MotionSport/actions)

## Instalar y empezar

1. **Android**. Abre MotionSport en Chrome. En el menú ⋮ toca «Instalar aplicación» o «Añadir a pantalla de inicio».
2. **iPhone o iPad**. Abre MotionSport en Safari. Usa «Compartir» → «Añadir a pantalla de inicio».
3. En cada dispositivo abre la aplicación con Internet una vez. En la pantalla principal, espera «Lista sin conexión» al pie. El Service Worker guarda los nueve deportes, las fuentes, los sonidos generados por código y los recursos de vinculación. Si los datos se eliminan por falta de espacio, vuelve a abrir la aplicación con Internet.
4. Si juegas en la tablet, elige un deporte, deja activo el control en pantalla y pulsa «Comenzar partida».
5. Para usar teléfonos, conéctalos a la misma Wi-Fi que la tablet. En la tablet pulsa «Vincular mando». Escanea el QR con el teléfono. Si hay varios fragmentos, usa la cámara dentro de «Usar como mando» y espera a que se lean todos.
6. La pantalla del teléfono muestra un QR de respuesta. En la tablet pulsa «Leer respuesta del móvil» y escanéalo. En ambas direcciones también puedes copiar el código completo y pegarlo en el campo del otro dispositivo. Repite por cada mando.
7. En el teléfono permite el acceso a sensores, mantén el dispositivo quieto en tu postura de juego y espera «Calibrado». También puedes elegir «Solo táctil». Ajusta la mano dominante, sensibilidad y acción del gesto desde «Diagnóstico y sensibilidad» y «Ajustes de golpe».
   En tenis, selecciona tu mano dominante y calibra con el móvil horizontal, pantalla hacia el techo y extremo superior hacia la consola. Pulsa «Lanzar la pelota» y golpea en alto con el brazo extendido. [Guía del tenis por movimiento y diagnóstico](docs/tenis-por-movimiento.md).

   En bolos con sensores, mantén pulsado «Mantén para sujetar la bola», balancea suavemente y suelta solo el botón. El movimiento determina potencia y efecto. Una suelta tardía pierde velocidad. «Lanzar» sigue disponible con los ajustes táctiles.
8. La tablet muestra el marcador y el turno. En tenis individual, dos móviles conectados activan automáticamente las dos cámaras. Cada vista lleva el nombre de su jugador y ambas muestran el mismo partido. Deja espacio libre, sujeta el teléfono con firmeza y realiza gestos cortos. Si el juego se pausa, puedes gestionar mandos y recuperar el mismo puesto.

Para actualizar una instalación, abre MotionSport con Internet en cada dispositivo y vuelve al menú principal. Si aparece **Actualizar MotionSport**, púlsalo y deja que se recargue. Si la actualización se ha descargado mientras tenías varias ventanas abiertas, cierra las ventanas de MotionSport y abre de nuevo el icono. En esta versión, **Tenis → Diagnóstico** muestra el apartado **Contacto** en la tablet.

Los volúmenes del **locutor**, los **efectos** y el **ambiente** de tenis y voleibol se ajustan por separado en **Ajustes** o en la pausa del partido. El locutor habla siempre en inglés y las pistas se guardan al instalar la PWA. En tenis, el segundo bote conserva su aviso en pantalla y el sonido de la pelota. El resultado solo se anuncia con «YOU WIN» o «YOU LOSE».

## Voleibol de playa

1. Elige **Voleibol**, la dificultad y un objetivo de 5, 10, 15 o 21 puntos. Con dos personas, elige entre compartir equipo o enfrentaros. Con cuatro mandos se forman dos equipos humanos. La IA completa los puestos libres. Cuando hay humanos en ambos lados se muestran dos vistas, una por equipo.
2. Vincula cada mando por QR. Calibra con el móvil horizontal, pantalla hacia arriba y extremo superior hacia la consola. En recepción, eleva el móvil sin saltar. Para colocar, empuja al llegar el balón. Inclina la pantalla para dirigirlo hacia delante, atrás o a los lados.
3. Balancea hacia delante para sacar de abajo. Pulsa **SALTAR** en el mando para atacar, bloquear o iniciar el saque en salto. En el saque, eleva y lleva el móvil hacia atrás durante el lanzamiento. Después acelera hacia delante con la pantalla orientada hacia la consola. La preparación mueve las manos en tiempo real. El impulso hacia delante habilita el contacto. Si rozas la parte superior del balón, el giro puede hacer que caiga antes. Con **Solo táctil**, pulsa **Rematar** después de **SALTAR** para completar un saque en salto.
4. Activa **Diagnóstico** en la consola para ver la fase de golpeo, la velocidad estimada del móvil, la velocidad antes y después del límite, los hombros y el alcance, el contacto, el giro, la trayectoria prevista y la fuerza Magnus. El ajuste de vuelo de **0,9×** es independiente de los límites de velocidad de cada golpeo.
5. La pista de arena mide 8,8 × 17,6 m y usa una red de 2,24 m. Cada intercambio vale un punto y se gana con dos de ventaja. Hay hasta tres toques por equipo y, en esta variante arcade, el bloqueo queda fuera de ese cómputo. Puedes jugar el balón desde fuera de las líneas y enviarlo al otro campo entre las antenas. Tras un balón fuera, el indicador señala el lugar y la pelota sigue moviéndose durante unos dos segundos.

Para un remate alto, pulsa **SALTAR**. El personaje prepara la mano dominante detrás y por encima de la cabeza y se coloca según el punto previsto de encuentro con la pelota. Orienta la pantalla hacia la consola y acelera hacia delante y abajo para iniciar tu golpe. Para hacer una finta, orienta el móvil con antelación y da un impulso suave. La palma permanece inactiva durante la preparación. El remate en salto puede ajustar la muñeca dentro del alcance del brazo y solo contacta en el 40 % superior de la pelota. La mano sigue hacia abajo hasta aproximadamente la rodilla antes de recuperar su postura. En **Diagnóstico**, el recorrido se dibuja en azul durante la preparación y en verde mientras la palma puede contactar. La franja del último impacto va de 1 en la parte superior a 5 en la inferior.

El atacante busca el balón por delante del torso antes y durante el salto. La distancia adicional preferida es de 30 cm y se ajusta al alcance que deja la altura prevista de contacto. Para afinarla, cambia `volleyballTuning.attackSetback` en `src/core/volleyball.ts`.

El saque en salto comparte la preparación, el recorrido de la mano y el contacto alto del remate. Pulsa **SALTAR**, prepara la mano y acelera hacia delante cuando el balón esté alto. Orienta la palma hacia el otro campo y ajusta la inclinación para superar la red desde el fondo.

Durante el remate o saque, puedes agarrar el móvil por los bordes largos y girarlo de lado. El juego interpreta la dirección del movimiento y la normal de la pantalla en coordenadas del jugador. Para el bloqueo, el extremo superior puede apuntar hacia la mano contraria mientras inclinas ambas palmas con la pantalla. La calibración común sigue usando la pantalla hacia arriba y el extremo superior hacia la consola.

En un golpe en salto, la asistencia comprueba el cruce de la red y ajusta el ángulo vertical cuando hay una salida viable. Mantiene la dirección horizontal y el giro. Desde el fondo, un saque bien ejecutado puede recibir un pequeño impulso adicional dentro del límite de potencia. El compañero de IA adapta su colocación al alcance y posición del atacante humano. En el [informe de remates y saques en salto](https://jcp447.github.io/MotionSport/downloads/volleyball-air-attack-acceptance.json) se puede comparar la salida física antes y después de la asistencia.

Al bloquear, inclina el móvil para orientar ambas palmas. Una inclinación descendente puede devolver el remate hacia la arena. Por defecto, quien sacó cubre el fondo y su compañero toma la red. Los dos pueden intercambiarse si el bloqueo requiere una respuesta más rápida.

Ante una pelota baja fuera del alcance normal, el personaje puede lanzarse en plancha automáticamente. En el mando, sigue usando el mismo gesto de recepción para orientar y levantar el balón.

La suite de aceptación simula la calibración, los sensores y los mensajes del mando. El [informe de remates de la compilación publicada](https://jcp447.github.io/MotionSport/downloads/volleyball-spike-acceptance.json) incluye el contacto, el recorrido, el impulso y la distancia del balón por delante del torso. También recoge pruebas en ambas mitades de la pista y con colocaciones producidas por un compañero de IA. Para generar el informe con Vitest ejecuta `MOTIONSPORT_SPIKE_REPORT=release/volleyball-spike-acceptance.json npm test -- tests/volleyball-spike-acceptance.test.ts`.

En **Diagnóstico y sensibilidad** del mando puedes desactivar **Respuesta al contacto**. La consola envía un único aviso al mando del jugador que toca el balón. Los navegadores compatibles, como Chrome en Android, pueden representar el impulso con pulsos de 10 a 28 ms tras una interacción con la página. La API solo permite variar la duración. Safari en iOS carece de esta API y Firefox para Android puede aceptar la llamada sin activar el motor. El mando muestra un destello de contacto en los navegadores compatibles con animaciones web. [Compatibilidad de la API de vibración](https://developer.mozilla.org/docs/Web/API/Navigator/vibrate)

## Cómo jugar a los bolos

1. Abre **Bolos** y vincula los mandos de la sala. En partida rápida puedes añadir rivales de IA hasta completar cuatro puestos. Cada participante juega su turno en la pista compartida.
2. En el móvil elige la mano, activa los sensores y calibra con el teléfono plano, la pantalla hacia arriba y su extremo superior hacia la consola. **Mover** elige el punto de partida y **Girar** corrige el ángulo. Mantén una flecha pulsada para ajustes continuos. La guía discontinua muestra la dirección inicial y termina cerca de media pista.
3. Mantén pulsada la zona grande del mando para sujetar la bola. El personaje inicia la aproximación cuando detecta el balanceo. Mueve el móvil hacia atrás y después hacia delante con un gesto corto. Suelta el botón cerca del punto bajo del balanceo. Conserva el móvil en la mano. Introduce un giro de muñeca para aplicar efecto. También puedes usar **Solo táctil**.
4. Activa **Diagnóstico** en la consola para ver la fase, pose y recorrido estimado de la mano, momento de suelta, fricción, giro, masas, fuerzas de contacto y penetración de la geometría. La bolera usa una zona inicial lubricada y más fricción hacia el fondo. Rapier simula los contactos y el resultado se contabiliza después de dar tiempo a los bolos a asentarse.

La línea del suelo marca la zona de suelta y el personaje frena automáticamente. Los canales y el foso reciben la bola por gravedad. El marcador muestra diez cuadros, X, / y los tiros extra del último cuadro. El locutor de bolos habla en inglés. Los avisos, las grabaciones CC0 de impactos y los efectos generados están incluidos en la PWA. La vibración breve al soltar requiere un navegador y un dispositivo con esa capacidad.

El [informe de física de bolos](https://jcp447.github.io/MotionSport/downloads/bowling-physics-acceptance.json) incluye tiros máximos y suaves, curvas, canales y segundos tiros sobre bolos que quedaron en pie. Para reproducirlo, ejecuta `MOTIONSPORT_BOWLING_REPORT=release/bowling-physics-acceptance.json npm test -- tests/bowling-physics-acceptance.test.ts`.

## Qué se puede jugar

| Deporte | Jugadores humanos | Reglas de esta edición |
|---|---:|---|
| Tenis | 1–4 | Individuales o dobles con IA y pantalla dividida para dos mandos en individuales. La raqueta sigue al teléfono y el gesto dirige la pelota. Hay saques, derechas y reveses, voleas, globos, liftados, cortados, remates y dejadas. Partidas de uno a seis juegos, con desempate al igualar el objetivo en los sets de dos o más juegos. |
| Bolos | 1–4 | Guía de puntería, suelta por gesto, efecto por fricción, diez cuadros y tiradas extra. Turnos con hasta 4 participantes, incluidos rivales de IA opcionales. |
| Golf | 1–4 | Hoyos cortos, palos, terreno, viento y puntuación por golpes. |
| Boxeo | 1–2 | Directo, gancho, uppercut, esquiva, bloqueo, resistencia y vida. |
| Espadas | 1–2 | Gana dos rondas por expulsión o por puntos en 45 segundos. En caso de empate, decide el siguiente punto. |
| Béisbol | 1–2 | Entradas cortas, conteo de bolas y strikes, bases, carreras y eliminaciones. |
| Ping-pong | 1–2 | Saque con doble bote, alternancia de servicio, efectos y puntos con ventaja de dos. |
| Voleibol | 1–4 | Voleibol de playa 2 contra 2 con manos controladas por movimiento, saques, recepción, colocación, saltos, remates y bloqueos. Partidos a 5, 10, 15 o 21 puntos. |

### Espadas, boxeo, golf y ping-pong por movimiento

Vincula un mando por persona y activa los sensores. Calibra cada móvil sobre una superficie plana con la parte superior hacia la consola. La cámara es opcional. Si juegas sin sensores, elige **Solo táctil**. En partida, el engranaje permite volver a la calibración. Despeja la zona, mantén el móvil bien sujeto y usa gestos cortos.

- **Espadas**. El extremo superior del teléfono es la punta. Tras calibrar, apunta a la consola y gira la pantalla hacia la izquierda si eres diestro o hacia la derecha si eres zurdo. Usa cortes cortos y deja espacio alrededor. Mantén **Bloquear** y cruza la hoja en la trayectoria del golpe. Una guardia vertical corta un barrido horizontal y una horizontal intercepta un ataque descendente. Suelta para contraatacar. Un desvío parcial reduce el retroceso. Una parada limpia suma un punto y un impacto directo vale de dos a cinco. La barra principal representa el equilibrio y la fina, la resistencia. Dos jugadores comparten una vista lateral. En modo táctil puedes elegir cortes y guardias temporales.
- **Boxeo**. Golpea hacia delante para un directo, hacia un lado para un gancho y hacia arriba para un uppercut. Inclina el mando hacia abajo para atacar el cuerpo. Con cámara puedes usar la mano libre y esquivar inclinándote. Sin cámara, combina los botones de ataque, guardia alta y baja, pasos y esquiva. Si te derriban, pulsa repetidamente para levantarte durante la cuenta. Se disputan tres asaltos de 40 segundos y el tercero de los derribos causa un TKO. Los golpes limpios puntúan más que los bloqueados.
- **Golf**. Cada partida recorre tres hoyos cortos en el mismo campo. Se juega por turnos. Usa las flechas de orientación y **Cambiar palo**. Ensaya un giro hacia atrás y vuelve a la posición inicial. Cuando estés listo pulsa **Preparar / práctica** y repite el gesto. Solo el siguiente swing preparado puede golpear. Los botones **Driver**, **Hierro** y **Putt** ejecutan el tiro táctil directamente. El agua y los límites añaden un golpe de penalización. El turno en ese hoyo termina si se alcanza el par más cinco.
- **Ping-pong**. Saca con un gesto corto desde la orientación de calibración. La pelota debe botar primero en tu campo y luego en el contrario. Devuelve tras el bote. Orienta la cara para dirigir la bola y roza hacia arriba o abajo para cambiar el efecto. El servicio cambia cada dos puntos y, desde 10 iguales, en cada punto. Gana quien llegue a 11 con dos de ventaja.

El entrenamiento reduce la duración a un asalto, un hoyo o un juego a cinco puntos. Los impactos usan síntesis local. Las voces en inglés y la vibración dependen del navegador y del equipo.

### Comparar dos mandos

En **Ajustes del mando → Diagnóstico y sensibilidad**, activa **Registrar sensores originales y normalizados**. Recalibra con la pantalla hacia arriba y el extremo superior hacia la consola, deja el móvil inmóvil un segundo y repite tres gestos suaves y tres fuertes. Guarda el JSON antes de cambiar de deporte. El registro es local y admite 3600 muestras. Incluye la lectura original, el factor de aceleración, la pose normalizada, la frecuencia y la antigüedad de cada evento al procesarlo en el móvil. Esta última medida excluye el transporte hasta la consola.

La calibración compara la gravedad en reposo con el eje de pantalla. Corrige el signo y distingue g de m/s² cuando hay una referencia estable. Se presupone que los canales de aceleración del navegador comparten unidades y signo. El giro se recibe en grados/s y se transmite en radianes/s. Con orientación sola no se puede recuperar la intensidad de un desplazamiento sin giro.

### Béisbol por movimiento

Baja el móvil para lanzar. La intensidad determina la velocidad. Tanto la IA como el mando lanzan al centro del plato a 1,10 unidades de altura. Al batear, la inclinación, el movimiento vertical y la posición del barril respecto al centro de la pelota influyen en la elevación. La estela sigue el barril en WebGL. El contacto usa el mismo barrido para personas e IA.

La defensa resuelve la jugada al atrapar o recoger la pelota. La cámara elevada muestra los avances sin repetir la puntuación. Consulta el [modelo de tiempos y las simplificaciones](docs/beisbol-control-y-reglas.md). En partidas con dos mandos la consola reasigna los roles al cambiar de mitad. La vibración se envía al bateador al confirmar el impacto.

La Copa encadena tres deportes compatibles con el número de jugadores. Cada victoria suma un punto a la clasificación. Entrenamiento acorta o simplifica las pruebas. Ajustes permite configurar nombre, color y calidad gráfica. Tres victorias del jugador local desbloquean dos colores. Estadísticas conserva los resultados en el navegador. La repetición muestra los últimos segundos de la partida. Los equipos y los puestos se fijan al comenzar cada prueba.

Consulta los [vídeos de referencia y los cambios de movimiento, física y cámara](docs/referencias-deportes.md).

## Arquitectura

- `src/core` define los contratos, el catálogo bilingüe, la carga diferida de los deportes, la síntesis de efectos mediante Web Audio y la persistencia local en IndexedDB.
- `src/games` contiene motores independientes. Rapier simula las colisiones de bolos. Los deportes de pelota aplican integración balística, rebotes y colisiones adaptadas a sus reglas. Bádminton modela el arrastre del volante.
- `src/render` dibuja los escenarios y personajes procedurales con Three.js. Ajusta la resolución si baja el rendimiento y usa Canvas 2D cuando WebGL falla. `art/generate.py` reproduce la ilustración original del catálogo en Blender.
- `src/net` intercambia ofertas y respuestas SDP comprimidas con sus candidatos ICE locales. Cada invitación usa una clave aleatoria de un solo uso y caduca. WebRTC cifra los datos y la tablet decide si aplica una acción. El canal fiable lleva los golpes confirmados, los cambios de estado y los perfiles. El canal rápido lleva sondeos de calidad y poses de los mandos de tenis, voleibol, bolos y béisbol. Los mensajes se validan y su tamaño y frecuencia tienen límites.
- `src/controller` gestiona permisos, muestras de sensores, botones y diagnóstico del mando. `src/motion` fusiona la orientación relativa, procesa las poses recibidas y resuelve el brazo. Tenis, voleibol, bolos y béisbol usan esta ruta continua. Los demás deportes conservan su reconocimiento de gestos.
- `src/ui` y `src/App.tsx` enlazan consola, sala, marcador, configuración, ayuda y estadísticas. `scripts/offline.mjs` crea el Service Worker con precarga íntegra y control de integridad. `.github/workflows/pages.yml` verifica y publica el conjunto.

## Desarrollo y despliegue

Node.js 24 LTS y npm. Desde el entorno cloud o una máquina de desarrollo:

```bash
npm ci
npm run dev
npm run check
npm test
npm run build
npx playwright install --with-deps chromium firefox webkit
npm run test:e2e
npm run package
```

La ruta siempre es `/MotionSport/`. El ZIP verificado se genera en `release/MotionSport-PWA.zip`. Para alojarlo por tu cuenta, sirve el contenido del ZIP bajo esa ruta, por HTTPS o en localhost para probar. El motor y el Service Worker requieren un contexto de navegador. Abrir `index.html` como archivo local no permite usar todas las funciones. GitHub Pages debe tener «GitHub Actions» como origen. Los cambios en `main` pasan por TypeScript, Vitest y Playwright antes de publicar. Actions adjunta el informe HTML, el resultado JSON de Playwright y el ZIP. Para añadir un deporte, registra su fábrica en `src/core/loadGame.ts`, añade controles al catálogo y al mando, y prueba sus reglas y partida en navegador.

## Red local, privacidad y coste

Durante la partida la comunicación es directa entre dispositivos y el juego usa contenido local. La distribución pública usa GitHub Pages y el workflow usa el plan gratuito del repositorio público. La aplicación carece de cuentas, anuncios, telemetría y servicios de pago. Los alias elegidos y los historiales se guardan en los dispositivos que los usan. El intercambio de vinculación contiene la información de red que WebRTC necesita para conectar. Conserva los códigos dentro de la sala.

- **Diagnóstico de conexión**. Despliega este apartado dentro de la ventana de vinculación de cada dispositivo. Muestra la lectura del código, los candidatos locales por tipo, los estados de ICE y WebRTC y la apertura de los canales. El botón permite copiar el registro temporal para compartirlo. El registro no incluye direcciones IP, nombres mDNS, datos SDP, claves ni alias.
- **Código incompleto o caducado**. Lee los fragmentos restantes o pega el código completo. Si caducó, genera otra invitación. Una consola Windows también puede recibir la respuesta por texto.
- **Sin ruta directa**. Revisa los permisos de red local que solicite el navegador, el perfil de red y las reglas del cortafuegos de Windows, o prueba una red sin aislamiento de clientes. El estado de ICE indica que no encontró una ruta y no permite identificar por sí solo qué equipo o regla la impidió. El transporte local prescinde de STUN y TURN externos.
- **Pantalla bloqueada, pestaña suspendida o pérdida de señal**. Si WebRTC restablece una ruta, la consola recupera el puesto y los controles automáticamente. Si se cierran los canales o la recuperación se agota, usa «Reconectar» junto al jugador e intercambia una nueva oferta y respuesta.
- **Sensores silenciosos o cámara sin permiso**. Activa los permisos en Safari o Chrome y vuelve a abrir la app. Usa el modo táctil y el intercambio por texto si el navegador bloquea los permisos.
- **Lecturas y rendimiento**. El mando mide giros relativos. Tenis estima el alcance del brazo a partir de la orientación y la aceleración. RTT mide un viaje de ida y vuelta por WebRTC e incluye el procesamiento del navegador. La pérdida se estima a partir de sondeos. El panel de consola muestra FPS medidos durante el juego.

## Validación y trabajo pendiente

Consulta [TESTING.md](TESTING.md) para resultados y el alcance de las pruebas. Queda validar cámaras físicas, calidad de gestos, permisos PWA en Safari y Chrome móviles, rendimiento y batería en tablets de gama media, compatibilidad iOS↔Android en Wi-Fi real y latencia de gesto a pantalla. Los deportes usan formatos de partida abreviados. Quedan por desarrollar calendarios de torneo persistentes, reglas federativas adicionales, doble mando por boxeador, música de fondo, sonido ambiental y selección automática de jugadas destacadas.

Los recursos propios y el código se distribuyen bajo [MIT](LICENSE). Las bibliotecas y fuentes conservan sus [avisos de licencia](public/THIRD_PARTY_NOTICES.md).

### Personajes

En el mando, **Mi personaje** abre el editor 3D y el catálogo de 32 personajes. Los perfiles guardados están disponibles en el mismo navegador. El catálogo asigna un personaje temporal cuando el jugador entra directamente. [Editor, almacenamiento y capturas](docs/personajes.md).
