# Baile · MotionSport Studio

Las tres piezas instrumentales, secuencias y portadas son originales del proyecto. El audio se sintetiza con NumPy y FFmpeg mediante `python scripts/dance_music.py`. No contiene muestras de terceros. Los MP3 ya generados se sirven desde el propio sitio.

## Jugar

Selecciona Baile. En modo cámara elige de una a cuatro personas y levanta una sola mano cuando aparezca tu nombre. En modo móvil o híbrido vincula los mandos por QR, activa sensores y calibra cada teléfono plano antes de empezar. Usa el nombre habitual para conservar tu récord. Apunta la parte superior del móvil a lo largo del brazo. Imita al guía como en un espejo. Un giro del pictograma indica rotación, una flecha recta indica un paso y la estrella anuncia un movimiento doble.

Cada movimiento tiene una única valoración. La modalidad híbrida pondera un 72 % la cámara y un 28 % el teléfono. Si una fuente falta se limita la nota. Sin ninguna muestra útil el movimiento se pierde, la música sigue. Cinco aciertos seguidos desde GOOD aumentan el multiplicador, hasta ×1,75. La precisión es independiente de los bonus. Los récords locales se separan por nombre, canción, modalidad y nivel. El historial conserva las últimas 250 partidas. Dos jugadores con el mismo nombre comparten récord.

## Crear una pista

1. Coloca un MP3 autorizado en `public/dance/<id>.mp3`. Usa pulso constante y cuatro pulsos de entrada. Añade el objeto correspondiente en `src/dance/score.json`. Indica BPM, pulsos totales (duración en segundos = beats × 60 / bpm), índice del personaje, dificultad de 0 a 3, tres colores de escenario y frases en orden. Cada frase usa ocho tiempos. El número de pulsos totales es 4 más la suma de las frases.
2. En cada frase, cada palabra indica la pose objetivo. El prefijo - refleja y el sufijo ! duplica el valor. Las posiciones se miden en metros del avatar, los giros en radianes. La lista contiene X hacia fuera e Y hacia arriba desde cada hombro (derecha, izquierda), desplazamiento lateral, descenso de pelvis, giro, inclinación lateral y elevación de cada pie (derecho, izquierdo). El motor deriva los pictogramas, tiempos y articulaciones relevantes de estas poses. Fácil agrupa dos tiempos, difícil estrecha el margen y experto añade contratiempos.
3. Para preparar poses nuevas, ensaya en Normal con cámara. En la pausa abre Diagnóstico y edición local, activa la captura explícita de P1 y reanuda. Exporta JSON en pausa o resultados. Únicamente guarda coordenadas relativas y tiempos al solicitar la descarga. Ejecuta `node scripts/dance-poses.mjs ensayo.json > borrador.json`. Revisa las medianas y completa manualmente los null antes de incorporar las poses y frases al catálogo. No hay subida de archivos.
4. Ejecuta las pruebas y recompila. Comprueba en dispositivos reales las oclusiones, los giros de perfil, el acceso a cámara y el audio tras una pausa. La cámara monocular no identifica de forma infalible a dos jugadores que se ocultan entre sí. Si se pierde una asociación, sigue la señal de la minicámara o recalibra desde pausa.
