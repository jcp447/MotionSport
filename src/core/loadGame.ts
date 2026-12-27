import type { GameConfig, GameEngine } from "./types";
const games = {
  tennis: () => import("../games/tennis"),
  bowling: () => import("../games/bowling"),
  golf: () => import("../games/golf"),
  sword: () => import("../games/sword"),
  boxing: () => import("../games/boxing"),
  baseball: () => import("../games/baseball"),
  pingpong: () => import("../games/pingpong"),
  badminton: () => import("../games/badminton"),
  volleyball: () => import("../games/volleyball"),
};
export async function loadGame(config: GameConfig): Promise<GameEngine> {
  return (await games[config.sport]()).createGame(config);
}
