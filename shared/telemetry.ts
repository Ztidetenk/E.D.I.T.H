/** Broadcast about every two seconds while a HUD is connected. */
export interface TelemetryMessage {
  type: "telemetry";
  /** Percent, 0 to 100. Null means this machine cannot report it, never zero. */
  cpu: number | null;
  gpu: number | null;
  ram: number | null;
  battery: number | null;
  charging: boolean;
  /** Bytes per second on the default network interface. */
  netDown: number | null;
  netUp: number | null;
}
