# Tenis con el teléfono como raqueta

## Agarre y primer saque

1. Conecta tablet y teléfono a la misma Wi-Fi, abre MotionSport en ambos y vincula el mando desde la tablet. En el teléfono selecciona tu mano dominante y pulsa **Activar sensores**.
2. Mira hacia la tablet. Coloca el móvil horizontal, pantalla hacia el techo y extremo superior hacia la consola. Mantén esa postura un segundo hasta ver **Calibrado**. Después levántalo y prepara tu golpe. Puedes volver a ella y pulsar **Recalibrar** durante el partido.
3. Empieza una partida de tenis. Gira lentamente el teléfono sobre su eje largo. Las cuerdas deben abrirse y cerrarse aunque la pelota esté quieta. Haz esta comprobación antes del primer saque.
4. Como sacador, pulsa **Lanzar la pelota** en el teléfono o levanta la raqueta. Prepara la raqueta alta por detrás de la cabeza y extiende el brazo hacia arriba y delante para contactar en alto. Acompaña el golpe hacia abajo. Si dejas caer la pelota sin tocarla, puedes repetir el lanzamiento. Sujeta el teléfono durante todo el movimiento.
5. En el peloteo, prepara la raqueta al lado del cuerpo que vas a usar. El personaje corre por ti. Acompaña la pelota hacia el otro campo cuando llegue a las cuerdas. Abre **Cómo dirigir los golpes** en el teléfono para consultar los gestos. **Solo táctil** cambia a los botones del mando.

## Colocar la devolución

| Golpe | Movimiento del móvil |
| --- | --- |
| Paralelo, centro y cruzado | Desde un lateral, apunta la cara a lo largo de la línea, hacia el centro de la pista rival o hacia la esquina opuesta. Acompaña en esa dirección. El punto de contacto delante del cuerpo modifica el ángulo final. Funciona de derecha y de revés. |
| Liftado y cortado | Cepilla la pelota hacia arriba para liftar o hacia abajo para cortar. La velocidad tangencial de las cuerdas determina cuánto gira. |
| Volea | Antes del primer bote, adelanta la cara con un gesto corto. Puedes preparar una derecha o un revés. El resto del saque exige un bote en el cuadro. |
| Globo | Abre la cara y eleva la mano. Un gesto predominante hacia arriba da más altura y tiempo de recuperación. Si además atraviesas la pelota hacia delante, el globo sale más bajo y rápido. |
| Remate | Recibe una pelota alta con la raqueta preparada arriba. Atraviesa la pelota hacia delante y hacia abajo. |
| Dejada | Abre ligeramente la cara, amortigua la pelota con un gesto corto, suave y casi horizontal o descendente. |
| Saque | Orienta las cuerdas dentro del cuadro diagonal. La rapidez del gesto cambia la velocidad y la profundidad del saque. |

## Por qué podía fallar una devolución

En el saque, la tablet lanza la pelota junto a la mano dominante. En el intercambio, la versión anterior elegía dónde poner los pies según la dirección de llegada. Esto podía dejar las cuerdas al lado opuesto de la pelota incluso cuando la raqueta seguía bien al móvil. La tablet ahora calcula una posición alcanzable para los pies a partir de la postura de preparación, el tiempo de llegada y la trayectoria prevista con su bote.

La tablet busca el contacto directo entre el volumen de la pelota y las cuerdas en movimiento durante cada paso físico. En el peloteo permite una pequeña separación espacial y temporal si la mano describe un golpe compatible. El margen se limita también en metros y respeta la red y los botes. La carrera automática por sí sola permite llegar al sitio, pero hace falta mover la mano para devolver la pelota.

