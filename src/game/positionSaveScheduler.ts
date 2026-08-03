import type { PlayerPosition } from "./events";

type PositionSaveSchedulerOptions<TPosition> = {
  save: (position: TPosition) => Promise<void> | void;
  onError?: (error: unknown) => void;
  debounceMs?: number;
  maxWaitMs?: number;
};

export function createPositionSaveScheduler<TPosition = PlayerPosition>({
  save,
  onError,
  debounceMs = 500,
  maxWaitMs = 2_000,
}: PositionSaveSchedulerOptions<TPosition>) {
  let latestPosition: TPosition | undefined;
  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let maxWaitTimer: ReturnType<typeof setTimeout> | undefined;
  let inFlightSave: Promise<void> | undefined;

  const clearTimers = () => {
    if (debounceTimer !== undefined) clearTimeout(debounceTimer);
    if (maxWaitTimer !== undefined) clearTimeout(maxWaitTimer);
    debounceTimer = undefined;
    maxWaitTimer = undefined;
  };

  const flush = async (): Promise<void> => {
    clearTimers();
    if (inFlightSave) {
      await inFlightSave;
    }
    if (!latestPosition) return;

    const position = latestPosition;
    latestPosition = undefined;
    inFlightSave = Promise.resolve()
      .then(() => save(position))
      .catch((error: unknown) => {
        onError?.(error);
      })
      .finally(() => {
        inFlightSave = undefined;
      });
    await inFlightSave;

    // A newer position may have reached its timer while this request was in flight.
    if (latestPosition && debounceTimer === undefined && maxWaitTimer === undefined) {
      await flush();
    }
  };

  const push = (position: TPosition) => {
    latestPosition = position;

    if (debounceTimer !== undefined) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => void flush(), debounceMs);
    maxWaitTimer ??= setTimeout(() => void flush(), maxWaitMs);
  };

  return { push, flush };
}
