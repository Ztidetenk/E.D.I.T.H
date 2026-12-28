/**
 * Places for panels built in other folders. Swap a body here for the real
 * component; the HUD layout around it does not need to change.
 *
 *   DroneSlot         left wing     -> src/drones DronePanel
 *   TerminalDeckSlot  bottom drawer -> src/drones TerminalDeck
 *   VoiceSlot         right wing    -> src/voice VoicePanel
 *   GateSlot          center stage  -> the crimson confirmation gate
 *
 * Useful from ./lib/store: setCommand(text), openTerminalDeck(droneId),
 * useHud(s => s.activeDroneId), reticle.level (mic amplitude 0-1),
 * setHud({ listening }) and setHud({ gate: "action name" }).
 * From ./lib/link: submitCommand(text?).
 */
import { Pending } from "./components/Panel";
import { GatePanel } from "./gate";

export const DroneSlot = () => <Pending>Drone terminals are not installed in this build.</Pending>;
export const TerminalDeckSlot = () => <Pending>Drone terminals are not installed in this build.</Pending>;
export const VoiceSlot = () => <Pending>Voice is not installed in this build. Type a command below.</Pending>;
export const GateSlot = GatePanel;