Del tenis original de Wii Sports tomamos el desplazamiento automático del jugador y la posibilidad de cambiar la dirección adelantando o retrasando el golpe. La referencia de MotionPlus en Wii Sports Resort es el tenis de mesa. Su equipo describe cómo una pequeña torsión de muñeca permite cambiar la cara de la pala y elegir entre corte y golpe ofensivo. En MotionSport el criterio observable es poder detener la muñeca, mantener la raqueta inclinada y aprovechar después esa orientación en el contacto. [Manual de Wii Sports](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/Wii_Wii_Sports?_a=DATAg1AAZAA0) · [Entrevista de Nintendo sobre Wii Sports Resort](https://www.nintendo.com/en-gb/Iwata-Asks/Iwata-Asks-Wii-Sports-Resort/Wii-Sports-Resort/5-Putting-Tennis-On-The-Table/5-Putting-Tennis-On-The-Table-220402.html)

## Del sensor al impacto

| Etapa | Implementación | Qué controla |
| --- | --- | --- |
| Teléfono | `src/motion/fusion.ts` | Integra el giro en un cuaternión relativo al agarre inicial. El reposo permite estimar el sesgo del giroscopio. La gravedad estabiliza la inclinación y la orientación del navegador aporta una referencia adicional cuando está disponible. |
| Transporte | `src/net` | Canal WebRTC local de baja latencia. Cada muestra incluye orientación, velocidad angular, aceleración, mano, tiempo y generación de calibración. El mando procesa los eventos a la frecuencia disponible y transmite hasta 60 muestras por segundo. |
| Tablet | `src/motion/timeline.ts` | Ordena la entrada en el reloj local de la partida. Interpola entre muestras y limita la predicción visual. El contacto utiliza datos medidos o interpolados. Los saltos de calibración y las interrupciones rompen el barrido. |
| Cuerpo | `src/motion/arm.ts` | Sitúa el hombro, calcula un destino alcanzable para la muñeca y resuelve el codo con dos segmentos de longitud fija. Una estimación breve y amortiguada de la aceleración aporta desplazamiento. |
| Pelota y cuerdas | `src/games/tennisPhysics.ts` | Durante cada paso se comprueba el cruce entre la esfera de la pelota y una elipse móvil que puede girar. La orientación y la velocidad de las cuerdas en el punto de contacto determinan el golpe. El vuelo incluye gravedad, arrastre y fuerza de Magnus. En el bote se intercambian velocidad tangencial y rotación. |
| Partido | `src/games/tennis.ts` | Ejecuta pasos físicos de 1/120 s, elige una posición de recepción y aplica una ayuda de profundidad para mantener jugable el intercambio. La tablet conserva la autoridad sobre el contacto, el marcador y el turno. |

Un solo teléfono mide la orientación y la aceleración de la mano. Varias posiciones del codo y el hombro pueden producir las mismas lecturas. El modelo corporal aproxima esas posiciones y limita el alcance. Sin una referencia de orientación externa al giroscopio puede acumularse deriva en el rumbo. Si la raqueta pierde el centro, vuelve a la postura inicial y recalibra.

## Qué mirar en Diagnóstico

Pulsa **Diagnóstico** en la tablet durante una partida. Puedes comparar el cuaternión del teléfono con el de la raqueta, ver el giro y la aceleración por eje y leer el RTT del mando. Los cuaterniones tienen una rotación fija de montaje diferente en reposo. Al girar el móvil 30°, la raqueta debe cambiar de orientación esos mismos 30°. El giro alrededor del eje largo debe conservar la dirección del mango y cambiar la cara de las cuerdas.

La línea de la pista dibuja el recorrido reciente de la pelota. El anillo señala el último impacto. En **Contacto**, las cuerdas aparecen en turquesa y la ayuda espacial en ámbar. Las flechas muestran la velocidad de entrada en azul, la de salida en verde, el movimiento de las cuerdas en violeta y la perpendicular a la cara en blanco. La marca rosa señala un fallo registrado. Junto al nombre del jugador aparecen la distancia y el motivo estimado. Si la raqueta pasó cerca, puedes distinguir un gesto insuficiente de una pelota que quedó fuera de alcance.

El panel indica si el último contacto medido fue directo o asistido. También muestra la velocidad y la rotación de la pelota. El RTT mide una ida y vuelta por la red. Para medir el retardo completo de mano a pantalla hace falta observar físicamente ambos dispositivos.

Los pasos anteriores también permiten comprobar en dispositivos reales el agarre de cada mano, la estabilidad con la muñeca quieta, el intervalo de golpe válido y la comodidad del saque. Los resultados de la automatización se registran en [el informe de pruebas](../TESTING.md).
