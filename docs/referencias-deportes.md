# Referencias de movimiento y cámara

Se usaron las capturas oficiales, el manual del Wii Sports original y los fragmentos de una demostración en vídeo para identificar qué debe ver el jugador antes y después de cada gesto. La partida grabada enlazada tiene capítulos para los cinco deportes. Las trayectorias, los tiempos, los encuadres y las animaciones de MotionSport se diseñaron para las dimensiones de sus escenarios y sus controles de teléfono.

- [Capturas oficiales de Nintendo](https://www.nintendo.com/en-gb/Games/Wii/Wii-Sports-283971.html)
- [Manual oficial de Nintendo](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/Wii_Wii_Sports?_a=DATAg1AAZAA0)
- [Vídeo de demostración con los gestos de golf, bolos, tenis y béisbol](https://www.gameswelt.de/wii/video/gameplay-videos-252620)
- [Partida completa de Wii Sports con capítulo de béisbol desde 4:05](https://www.youtube.com/watch?v=bstlnXTpbG4&t=245s)
- [Entrenamiento de bateo y home runs](https://www.youtube.com/watch?v=HPoMNAZ40DA)
- [Reglas simplificadas, timing del bateo y tipos de lanzamiento](https://strategywiki.org/wiki/Wii_Sports/Baseball)

| Deporte | Vídeo de partida | Adaptación en MotionSport |
| --- | --- | --- |
| Tenis | [1:09](https://www.youtube.com/watch?v=z6KKz9U8EIg&t=69s) | Vista elevada que conserva las dos mitades de la pista y se desplaza suavemente con la pelota. El teléfono orienta las cuerdas de forma continua. El saque y las devoluciones dependen del contacto. [Modelo del brazo y la pelota](tenis-por-movimiento.md). |
| Béisbol | [3:49](https://www.youtube.com/watch?v=z6KKz9U8EIg&t=229s) · [4:05](https://www.youtube.com/watch?v=bstlnXTpbG4&t=245s) | Encuadre oblicuo junto al bateador y seguimiento elevado al conectar. El timing decide la dirección horizontal; el plano del swing influye en la altura. La defensa y las carreras son automáticas en la referencia original. Recta, curvas opuestas y splitter distinguen velocidad y trayectoria. MotionSport usa geometría propia y no incorpora recursos ni código de Nintendo. |
| Bolos | [13:40](https://www.youtube.com/watch?v=z6KKz9U8EIg&t=820s) | Vista de aproximación con el jugador, seguimiento por la pista y vista del impacto. Postura de sujeción y deslizamiento al soltar. La altura de salida depende de la fuerza y Rapier conserva la rotación y las colisiones. |
| Golf | [16:56](https://www.youtube.com/watch?v=z6KKz9U8EIg&t=1016s) | Encuadres de preparación, vuelo y putt. El putt fino tiene una curva de potencia propia. Hierba, arena y green cambian la absorción del bote. |
| Boxeo | [25:57](https://www.youtube.com/watch?v=z6KKz9U8EIg&t=1557s) | Vista corta diagonal que conserva la guardia y los dos luchadores. Cada golpe tiene su tiempo de preparación, la defensa reduce el daño y el impacto desplaza al rival. Se pueden usar giros del móvil para esquivar o cubrirse. |

### Bolos en la edición avanzada

La p. 9 del manual describe los ajustes separados de colocación y puntería, la suelta en el tramo bajo del balanceo y el giro de muñeca. En la partida archivada, entre 0:42 y 1:07 se distinguen la guía, el avance de la cámara detrás de la bola, el impacto, el aviso de pleno y el breve plano de reacción. MotionSport adopta esa secuencia con su propia bolera, personajes y sonido. El cambio de superficie y la velocidad de deslizamiento de la bola gobiernan la curva. La secuencia de control de efecto muestra la misma cámara baja, con cambio de dirección independiente de la posición, reflejos que siguen la bola y fondo abierto junto a los bolos. La captura aportada por el jugador guió la posición del punto de fuga, el encuadre y la transparencia del avatar. Se conservó la puntuación de diez cuadros. La aproximación usa una frenada asistida antes de la línea.

- [Secuencia de control de efecto, desde 0:58](https://archive.org/details/wii-sports-bowling-spin-control-platinum-medal.)
- [Partida de bolos archivada](https://archive.org/details/wii-sports-bowling-300-perfekt-max-platin)
- [Manual oficial, p. 9](https://csassets.nintendo.com/noaext/image/private/t_KA_PDF/Wii_Wii_Sports?_a=DATAg1AAZAA0#page=6)
- [Reglamento USBC](https://bowl.com/rules/usbc-playing-rules)

Las cámaras dinámicas usan WebGL. El modo de reserva Canvas 2D conserva la cámara general. La respuesta de los sensores debe comprobarse en móviles físicos.

### Béisbol en la edición avanzada

En la partida grabada, el plano pasa de una vista elevada del diamante a un plano bajo junto al bateador entre 0:48 y 0:55. El entrenamiento muestra el seguimiento del vuelo, la distancia y el aviso de jonrón entre 0:35 y 0:39. La demostración de IGN muestra el encuadre de preparación y el aviso de un swing temprano entre 0:12 y 0:19. MotionSport usa su propio estadio, una cámara de lanzador cuando el bateador es de IA y una transición de la pelota a los corredores después del jonrón.

La escala se estimó comparando los fotogramas de preparación, diamante y vuelo. Se usaron como referencias el montículo separado del bateador, los corredores visibles en una toma elevada, las gradas en niveles y el bate con un pomo marcado y un barril largo. Las dimensiones internas del juego de referencia no se deducen de estas tomas. Las distancias de MotionSport pasaron de 5,66 a 11,31 unidades por base, de 8,5 a 14,45 de home al montículo y de 17 a 43 de home al muro central. El estadio de MotionSport utiliza su propia tribuna, materiales, paleta y marcador.

- [Partida grabada](https://archive.org/details/youtube-Z24f0xj7q7A)
- [Entrenamiento de jonrones](https://archive.org/details/wii-sports-baseball-10-home-runs-max-platin)
- [Demostración de IGN](https://archive.org/details/ign-wii-sports-wii-gc-2006-baseball-off-screen-gameplay-hd)

Los sonidos del swing, guante, superficies, muro, pisadas y público se sintetizan en el navegador con Web Audio. Forman parte del código original de MotionSport.
