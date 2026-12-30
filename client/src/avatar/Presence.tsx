import { lazy, Suspense, useEffect } from "react";
import { pushFeed, useHud } from "../lib/store";
import { OrbitalReticle } from "../scene/OrbitalReticle";
import { useAvatarFile } from "./files";

// Its own download, so that the HUD does not load a line of it until the operator turns it on.
const Avatar = lazy(() => import("./Avatar"));

/** What stands in the middle of the HUD: the particle core, or a character once hers is ready. */
export function Presence() {
  const on = useHud((s) => s.avatar);
  const character = useHud((s) => s.character);
  // Nobody knows how old the operator's own model is meant to be, so it stays out of private scenes.
  const off = useHud((s) => s.local && s.character === "own");
  const { file, error } = useAvatarFile(on ? character : null);
  useEffect(() => {
    if (error) pushFeed("error", "Avatar", error);
  }, [error]);
  if (!on || !file || off) return <OrbitalReticle />;
  return (
    <Suspense fallback={<OrbitalReticle />}>
      <Avatar key={file.key} file={file} />
    </Suspense>
  );
}
