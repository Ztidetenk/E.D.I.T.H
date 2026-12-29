import type { GateAllowedMessage } from '@edith/shared/gate';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ServerModule } from '../modules.ts';
import { SKILL_SETTINGS } from '../skills.ts';
import { AllowList, isAskLevel } from './allowList.ts';
import { ClaudeHookBridge, HOOK_PATH } from './claudeHook.ts';
import { ConfirmationGate } from './confirmationGate.ts';

/** One gate for the whole server, so that protocols and drones share the HUD's queue. */
export const gate = new ConfirmationGate();

let bridge: ClaudeHookBridge | null = null;

/** The bridge drones use to launch interactive `claude`. Available once the server is set up. */
export function gateBridge(): ClaudeHookBridge {
  if (!bridge) throw new Error('The confirmation gate is not running.');
  return bridge;
}

export const gateModule: ServerModule = ({ app, hub, brain, config }) => {
  // In the home folder and not the working folder, where Claude may write without asking.
  const allowList = new AllowList(config.allowedFile ?? join(homedir(), '.edith', 'allowed.json'));
  gate.asks = (kind) => allowList.asks(kind);
  const active = new ClaudeHookBridge(gate, () => `http://127.0.0.1:${config.port}`, allowList);
  bridge = active;

  // Claude calls this, not the HUD, so it carries its own secret for each launch.
  app.post(HOOK_PATH, active.handle);

  brain.extendLaunch(({ cliVersion }) => {
    const launch = active.launch('HUD', cliVersion, { answerPermissions: true, settings: SKILL_SETTINGS });
    return {
      args: launch.args,
      env: launch.env,
      verify: () =>
        launch.isArmed()
          ? null
          : 'Stopped: Claude Code did not load the confirmation gate, so risky commands could have run without asking.',
      onExit: launch.dispose,
    };
  });

  const unsubscribe = gate.subscribe((message) => hub.broadcast(message));
  const allowed = (): GateAllowedMessage => ({ type: 'gate.allowed', allowed: allowList.list(), ask: allowList.ask });
  allowList.onChange(() => hub.broadcast(allowed()));
  hub.onConnect((client) => {
    client.send(gate.snapshot());
    client.send(allowed());
  });
  hub.handle('gate', (message) => {
    if (message.type === 'gate.forget' && typeof message.id === 'string') {
      allowList.remove(message.id);
      return;
    }
    if (message.type === 'gate.ask' && isAskLevel(message.ask)) {
      allowList.setAsk(message.ask);
      gate.recheck();
      return;
    }
    // An answer can lose a race with a timeout. The HUD already got gate.resolved for that.
    gate.handleMessage(message);
  });

  return () => {
    gate.abortAll();
    gate.asks = () => true;
    unsubscribe();
    active.close();
    if (bridge === active) bridge = null;
  };
};
