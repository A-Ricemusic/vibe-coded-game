import { useCallback, useEffect } from "react";
import type { PointerEvent } from "react";
import {
  pulseMobileAction,
  releaseMobileInput,
  setMobileDirection,
  type MobileDirection,
} from "./worldUi";

type MobileWorldControlsProps = {
  readonly disabled: boolean;
};

const DIRECTIONS: readonly {
  readonly direction: MobileDirection;
  readonly label: string;
  readonly glyph: string;
}[] = [
  { direction: "up", label: "Move up", glyph: "↑" },
  { direction: "left", label: "Move left", glyph: "←" },
  { direction: "down", label: "Move down", glyph: "↓" },
  { direction: "right", label: "Move right", glyph: "→" },
];

type DirectionControlProps = (typeof DIRECTIONS)[number] & { readonly disabled: boolean };

function DirectionControl({ direction, label, glyph, disabled }: DirectionControlProps) {
  const press = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      setMobileDirection(direction, true);
    },
    [direction],
  );
  const release = useCallback(() => setMobileDirection(direction, false), [direction]);

  return (
    <button
      aria-label={label}
      className={`world-direction world-direction-${direction}`}
      disabled={disabled}
      onPointerCancel={release}
      onPointerDown={press}
      onPointerUp={release}
      type="button"
    >
      {glyph}
    </button>
  );
}

export function MobileWorldControls({ disabled }: MobileWorldControlsProps) {
  useEffect(() => {
    const release = () => releaseMobileInput();
    window.addEventListener("blur", release);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("blur", release);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      releaseMobileInput();
    };
  }, []);

  useEffect(() => {
    if (disabled) releaseMobileInput();
  }, [disabled]);

  const interact = useCallback(() => pulseMobileAction("interact"), []);
  const map = useCallback(() => pulseMobileAction("map"), []);

  return (
    <nav className="mobile-world-controls" aria-label="World controls">
      <div className="world-dpad" aria-label="Movement pad">
        {DIRECTIONS.map((direction) => (
          <DirectionControl {...direction} disabled={disabled} key={direction.direction} />
        ))}
      </div>
      <div className="world-action-buttons">
        <button
          className="world-action-button"
          disabled={disabled}
          onClick={interact}
          type="button"
        >
          Interact
        </button>
        <button className="world-action-button" disabled={disabled} onClick={map} type="button">
          Map
        </button>
      </div>
    </nav>
  );
}
