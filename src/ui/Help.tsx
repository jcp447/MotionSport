import {
  Download,
  Network,
  ScanLine,
  Smartphone,
  Tablet,
  TriangleAlert,
} from "lucide-react";
import type { Lang } from "../core/types";
export function Help({ lang }: { lang: Lang }) {
  const t = (es: string, en: string) => (lang === "es" ? es : en);
  return (
    <div className="help-content">
      {[
        [
          Tablet,
          t("Prepara la consola", "Set up the console"),
          t(
            "Abre MotionSport en la tablet. Para jugar en su pantalla, elige un deporte y activa el control táctil.",
            "Open MotionSport on the tablet. For touch play, choose a sport and enable console controls.",
          ),
        ],
        [
          ScanLine,
          t("Vincula cada teléfono", "Pair each phone"),
          t(
            "Conecta los dispositivos a la misma Wi-Fi. Pulsa Vincular mando en la tablet y escanea la invitación con el teléfono. Muestra su QR de respuesta a la cámara de la tablet. Repite por jugador. También puedes copiar y pegar ambos códigos.",
            "Connect the devices to the same Wi-Fi. Choose Pair controller on the tablet, then scan the invitation with the phone. Show its answer QR to the tablet camera. Repeat for each player. Both codes also support copy and paste.",
          ),
        ],
        [
          Smartphone,
          t("Calibra y juega", "Calibrate and play"),
          t(
            "Permite los sensores desde el mando. Para tenis, selecciona tu mano dominante. Sostén el móvil con la pantalla hacia ti y la parte superior hacia ese lado, unos 30° por encima de la horizontal. Espera a que indique «Calibrado». También puedes usar los controles táctiles del mando.",
            "Allow sensors from the controller. For tennis, choose your playing hand. Hold the phone with the screen facing you and its top edge toward that side, about 30° above horizontal. Wait for “Calibrated”. The phone also has touch controls.",
          ),
        ],
        [
          Download,
          t("Instala para jugar sin Internet", "Install for offline play"),
          t(
            "En Safari de iOS, abre Compartir → Añadir a pantalla de inicio. En Chrome de Android, abre ⋮ → Instalar aplicación o Añadir a pantalla de inicio. Abre la app online en cada dispositivo y espera el indicador «Lista sin conexión» antes de desconectarte.",
            "On iOS Safari, open Share → Add to Home Screen. In Android Chrome, open ⋮ → Install app or Add to Home screen. Open the app online on each device and wait for “Offline ready” before disconnecting.",
          ),
        ],
        [
          Network,
          t("Si falla la conexión", "If pairing fails"),
          t(
            "Mantén ambas apps abiertas. Evita las redes de invitados y el aislamiento de clientes. Si la conexión se pierde, abre la sala, elige reconectar y repite el intercambio para conservar el puesto.",
            "Keep both apps open. Avoid guest networks and client isolation. If disconnected, open the room, select reconnect and exchange the codes again to keep that player slot.",
          ),
        ],
        [
          TriangleAlert,
          t("Espacio para moverte", "Make room to move"),
          t(
            "Despeja el espacio, sujeta bien el teléfono y haz gestos cortos y suaves. Mantén distancia con las demás personas.",
            "Clear the area, grip the phone firmly and use short, gentle movements. Keep a safe distance from other players.",
          ),
        ],
      ].map(([Ic, h, b], i) => {
        const Icon = Ic as typeof Tablet;
        return (
          <section key={i}>
            <div className="helpicon">
              <Icon size={20} />
            </div>
            <div>
              <h3>{String(h)}</h3>
              <p>{String(b)}</p>
            </div>
          </section>
        );
      })}
    </div>
  );
}
