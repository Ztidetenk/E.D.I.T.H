/**
 * Places for panels built in other folders. Swap a body here for the real
 * component; the HUD layout around it does not need to change.
 *
 *   DroneSlot         left rail     -> src/drones DronePanel
 *   ProtocolSlot      left rail     -> src/protocols ProtocolPanel
 *   DirectivesSlot    left rail     -> src/directives DirectivesPanel
 *   ScheduleSlot      left rail     -> src/directives SchedulePanel
 *   TerminalDeckSlot  drawer        -> src/drones TerminalDeck
 *   VoiceSlot         right rail    -> src/voice VoicePanel
 *   MicSlot           command dock  -> src/voice MicButton
 *   VoiceNoticeSlot   above the dock -> src/voice VoiceNotice
 *   VoiceProvider     whole HUD     -> shares one voice link between those two
 *   GateSlot          center stage  -> the crimson confirmation gate
 *   VisionSlot        behind the HUD -> camera or shared screen
 *   VisionControlSlot center stage  -> scan button and feed status
 *
 * Useful from ./lib/store: setCommand(text), openTerminalDeck(droneId),
 * useHud(s => s.activeDroneId), reticle.level (mic amplitude 0-1),
 * setHud({ listening }) and setHud({ gate: "action name" }).
 * From ./lib/link: submitCommand(text?).
 */
import { DirectivesPanel, SchedulePanel } from "./directives";
import { DronePanel, TerminalDeck } from "./drones";
import { GatePanel } from "./gate";
import { ProtocolPanel } from "./protocols";
import { VisionCanvas, VisionControls } from "./vision";
import { MicButton, VoiceNotice, VoicePanel } from "./voice";

export const DroneSlot = DronePanel;
export const ProtocolSlot = ProtocolPanel;
export const DirectivesSlot = DirectivesPanel;
export const ScheduleSlot = SchedulePanel;
export const TerminalDeckSlot = TerminalDeck;
export const VoiceSlot = VoicePanel;
export const MicSlot = MicButton;
export const VoiceNoticeSlot = VoiceNotice;
export { VoiceProvider } from "./voice";
export const GateSlot = GatePanel;
export const VisionSlot = VisionCanvas;
export const VisionControlSlot = VisionControls;
