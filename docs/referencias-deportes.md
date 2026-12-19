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
| Béisbol | [3:49](https://www.youtube.com/watch?v=z6KKz9U8EIg&t=229s) · [4:05](https://www.youtube.com/watch?v=bstlnXTpbG4&t=245s) | Encuadre oblicuo junto al bateador y seguimiento elevado al conectar. El timing decide la dirección horizontal; el plano del swing influye en la altura. La defensa y las carreras son automáticas en la referencia original. MotionSport simplifica el lanzamiento a una recta de velocidad variable. MotionSport usa geometría propia y no incorpora recursos ni código de Nintendo. |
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

### Segunda revisión del diamante y la defensa

El reproductor de [la referencia solicitada](https://youtu.be/p0DYr4zCRw0) devolvió el título, pero el vídeo permaneció en el segundo cero sin fotogramas ni audio. Las siguientes observaciones proceden de la **partida complementaria** enlazada arriba. En el muestreo a cuatro imágenes por segundo se aprecia la preparación a los 17–17,25 s, el swing alrededor de 17,5 s, el cambio a vista abierta a los 18 s y la zona de primera a los 18,75 s. Las muestras a los 42,5 y 77,5 s muestran el anuncio de jonrón y un seguimiento elevado en jugadas distintas. No se pudieron deducir distancias físicas, velocidades absolutas ni ópticas de cámara del juego de referencia.

En MotionSport se optó por 19,80 unidades entre bases, 14,45 del plato al montículo, 60 hasta el centro, 82 entre postes y 2,65 de altura de muro. La escala de los jugadores se mantiene. El plano de contacto retiene el bate durante 0,14 s y oculta al receptor durante los primeros 0,32 s de vuelo para despejar la vista. El seguimiento elevado da paso a una cámara próxima en la recogida y a otra orientada al corredor en el jonrón.

Mediciones históricas anteriores al lanzamiento centrado de la serie sintética de 40 jugadas de `tests/baseball-motion.test.ts` a 120 pasos/s y potencia de lanzamiento 0,55. Desde la orden hasta el contacto transcurrieron 0,46–0,71 s. Desde el contacto hasta la resolución transcurrieron 1,10–6,95 s incluyendo la carrera en los jonrones. La altura máxima observada en los jonrones estuvo entre 4,16 y 7,43 unidades. Los 40 resultados se repartieron entre 14 eliminaciones, 13 jonrones, 4 sencillos y 9 dobles. Esta batería barre gestos sincronizados y cuatro tipos de lanzamiento. No estima la tasa de aciertos de una persona.


### Revisión del control común y el lanzamiento centrado

Se revisaron fotogramas separados por 3 s de la [demostración de tenis de IGN de 2006](https://archive.org/details/ign-wii-sports-wii-gc-2006-tennis-off-screen-gameplay-hd) y por 6 s de los clips de bolos y béisbol. En tenis se distingue la carga elevada del servicio del gesto de devolución. En bolos la vista pasa de la guía de puntería al seguimiento de la bola y al impacto. En béisbol el bate cruza delante del torso y el plano elevado permite leer las bases. El entrenamiento de jonrones muestra el seguimiento hacia el cielo tras el contacto. La altura de 1,10 se eligió para los personajes de MotionSport. Los fotogramas no permiten medirla en el juego de referencia ni deducir valores de sensores.

### Equilibrio de los cuatro deportes

En el muestreo de la partida de bolos archivada se distingue la alineación previa y la dispersión de los bolos tras el impacto (alrededor de 0:14). En el ejercicio de control de efecto (0:58–1:09), la bola pasa junto a obstáculos para alcanzar un objetivo aislado. En la partida de béisbol se aprecia un batazo bajo y una recogida entre 0:18 y 0:22. El entrenamiento de jonrones muestra el seguimiento de una pelota elevada entre 0:08 y 0:14. Estos ejemplos sirven para contrastar trayectorias. Las frecuencias siguientes proceden exclusivamente de simulaciones de MotionSport.

Se repitieron las mismas entradas sobre `1e24f9c` y la revisión de equilibrio. Las series están diseñadas para explorar el control y no estiman la probabilidad de éxito de un jugador.

| Serie | Antes | Después |
| --- | ---: | ---: |
| Plenos en lanzamientos próximos al centro | 36/63 (57,1 %) | 26/63 (41,3 %) |
| Plenos en la serie general con diez bolos | 12/96 (12,5 %) | 9/96 (9,4 %) |
| Jonrones en swings potentes | 27/160 (16,9 %) | 14/160 (8,8 %) |
| Jonrones en la serie de jugadas completas | 7/40 (17,5 %) | 4/40 (10 %) |

- `bowling-precision.test.ts` combina siete direcciones separadas por 0,045, tres potencias y tres efectos con elevación cero. Se repite una entrada fuera del recuento para verificar la reproducibilidad. La prueba empieza en la acción de lanzamiento del motor.
- `bowling-physics-acceptance.test.ts` combina ocho posiciones y orientaciones, cuatro potencias y tres efectos. Las segundas tiradas se comprueban por separado y quedan fuera del cálculo de plenos.
- `baseball-motion.test.ts` conserva la detección de contacto. En los 160 swings se registraron 61 eliminaciones, 19 sencillos, 57 dobles, 9 triples y 14 jonrones.
- `tennis-sound-net.test.ts` compara el primer bote a potencia 1,10 y comprueba la velocidad tras 60 combinaciones de impacto contra la red.
- `volleyball-motion.test.ts` compara reposo, deriva, recepción progresiva y rápida a 30, 60 y 120 Hz. `volleyball-spike-acceptance.test.ts` reproduce la finta con ambas convenciones de signo del acelerómetro y compara salida y giro. Queda por contrastar el ruido, el ritmo de muestreo y la respuesta con teléfonos reales.
