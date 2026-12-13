import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const mime: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};
export async function offlineOrigin(empty: (name: string) => boolean = () => false) {
  let disconnected = false;
  const server = createServer(async (req, res) => {
    if (disconnected) {
      req.socket.destroy();
      return;
    }
    const path = new URL(req.url!, "http://127.0.0.1").pathname;
    if (
      !/^\/MotionSport\/[a-zA-Z0-9._/-]*$/.test(path) ||
      path.includes("..")
    ) {
      res.writeHead(404).end();
      return;
    }
    const name = path.slice("/MotionSport/".length) || "index.html";
    try {
      const file = await readFile(
        new URL("../../dist/" + name, import.meta.url),
      );
      res.writeHead(200, {
        "Content-Type": mime[extname(name)] || "application/octet-stream",
        "Cache-Control": "no-store",
      });
      res.end(empty(name) ? undefined : file);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing local server address");
  return {
    url: "http://127.0.0.1:" + address.port + "/MotionSport/",
    cut: () => {
      disconnected = true;
      server.closeAllConnections();
    },
    close: () =>
      new Promise<void>((ok) => {
        server.close(() => ok());
        server.closeAllConnections();
      }),
  };
}
