import { useEffect, useRef } from "react";
import type { GamepadActions, GamepadSnapshot } from "./runtime";
import { readGamepadActions, TimerBudget } from "./runtime";

export function usePausableTimeout(
  callback: () => void,
  durationMs: number,
  enabled: boolean,
  paused: boolean,
  timerKey: string,
) {
  const callbackRef = useRef(callback);
  const timerRef = useRef<{ key: string; budget: TimerBudget } | null>(null);
  callbackRef.current = callback;

  if (timerRef.current?.key !== timerKey) {
    timerRef.current = { key: timerKey, budget: new TimerBudget(durationMs) };
  }

  useEffect(() => {
    const entry = timerRef.current;
    if (!entry || entry.key !== timerKey || !enabled) return;
    if (paused) {
      entry.budget.pause(performance.now());
      return;
    }

    const remainingMs = entry.budget.resume(performance.now());
    const timeout = window.setTimeout(() => {
      entry.budget.expire();
      callbackRef.current();
    }, remainingMs);
    return () => {
      window.clearTimeout(timeout);
      entry.budget.pause(performance.now());
    };
  }, [enabled, paused, timerKey]);
}

function snapshotGamepad(gamepad: Gamepad): GamepadSnapshot {
  return {
    axes: [...gamepad.axes],
    buttons: gamepad.buttons.map((button) => button.pressed),
  };
}

export function useFishingGamepad(enabled: boolean, onActions: (actions: GamepadActions) => void) {
  const actionsRef = useRef(onActions);
  const previousRef = useRef<GamepadSnapshot | null>(null);
  actionsRef.current = onActions;

  useEffect(() => {
    if (!enabled || typeof navigator.getGamepads !== "function") return;
    let frame = 0;
    let stopped = false;
    let lastSteerAt = 0;
    const poll = (now: number) => {
      if (stopped) return;
      const gamepad = [...navigator.getGamepads()].find(
        (candidate): candidate is Gamepad => candidate !== null,
      );
      if (gamepad) {
        const current = snapshotGamepad(gamepad);
        const actions = readGamepadActions(current, previousRef.current);
        const steerReady = actions.steer === 0 || now - lastSteerAt >= 150;
        if (actions.steer !== 0 && steerReady) lastSteerAt = now;
        if (
          actions.confirm ||
          actions.cancel ||
          actions.replay ||
          actions.pause ||
          actions.toggleAssist ||
          (actions.steer !== 0 && steerReady)
        ) {
          actionsRef.current({ ...actions, steer: steerReady ? actions.steer : 0 });
        }
        previousRef.current = current;
      }
      frame = window.requestAnimationFrame(poll);
    };
    frame = window.requestAnimationFrame(poll);
    return () => {
      stopped = true;
      window.cancelAnimationFrame(frame);
      previousRef.current = null;
    };
  }, [enabled]);
}

let audioContext: AudioContext | null = null;

export function playFishingTone(frequency: number, durationMs = 100) {
  if (typeof AudioContext === "undefined") return;
  audioContext ??= new AudioContext();
  if (audioContext.state === "suspended") void audioContext.resume().catch(() => undefined);
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  const now = audioContext.currentTime;
  oscillator.frequency.value = frequency;
  oscillator.type = "sine";
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.08, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1_000);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + durationMs / 1_000 + 0.02);
}
