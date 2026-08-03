import { useEffect, useRef } from "react";
import { PLAYABLE_AREA_IDS, WORLD_AREA_REGISTRY, type PlayableAreaId } from "../../world";
import { worldEvents } from "../world/worldEvents";

type WayfinderMapProps = {
  readonly currentAreaId: PlayableAreaId;
  readonly open: boolean;
  readonly unlockedAreaIds: readonly PlayableAreaId[];
  readonly onClose: () => void;
};

const ROUTE_GUIDANCE: Readonly<Record<PlayableAreaId, string>> = {
  mosslight_terrace: "The east Reedgate leads to Reedwake Crossing.",
  reedwake_crossing:
    "The west post returns to Mosslight Terrace. Speak with Olo, then tune the north Glassway.",
  siltglass_conservatory: "The south Glassway returns to Reedwake Crossing.",
};

export function WayfinderMap({ currentAreaId, open, unlockedAreaIds, onClose }: WayfinderMapProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    worldEvents.emit("mapVisibilityChanged", true);
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const closeButton = dialog?.querySelector<HTMLButtonElement>("[data-map-close]");
    closeButton?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>("button:not(:disabled)")];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      worldEvents.emit("mapVisibilityChanged", false);
      previousFocusRef.current?.focus();
    };
  }, [onClose, open]);

  if (!open) return null;

  const unlocked = new Set(unlockedAreaIds);
  return (
    <section
      aria-label="Wayfinder map"
      aria-modal="true"
      className="wayfinder-backdrop"
      data-current-area={currentAreaId}
      ref={dialogRef}
      role="dialog"
    >
      <div className="wayfinder-panel">
        <div className="wayfinder-heading">
          <div>
            <p className="eyebrow">Trail map</p>
            <h2>Wayfinder</h2>
          </div>
          <button data-map-close onClick={onClose} type="button">
            Close · Esc
          </button>
        </div>
        <p className="wayfinder-guidance">{ROUTE_GUIDANCE[currentAreaId]}</p>
        <ol className="wayfinder-regions" aria-label="Playable regions">
          {PLAYABLE_AREA_IDS.map((areaId, index) => {
            const isCurrent = areaId === currentAreaId;
            const isUnlocked = unlocked.has(areaId);
            const state = isCurrent ? "current" : isUnlocked ? "unlocked" : "locked";
            const area = WORLD_AREA_REGISTRY[areaId];
            return (
              <li className={state} data-area-id={areaId} data-area-state={state} key={areaId}>
                <span className="wayfinder-index">0{index + 1}</span>
                <div>
                  <strong>{area.displayName}</strong>
                  <small>{area.subtitle}</small>
                </div>
                <span className="wayfinder-state">
                  {isCurrent ? "You are here" : isUnlocked ? "Route open" : "Route sleeping"}
                </span>
              </li>
            );
          })}
        </ol>
        <p className="wayfinder-note">
          Travel through marked paths in the world. The Wayfinder never teleports you past a locked
          route.
        </p>
      </div>
    </section>
  );
}
