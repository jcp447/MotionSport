# Béisbol · control, ritmo y reglas

## Calibración y agarre

Calibra en plano con la pantalla hacia arriba y el extremo superior hacia la consola. Al batear, la punta del bate sigue el borde superior del teléfono. Sujeta el móvil firmemente con ambas manos y deja espacio alrededor. Para zurdos, selecciona la mano izquierda antes de calibrar. El eje físico longitudinal sigue siendo +Y para ambas manos.

El filtro compartido ya expresa los datos respecto a la postura de calibración. En béisbol se deshace la transformación del agarre de raqueta y se alinea el eje +Z del modelo del bate con +Y del dispositivo. Se convierte la velocidad angular a la misma base. La aceleración lineal ya está en coordenadas del deportista. El recorrido de las muñecas se estima con los dos hombros, la orientación y el desplazamiento inercial acotado. El gesto sigue llegando durante el vuelo posterior al golpe, pero la colisión del bate solo se evalúa en el lanzamiento.

Las tres fotos muestran una carga oblicua, un teléfono casi horizontal con la pantalla de frente y una terminación alta en la que se aprecia el canto. Los ángulos exactos de profundidad, el posible espejo de la cámara y los tiempos entre fotos no pueden recuperarse de tres imágenes. Las pruebas de giroscopio reflejan la secuencia para la otra mano. Las pruebas de contacto inyectan poses en el receptor de la consola.

## Ritmo

Se intentó reproducir [el vídeo solicitado](https://youtu.be/p0DYr4zCRw0). Tras 60 segundos el reproductor seguía a 0 s, sin fotogramas disponibles. Se revisó [una partida complementaria](https://archive.org/details/youtube-Z24f0xj7q7A) a cuatro fotogramas por segundo entre 15 y 20 s. En esa secuencia se observa al bateador preparado entre 15 y 17,25 s, swing hacia 17,5 s, plano general a los 18 s y seguimiento de la primera base a los 18,75 s. El muestreo no permite deducir las constantes físicas.

Decisiones de MotionSport, en segundos y unidades del motor. Para los lanzamientos se indica el tiempo nominal al plato al 55 % de potencia. El cruce físico depende del rozamiento y la rotación.

| Parámetro | Anterior | Actual |
|---|---:|---:|
| Preparación CPU | 1,00 | 1,85 |
| Recta | 0,494 | 0,827 |
| Curvas | 0,594 | 0,967 |
| Splitter | 0,754 | 1,117 |
| Tiempo por base | 1,74 | 2,68 |
| Velocidad defensiva | 9,1 | 6,35 |
| Velocidad de tiro | 36 | 24 |
| Recogida | 0,12 | 0,24 |
| Pausa entre jugadas | 1,12 | 1,82 |

La salida del batazo y la gravedad de vuelo se escalan conjuntamente para conservar la profundidad. El motor mantiene subpasos de hasta 1/120 s sin ralentizar la cola de sensores. El radio de la pelota pasa de 0,055 a 0,062 y la tolerancia de asistencia baja de 0,180 a 0,173 para conservar el umbral total. La estela visual utiliza las diez últimas posiciones simuladas.

## Alcance del reglamento

Referencia consultada [Official Baseball Rules 2026 de MLB](https://mktg.mlbstatic.com/mlb/official-information/2026-official-baseball-rules.pdf). Se aplican las reglas de las situaciones que genera el motor con las simplificaciones descritas aquí.

- 5.03–5.06. Orden circular de nueve puestos por equipo con el mismo avatar controlable. Bolas, strikes, foul con dos strikes, toque de sacrificio en foul, foul tip, golpe al bateador, base por bolas, tercer strike suelto y avances obligatorios. El HBP supone que el bateador trató de apartarse. La recepción del foul tip se estima a partir de la proyección hacia el receptor.
- 5.08–5.09. Carreras antes del tercer out, exclusión por fuerza, atrapadas, elevados al cuadro, pisado y salida, eliminaciones por contacto y relevos encadenados. Las decisiones de esfuerzo ordinario y riesgo del corredor son aproximaciones. En el elevado al cuadro los corredores conservan la base. El robo automático modela la carrera de primera a segunda comparando tiempos de llegada y de tiro.
- 6.01–6.02. Interferencia de corredor y obstrucción según proximidad y trayectoria. En temporada regular se reconoce una inversión de un lanzamiento ya iniciado con corredores como balk. La pérdida de señal o el mero paso del tiempo no lo activan.
- 7.01. Arcade permite 1, 3, 5 o 9 entradas con zona ampliada. Temporada regular dura nueve, ajusta la zona al plato y coloca al turno anterior en segunda al empezar cada media entrada extra. Se aplica el cierre anticipado del local y se cuentan todas las carreras de un jonrón exterior.
- 9.04. Las impulsadas se llevan por turno de alineación. La atribución es simplificada y no sustituye al anotador oficial.

No hay cobertura exhaustiva de las reglas profesionales. Faltan, entre otras, las plantillas y sustituciones, apelaciones sobre bases omitidas, interferencias externas, todas las variantes de balk, robos múltiples, revisión arbitral, infracciones de reloj, suspensiones y la anotación oficial de errores. El campo mantiene su escala de juego. Los resultados de pruebas de navegador y sensores sintéticos no certifican el comportamiento en dispositivos físicos.
