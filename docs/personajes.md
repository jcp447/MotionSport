# Personajes de MotionSport

## Dirección artística

Las referencias de Wii de 2006 muestran el torso como un volumen sencillo, la cabeza como el principal punto de reconocimiento y las manos como puntos claros de interacción. Las capturas de tenis y bolos dejan ver cómo esto funciona tanto a distancia como desde detrás del personaje. La demostración del Canal Mii muestra la utilidad de editar rasgos por categorías y de ajustar su separación, tamaño e inclinación con un modelo visible en todo momento.

MotionSport usa geometría y rasgos dibujados para sus propios personajes. El rostro es una composición gráfica sobre la curvatura de la cabeza. Las diferentes formas cambian la mandíbula, las mejillas y la silueta. El cabello se construye con volúmenes opacos y el cuerpo utiliza colores sólidos y luz difusa. La estatura de reposo se sitúa aproximadamente entre 1,88 y 2,06 unidades visuales y la cabeza ocupa alrededor de un tercio de esa altura.

- [Capturas oficiales de Wii Sports original](https://www.nintendo.com/en-gb/Games/Wii/Wii-Sports-283971.html)
- [Tenis, demostración de Wii Sports en GC 2006](https://archive.org/details/ign-wii-sports-wii-gc-2006-tennis-off-screen-gameplay-hd)
- [Bolos, partida de Wii Sports](https://archive.org/details/wii-sports-bowling-300-perfekt-max-platin)
- [Canal Mii de Wii, demostración archivada](https://archive.org/details/youtube-nQTGIkOG5qs)

## Editor en el móvil

Abre el modo mando y entra en **Mi personaje**. Puedes partir de uno de los 32 personajes del catálogo, crear uno aleatorio o editar tus perfiles guardados. La vista 3D permite arrastrar para girar, seleccionar un lado, acercar la cara y previsualizar expresiones. El perfil se asigna al guardar. **Jugar con un personaje del catálogo** elige otro personaje para la sesión y permite seguir jugando sin rellenar el editor.

El navegador guarda los perfiles y la mano dominante en el almacenamiento local de ese origen. El modo privado, otro navegador, otro dispositivo, un dominio diferente o el borrado de datos pueden impedir recuperarlos. La asignación temporal del catálogo se guarda en la sesión de la pestaña. En un navegador sin WebGL, permanece disponible la edición con un retrato frontal.

## Modelo y sincronización

El editor 3D y las pistas usan el componente `Athlete`. La composición facial se reúne en un atlas por personaje con sus expresiones y un cuadro de parpadeo. Las piezas geométricas se agrupan por articulación para limitar las llamadas de dibujo. Los equipos pueden aplicar sus colores a la camiseta sin modificar el perfil guardado.

Los mandos envían la ficha de apariencia versionada con el mensaje de perfil del canal fiable de WebRTC. Contiene índices y valores pequeños, y llega tanto en la conexión inicial como al actualizar el perfil. Una partida usa la ficha recogida al empezar. Los perfiles anteriores conservan nombre, color y tipo de cuerpo, y reciben una apariencia de catálogo. Un cliente de otra versión puede mostrar su apariencia de reserva.

La longitud funcional de las extremidades, el anclaje de las manos y los objetos deportivos siguen leyendo las poses del motor. El cambio de altura y corpulencia modifica la malla, los volúmenes faciales, la anchura del torso y el grosor de las piernas. Las pruebas comparan directamente los anclajes con alturas y corpulencias opuestas.

## Capturas del motor

- [Hoja de referencia de personajes](../public/downloads/personajes-referencia.webp)
- [Tenis](../public/downloads/personajes-tenis.webp)
- [Voleibol](../public/downloads/personajes-voleibol.webp)
- [Bolos](../public/downloads/personajes-bolos.webp)
