// Browserversie. De engine draait in de browser; alleen AI-aanroepen gaan via deze lokale
// server, zodat de API-sleutel (ANTHROPIC_API_KEY of `ant auth login`) nooit in de browser komt.

import type { IncomingMessage, ServerResponse } from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import { defineConfig, type Plugin } from "vite";
import { praat, polijst } from "./engine/ai/leider.js";
import { speelBeurt } from "./engine/ai/sessie.js";
import { vertaal } from "./engine/ai/vertaler.js";

let client: Anthropic | null = null;
function api(): Anthropic {
  client ??= new Anthropic();
  return client;
}

async function lees(req: IncomingMessage): Promise<Record<string, unknown>> {
  const delen: Buffer[] = [];
  for await (const d of req) delen.push(d as Buffer);
  return JSON.parse(Buffer.concat(delen).toString("utf8") || "{}");
}

function stuur(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(data));
}

function aiServer(): Plugin {
  return {
    name: "hoi-pax-ai",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method !== "POST" || !req.url?.startsWith("/api/")) return next();
        try {
          const b = await lees(req);
          if (req.url === "/api/vertaal") return stuur(res, 200, await vertaal(api(), b.state as never, String(b.speler), String(b.tekst)));
          if (req.url === "/api/praat") return stuur(res, 200, await praat(api(), b.state as never, String(b.leider), String(b.speler), String(b.tekst), (b.geschiedenis ?? []) as never, b.voorstel as never));
          if (req.url === "/api/polijst") return stuur(res, 200, { verklaring: await polijst(api(), b.state as never, String(b.speler), String(b.ruw), String(b.concept)) });
          if (req.url === "/api/beurt") return stuur(res, 200, await speelBeurt(b.state as never, (b.orders ?? []) as never, api()));
          return stuur(res, 404, { fout: "onbekend" });
        } catch (e) {
          return stuur(res, 500, { fout: (e as Error).message });
        }
      });
    },
  };
}

export default defineConfig({
  root: "web",
  base: "./", // relatieve paden: de build werkt ook als losse statische site
  plugins: [aiServer()],
  build: { outDir: "../dist", emptyOutDir: true },
});
