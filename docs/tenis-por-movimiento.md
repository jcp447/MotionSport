# Tenis con el teléfono como raqueta

## Agarre y primer saque

1. Conecta tablet y teléfono a la misma Wi-Fi, abre MotionSport en ambos y vincula el mando desde la tablet. En el teléfono selecciona tu mano dominante y pulsa **Activar sensores**.
2. Mira hacia la tablet. Sujeta el móvil con la pantalla hacia ti y con su extremo superior apuntando hacia el lado de tu mano dominante, unos 30° por encima de la horizontal. Mantén esa postura un segundo hasta ver **Calibrado**. Esa es la posición de espera. Puedes volver a ella y pulsar **Recalibrar** durante el partido.
3. Empieza una partida de tenis. Gira lentamente el teléfono sobre su eje largo. Las cuerdas deben abrirse y cerrarse aunque la pelota esté quieta. Haz esta comprobación antes del primer saque.
4. Como sacador, pulsa **Lanzar la pelota** en el teléfono o levanta la raqueta. Cuando la pelota pase junto a las cuerdas, da un golpe corto hacia la pista. Si dejas caer la pelota sin tocarla, puedes repetir el lanzamiento. Sujeta el teléfono durante todo el movimiento.
5. En el peloteo, el personaje se coloca para recibir. Golpea delante del cuerpo. Un barrido ascendente sobre la pelota produce liftado, uno descendente produce cortado y una cara abierta que sube puede producir un globo. También puedes dejar la cara preparada para una volea. **Solo táctil** cambia a los botones del mando.

## Por qué cambiaba tarde la raqueta

En la versión anterior el teléfono esperaba a reconocer un impulso y enviaba una acción con potencia, dirección y efecto. La tablet la admitía dentro de una zona alrededor del jugador. El dibujo del brazo avanzaba una animación de 0,35 segundos. Esa ruta perdía la orientación de la mano antes, durante y después del golpe.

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

La línea dibujada en la pista es el recorrido reciente de la pelota. El anillo señala el último impacto. Debajo se muestran sus coordenadas, la velocidad de la pelota y su rotación en radianes por segundo. El RTT mide una ida y vuelta por la red. Para medir el retardo completo de mano a pantalla hace falta observar físicamente ambos dispositivos.

Los pasos anteriores también permiten comprobar en dispositivos reales el agarre de cada mano, la estabilidad con la muñeca quieta, el intervalo de golpe válido y la comodidad del saque. Los resultados de la automatización se registran en [el informe de pruebas](../TESTING.md).
