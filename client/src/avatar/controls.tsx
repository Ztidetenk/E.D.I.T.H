import { Atom, Upload, UserRound } from "lucide-react";
import { useRef } from "react";
import { Menu, Switch } from "../components/ui";
import { CHARACTERS, flip, setCharacter, useHud, type Character } from "../lib/store";
import { MENU } from "./body";
import { keepOwnFile, LOOKS, useAvatarState } from "./files";
import { stage } from "./stage";

const FORMS = [
  { avatar: false, label: "CORE", icon: Atom, title: "Show the particle core" },
  { avatar: true, label: "AVATAR", icon: UserRound, title: "Show her as a character" },
];

/** The particle core, or a character in its place. */
export function FormSwitch() {
  const avatar = useHud((s) => s.avatar);
  return (
    <div role="radiogroup" aria-label="Form" className="pointer-events-auto flex rounded-2xl border border-white/[0.08] bg-black/40 p-0.5">
      {FORMS.map(({ avatar: value, label, icon: Icon, title }) => (
        <button
          key={label}
          type="button"
          role="radio"
          aria-checked={avatar === value}
          title={title}
          onClick={() => avatar !== value && flip("avatar")}
          className={`flex items-center gap-1.5 rounded-2xl px-2.5 py-0.5 font-data text-[0.625rem] tracking-[0.14em] transition-colors ${
            avatar === value ? "bg-sky-400/15 text-optic" : "text-slate-500 hover:text-optic"
          }`}
        >
          <Icon className="size-3" aria-hidden /> {label}
        </button>
      ))}
    </div>
  );
}

/** Picks the character, and takes the operator's own VRM file. */
export function CharacterMenu() {
  const avatar = useHud((s) => s.avatar);
  const character = useHud((s) => s.character);
  const whole = useHud((s) => s.whole);
  const { loading, error, own } = useAvatarState();
  const input = useRef<HTMLInputElement>(null);
  const pick = (value: string) => {
    // Without a file yet, choosing "my own" asks for one.
    if (value === "own" && !own && character !== "own") input.current!.click();
    else setCharacter(CHARACTERS.find((c) => c === value) as Character);
  };
  if (!avatar) return null;
  return (
    <div className="pointer-events-auto relative">
      <input
        ref={input}
        type="file"
        accept=".vrm"
        className="hidden"
        aria-label="VRM model file"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void keepOwnFile(file);
        }}
      />
      <Menu
        label="Character"
        value={character}
        options={[...LOOKS, { value: "own", label: "My own model", detail: own ?? "VRM file" }]}
        onPick={pick}
        width="17rem"
        className="btn min-h-0! rounded-2xl! px-3! py-1! font-data text-[0.625rem]! tracking-[0.14em]"
        footer={
          <>
            <button type="button" className="flex w-full items-center gap-2 py-1.5 text-xs text-slate-400 hover:text-optic" onClick={() => input.current!.click()}>
              <Upload className="size-3.5" aria-hidden /> Load a VRM file
            </button>
            <Switch on={whole} onChange={() => flip("whole")}>
              Whole body in view
            </Switch>
          </>
        }
      >
        {loading ? "LOADING" : (LOOKS.find((l) => l.value === character)?.label ?? "My model").toUpperCase()}
      </Menu>
      {error && (
        <p role="alert" className="absolute top-full left-1/2 z-20 mt-2 w-max max-w-72 -translate-x-1/2 rounded-lg bg-black/80 px-3 py-1.5 text-xs text-amber">
          {error}
        </p>
      )}
    </div>
  );
}

/** Everything that she can do when asked. Typing or saying "dance" does the same. */
export function MovesMenu() {
  const avatar = useHud((s) => s.avatar);
  const still = useHud((s) => s.lowMotion);
  // She stands still in low motion.
  if (!avatar || still) return null;
  return (
    <Menu
      label="Moves"
      value=""
      options={MENU}
      onPick={(value) => (stage.ask = MENU.find((m) => m.value === value)!.value)}
      width="11rem"
      className="btn pointer-events-auto min-h-0! rounded-2xl! px-3! py-1! font-data text-[0.625rem]! tracking-[0.14em]"
    >
      MOVES
    </Menu>
  );
}
