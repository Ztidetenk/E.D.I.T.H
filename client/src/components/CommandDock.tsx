import { ArrowUp, History, ScanEye, ScrollText, Square, SquareTerminal } from "lucide-react";
import { isTier, TIERS, type Tier } from "@edith/shared/routing";
import { cancelCommand, enterLocal, leaveLocal, submitCommand } from "../lib/link";
import { canCommand, flip, isRunning, setCommand, setHud, setPick, useHud, type Drawer } from "../lib/store";
import { AttachButton, AttachmentTray } from "../attachments";
import { useAttached } from "../attachments/store";
import { RoleplayStrip } from "../roleplay/Strip";
import { MicSlot } from "../slots";
import { useFeed } from "../vision/feed";
import { asksToLook } from "../vision/phrases";
import { Menu, Switch } from "./ui";

function Launcher({ id, label, icon: Icon }: { id: Exclude<Drawer, null>; label: string; icon: typeof ScrollText }) {
  const drawer = useHud((s) => s.drawer);
  return (
    <button
      type="button"
      aria-expanded={drawer === id}
      aria-label={label}
      title={label}
      onClick={() => setHud({ drawer: drawer === id ? null : id })}
      className="launcher group flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 font-data text-[0.6875rem] tracking-[0.14em] text-slate-400 transition-colors hover:text-optic aria-expanded:bg-sky-400/10 aria-expanded:text-ice-soft"
    >
      <Icon className="size-4 transition-transform duration-300 group-hover:-translate-y-0.5" strokeWidth={1.5} />
      <span className="max-[1500px]:hidden">{label}</span>
    </button>
  );
}

const ROUTES = [
  { value: "auto", label: "Auto", detail: "picks for you" },
  ...(Object.keys(TIERS) as Tier[]).map((tier) => ({
    value: tier,
    label: TIERS[tier].badge.replace(/ \[.*/, "").replace(/^(.)(\S*)/, (_, a: string, b: string) => a + b.toLowerCase()),
    detail: { FAST: "quick answers", SEARCH: "web and research", HEAVY: "code, high effort" }[tier],
  })),
];

function ModelPill() {
  const pick = useHud((s) => s.pick);
  const classify = useHud((s) => s.classify);
  const local = useHud((s) => s.local);
  // With emotions off, nobody nearby should see that this exists.
  const lively = useHud((s) => s.persona === "LIVELY");
  const choose = (value: string) => {
    if (value === "local") return enterLocal();
    if (local) leaveLocal();
    setPick(isTier(value) ? value : null);
  };
  return (
    <Menu
      label="Model"
      value={local ? "local" : (pick ?? "auto")}
      options={lively ? [...ROUTES, { value: "local", label: "Local", detail: "private roleplay" }] : ROUTES}
      onPick={choose}
      width="16rem"
      className={`flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 font-data text-[0.625rem] tracking-[0.1em] transition-colors hover:text-optic ${
        pick || local ? "border-sky-400/40 bg-sky-400/15 text-optic" : "border-white/10 bg-white/[0.04] text-ice-soft"
      }`}
      footer={
        <Switch
          on={classify}
          onChange={() => flip("classify")}
          disabled={pick !== null || local}
          title="In Auto, lets Haiku choose when the wording is unclear. Adds up to 3 seconds."
        >
          Ask Haiku when unsure
        </Switch>
      }
    >
      {local ? "LOCAL" : pick ? TIERS[pick].pick.replace(" HIGH", "") : "AUTO"}
    </Menu>
  );
}

function CommandBar() {
  const command = useHud((s) => s.command);
  const ready = useHud(canCommand);
  const running = useHud(isRunning);
  const local = useHud((s) => s.local);
  const name = useHud((s) => s.roleplay?.character);
  const continueSession = useHud((s) => s.continueSession);
  const attachFrame = useHud((s) => s.attachFrame);
  const feed = useFeed();
  const live = feed.status === "live";
  const hasFiles = useAttached().length > 0;
  const look = asksToLook(command, feed.kind);
  return (
    <form
      className="command glass glass-solid flex min-w-0 shrink grow-0 basis-xl flex-col py-1.5 pr-1.5 pl-5"
      onSubmit={(e) => {
        e.preventDefault();
        submitCommand();
      }}
    >
      <RoleplayStrip />
      {!local && <AttachmentTray />}
      <div className="flex items-end gap-1">
        <textarea
          rows={1}
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submitCommand();
            }
          }}
          placeholder={local ? `Talk to ${name ?? "your character"}...` : "Command E.D.I.T.H...."}
          aria-label={local ? "Message" : "Command E.D.I.T.H."}
          className="my-1.5 max-h-36 min-w-0 flex-1 resize-none bg-transparent text-[0.875rem] leading-[1.4rem] text-optic outline-none [field-sizing:content] placeholder:text-slate-500"
        />
        <div className="flex h-[2.125rem] shrink-0 items-center gap-0.5">
          {!local && (
            <>
              <AttachButton />
              <button
                type="button"
                className="icon-btn"
                aria-pressed={live && (attachFrame || look)}
                disabled={!live || look}
                aria-label="Attach vision frame"
                title={
                  !live
                    ? "Attach vision frame: open AR Vision or Screen Intel first"
                    : look
                      ? "Your command asks E.D.I.T.H. to look, so the picture goes along"
                      : feed.kind === "screen"
                      ? "Attach vision frame: while on, each command sends one picture of your shared screen"
                      : "Attach vision frame: sends one picture with your next command"
                }
                onClick={() => setHud({ attachFrame: !attachFrame })}
              >
                <ScanEye />
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-pressed={continueSession}
                aria-label="Remember this conversation"
                title={
                  continueSession
                    ? "E.D.I.T.H. remembers this conversation. Click to start a new one with your next command"
                    : "Your next command starts a new conversation. Click to stay in this one"
                }
                onClick={() => setHud({ continueSession: !continueSession })}
              >
                <History />
              </button>
            </>
          )}
          <span className="mx-1">
            <ModelPill />
          </span>
          <MicSlot />
        </div>
        {running ? (
          <button type="button" onClick={cancelCommand} aria-label="Stop" title="Stop" className="send ml-1">
            <Square className="size-3.5" fill="currentColor" />
          </button>
        ) : (
          <button type="submit" disabled={!ready || !(command.trim() || (hasFiles && !local))} aria-label="Send command" title="Send command" className="send ml-1">
            <ArrowUp className="size-4" strokeWidth={2.25} />
          </button>
        )}
      </div>
    </form>
  );
}

/** The one place to give orders: bottom centre, under the core. */
export function CommandDock() {
  return (
    <div className="dock flex w-full items-center justify-center gap-3">
      <div className="flex min-w-max flex-1 basis-0 justify-end">
        <Launcher id="intel" label="INTEL LOG" icon={ScrollText} />
      </div>
      <CommandBar />
      <div className="flex min-w-max flex-1 basis-0 justify-start">
        <Launcher id="terminal" label="TERMINAL DECK" icon={SquareTerminal} />
      </div>
    </div>
  );
}
