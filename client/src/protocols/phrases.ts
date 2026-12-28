const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const START = /^(?:please )?(?:initiate|start|run|launch|begin|execute|activate|engage) (?:the )?(.+?)(?: now| please)*$/;

/**
 * Finds the protocol in "initiate Repo Audit protocol". The whole sentence has to match, so a longer
 * request such as "run a quick fix on the login page" still goes to E.D.I.T.H. as an ordinary command.
 */
export function spokenProtocol<P extends { id: string; name: string }>(text: string, protocols: P[]): P | undefined {
  const said = START.exec(plain(text))?.[1];
  if (!said) return undefined;
  const isSaid = (name: string) => [name, `${name} protocol`, `protocol ${name}`].includes(said);
  return protocols.find((p) => isSaid(plain(p.name)) || isSaid(plain(p.id)));
}
