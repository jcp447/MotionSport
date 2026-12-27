# Boxeo de MotionSport

## Cómo jugar

Deja espacio para golpear al aire. Sujeta el móvil con seguridad y usa movimientos cortos. No hace falta golpear fuerte ni acercarse al contrincante real.

- **Cámara y móvil.** Levanta la mano del mando al ver tu nombre. Después de calibrar el teléfono en plano, ponte en guardia con el borde largo de los cuatro dedos hacia el rival. El boxeo reconoce cualquiera de los dos bordes y conserva la selección hasta que recalibres o cambies de mano. La cámara aporta la postura, los codos y ambas muñecas. El móvil mide el giro, la aceleración y la intensidad del guante que lo sostiene. Vuelve a la guardia entre golpes.
- **Solo cámara.** Activa la cámara y elige jugar desde la consola sin vincular un mando. Para un duelo, marca «Dos jugadores solo con cámara» y levantad la mano por turnos durante la calibración.
- **Solo móvil.** Usa el gesto para el guante del mando. Los botones permiten usar la otra mano, protegerte, atacar al cuerpo, esquivar y cambiar la distancia. El control de dirección permite escoger el lado de la esquiva.

Para cubrirte, sitúa los guantes delante de la cara o del pecho. La protección depende de la trayectoria del golpe. Un uppercut puede encontrar la guardia baja mientras asciende. Tras un derribo, eleva la guardia o pulsa durante la cuenta. El aviso aparece sobre el reloj.

## Combate

Los asaltos muestran tres minutos en 70 segundos de juego efectivo. Hay tres asaltos, uno en entrenamiento. Las pausas y cuentas detienen el reloj. Un contacto limpio en la cabeza suma dos puntos, uno al cuerpo suma uno y un derribo añade cinco. Los bloqueos absorben la mayor parte del daño y gastan resistencia. Gana quien sume más puntos al terminar, con empate si se igualan. La cuenta de diez produce KO. El tercer derribo produce TKO.

Cada mano tiene su propio recorrido, gasto de energía y recuperación. El motor comprueba el primer contacto entre superficies móviles en pasos de hasta 1/120 s. Una extensión solo puede producir un impacto. La zona, la velocidad de aproximación y la resistencia modulan su fuerza. Los tres niveles de IA comparten estas reglas y el mismo sistema de recuperación. Cambian su anticipación, selección de guardia, puntería y combinaciones.

## Referencia y validación

En la revisión de guantes y esquivas se examinaron muestras cada diez segundos a lo largo del vídeo de referencia de 18 min 45 s y fotogramas consecutivos de secuencias seleccionadas. La referencia permite observar el resultado visual de la IA y el ritmo, sin revelar su algoritmo. Los tiempos y las reglas de puntuación de MotionSport son decisiones propias.

| Secuencia | Observación | Aplicación |
| --- | --- | --- |
| 00:24,8–00:25,3 | El contacto destaca en la guardia con un destello de color. | Estela del recorrido, anillo de bloqueo y destello radial al conectar. |
| 00:39–00:50 | La vista se eleva, la cuenta ocupa el centro y se interrumpe al levantarse el rival. | Dígito animado por segundo y reloj de siete segmentos detenido durante la cuenta. |
| 04:59–05:01 | El contacto se distingue por un destello breve, la reacción del rival y la vuelta a la guardia. | Destello en el punto de contacto, respuesta del torso y cabeza, recuperación de cada mano. |
| 17:29–17:31 | La cámara cercana mantiene visible al rival a través del primer luchador. | Cuerpo semitransparente y guantes opacos en individual. En duelo, cámara oblicua compartida para ver ambos lados. |
| 17:49–17:54 | Se distinguen el intercambio, el golpe, la caída y la reacción del público. | Impacto, pérdida de equilibrio y sonido de llegada al suelo separados. |
| 17:56–17:58 | La vista se eleva durante la cuenta. | Transición hacia quien cae y vuelta al combate al levantarse. |
| 18:08–18:45 | La repetición y la celebración cambian el protagonismo del plano. | Repetición local de los últimos instantes y encuadre del ganador. |

Los efectos son de síntesis local. La cuenta y el resultado reutilizan clips ingleses del proyecto. El vídeo de referencia no forma parte del juego.

Las pruebas de motor están en `tests/boxing-hybrid.test.ts` y `tests/ring.test.ts`. La prueba de navegador en `tests/e2e/boxing.spec.ts` ejercita entrenamiento, jab, gasto de energía, pausa y reanudación. Los datos sintéticos no miden el retardo de una cámara real. En dispositivos físicos hay que comprobar especialmente las oclusiones de los guantes, el regreso a guardia, la calibración a dos personas y la vibración breve en navegadores compatibles.
