/**
 * Places for panels built in other folders. Swap a body here for the real
 * component; the HUD layout around it does not need to change.
 *
 *   DroneSlot         left wing     -> src/drones DronePanel
 *   ProtocolSlot      left wing     -> src/protocols ProtocolPanel
 *   DirectivesSlot    left wing     -> src/directives DirectivesPanel
 *   TerminalDeckSlot  bottom drawer -> src/drones TerminalDeck
 *   VoiceSlot         right wing    -> src/voice VoicePanel
 *   GateSlot          center stage  -> the crimson confirmation gate
 *   VisionSlot        behind the HUD -> camera or shared screen
 *   VisionControlSlot center stage  -> scan button and feed status
 *
 * Useful from ./lib/store: setCommand(text), openTerminalDeck(droneId),
 * useHud(s => s.activeDroneId), reticle.level (mic amplitude 0-1),
 * setHud({ listening }) and setHud({ gate: "action name" }).
 * From ./lib/link: submitCommand(text?).
 */
import { DirectivesPanel } from "./directives";
import { DronePanel, TerminalDeck } from "./drones";
import { GatePanel } from "./gate";
import { ProtocolPanel } from "./protocols";
import { VisionCanvas, VisionControls } from "./vision";
import { VoicePanel } from "./voice";

export const DroneSlot = DronePanel;
export const ProtocolSlot = ProtocolPanel;
export const DirectivesSlot = DirectivesPanel;
export const TerminalDeckSlot = TerminalDeck;
export const VoiceSlot = VoicePanel;
export const GateSlot = GatePanel;
export const VisionSlot = VisionCanvas;
export const VisionControlSlot = VisionControls;
