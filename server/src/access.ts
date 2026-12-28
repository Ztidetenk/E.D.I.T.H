import type { IncomingMessage } from "node:http";
import type { RequestHandler } from "express";

/**
 * This server can run commands, and any website open in a browser can send
 * requests to localhost. So besides listening on 127.0.0.1 only, check:
 * - Host, which stops a site that points its own domain at 127.0.0.1.
 * - Origin, which browsers set and pages cannot forge.
 * Other programs of the same user can still connect. They could run
 * `claude` themselves, so this does not try to stop them.
 */
export interface Access {
  /** The request names this machine and does not come from a foreign page. */
  isLocal(req: IncomingMessage): boolean;
  /** The request also proves that it comes from the HUD page. */
  isHud(req: IncomingMessage): boolean;
  /** Express guard for routes that only the HUD page may call. */
  requireHud: RequestHandler;
}

export function createAccess(ports: number[]): Access {
  const hosts = new Set(ports.flatMap((port) => [`localhost:${port}`, `127.0.0.1:${port}`]));
  const origins = new Set([...hosts].map((host) => `http://${host}`));
  const isLocal = (req: IncomingMessage) =>
    hosts.has(req.headers.host ?? "") &&
    (req.headers.origin === undefined || origins.has(req.headers.origin)) &&
    req.headers["sec-fetch-site"] !== "cross-site" &&
    req.headers["sec-fetch-site"] !== "same-site";
  // Browsers leave Origin out of same-origin GETs, but then say so in Sec-Fetch-Site.
  const isHud = (req: IncomingMessage) =>
    isLocal(req) && (req.headers.origin !== undefined || req.headers["sec-fetch-site"] === "same-origin");
  return {
    isLocal,
    isHud,
    requireHud: (req, res, next) => {
      if (isHud(req)) next();
      else res.status(403).json({ error: "Only the E.D.I.T.H. HUD may call this." });
    },
  };
}
