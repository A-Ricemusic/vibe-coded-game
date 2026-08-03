export type WorldDirectionalInput = {
  readonly horizontal: number;
  readonly vertical: number;
};

export type WorldButtonInput = {
  readonly interactPressed: boolean;
  readonly mapPressed: boolean;
};

export type WorldGamepadSnapshot = {
  readonly axes: readonly number[];
  readonly buttons: readonly boolean[];
};

export function readWorldGamepad(
  current: WorldGamepadSnapshot | null,
  previousButtons: readonly boolean[],
): WorldDirectionalInput & WorldButtonInput {
  if (!current) return { horizontal: 0, vertical: 0, interactPressed: false, mapPressed: false };
  const pressed = (index: number) =>
    current.buttons[index] === true && previousButtons[index] !== true;
  const axisX = current.axes[0] ?? 0;
  const axisY = current.axes[1] ?? 0;
  return {
    horizontal:
      Math.abs(axisX) >= 0.25
        ? axisX
        : Number(Boolean(current.buttons[15])) - Number(Boolean(current.buttons[14])),
    vertical:
      Math.abs(axisY) >= 0.25
        ? axisY
        : Number(Boolean(current.buttons[13])) - Number(Boolean(current.buttons[12])),
    interactPressed: pressed(0),
    mapPressed: pressed(9),
  };
}

export function combineWorldDirection(
  keyboard: WorldDirectionalInput,
  gamepad: WorldDirectionalInput,
  mobile: WorldDirectionalInput,
  locked: boolean,
): WorldDirectionalInput {
  if (locked) return { horizontal: 0, vertical: 0 };
  return {
    horizontal: Math.max(
      -1,
      Math.min(1, keyboard.horizontal + gamepad.horizontal + mobile.horizontal),
    ),
    vertical: Math.max(-1, Math.min(1, keyboard.vertical + gamepad.vertical + mobile.vertical)),
  };
}
