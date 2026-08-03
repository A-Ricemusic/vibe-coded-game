// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NearbyWorldInteraction } from "../../world";
import { worldEvents, type MobileWorldInput } from "../world/worldEvents";
import { MobileWorldControls } from "./MobileWorldControls";
import { WayfinderMap } from "./WayfinderMap";
import { WorldPrompt } from "./WorldPrompt";
import { releaseMobileInput } from "./worldUi";

const FISHING_INTERACTION: NearbyWorldInteraction = {
  id: "terrace_pond_dock",
  label: "Terrace Pond",
  kind: "fishing",
  x: 952,
  y: 590,
  distance: 24,
  dockId: "terrace_pond_dock",
  habitatId: "terrace_pond",
  locked: false,
};
const TERRACE_AND_REEDWAKE = ["mosslight_terrace", "reedwake_crossing"] as const;
const LOCKED_GLASSWAY: NearbyWorldInteraction = {
  ...FISHING_INTERACTION,
  id: "glassway",
  label: "Glassway · locked",
  locked: true,
};

describe("living world React controls", () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", {
      configurable: true,
      value: vi.fn(),
    });
    releaseMobileInput();
  });

  afterEach(() => {
    cleanup();
    releaseMobileInput();
  });

  it("presents current, open, and locked regions without offering teleportation", () => {
    render(
      <WayfinderMap
        currentAreaId="reedwake_crossing"
        onClose={vi.fn()}
        open
        unlockedAreaIds={TERRACE_AND_REEDWAKE}
      />,
    );

    expect(screen.getByRole("dialog", { name: /wayfinder map/i })).toBeTruthy();
    expect(screen.getByText(/speak with olo/i)).toBeTruthy();
    expect(
      document.querySelector<HTMLElement>('[data-area-id="reedwake_crossing"]')?.dataset.areaState,
    ).toBe("current");
    expect(
      document.querySelector<HTMLElement>('[data-area-id="mosslight_terrace"]')?.dataset.areaState,
    ).toBe("unlocked");
    expect(
      document.querySelector<HTMLElement>('[data-area-id="siltglass_conservatory"]')?.dataset
        .areaState,
    ).toBe("locked");
    expect(screen.queryByRole("button", { name: /travel to/i })).toBeNull();
  });

  it("traps map focus, closes with Escape, restores focus, and reports visibility", () => {
    const visibility: boolean[] = [];
    const onVisibility = (open: boolean) => visibility.push(open);
    const onClose = vi.fn();
    worldEvents.on("mapVisibilityChanged", onVisibility);
    const trigger = document.createElement("button");
    trigger.textContent = "Map trigger";
    document.body.append(trigger);
    trigger.focus();

    const view = render(
      <WayfinderMap
        currentAreaId="mosslight_terrace"
        onClose={onClose}
        open
        unlockedAreaIds={TERRACE_AND_REEDWAKE}
      />,
    );
    const close = screen.getByRole("button", { name: /close/i });
    expect(document.activeElement).toBe(close);
    expect(visibility).toEqual([true]);

    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();

    view.unmount();
    expect(visibility).toEqual([true, false]);
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
    worldEvents.off("mapVisibilityChanged", onVisibility);
  });

  it("emits held directional axes and edge-triggered Interact/Map actions", async () => {
    const inputs: MobileWorldInput[] = [];
    const onInput = (input: MobileWorldInput) => inputs.push(input);
    worldEvents.on("mobileInput", onInput);
    render(<MobileWorldControls disabled={false} />);

    fireEvent.pointerDown(screen.getByRole("button", { name: /move up/i }), { pointerId: 7 });
    expect(inputs.at(-1)).toMatchObject({ horizontal: 0, vertical: -1 });
    fireEvent.pointerUp(screen.getByRole("button", { name: /move up/i }), { pointerId: 7 });
    expect(inputs.at(-1)).toMatchObject({ horizontal: 0, vertical: 0 });

    fireEvent.click(screen.getByRole("button", { name: "Interact" }));
    expect(inputs.some((input) => input.interactPressed)).toBe(true);
    await act(async () => undefined);
    expect(inputs.at(-1)?.interactPressed).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    expect(inputs.some((input) => input.mapPressed)).toBe(true);
    await act(async () => undefined);
    expect(inputs.at(-1)?.mapPressed).toBe(false);
    worldEvents.off("mobileInput", onInput);
  });

  it("uses the shared action path for context prompts and protects locked interactions", async () => {
    const inputs: MobileWorldInput[] = [];
    const onInput = (input: MobileWorldInput) => inputs.push(input);
    worldEvents.on("mobileInput", onInput);
    const view = render(<WorldPrompt interaction={FISHING_INTERACTION} busy={false} />);

    expect(screen.getByText("Terrace Pond")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /interact/i }));
    expect(inputs.some((input) => input.interactPressed)).toBe(true);
    await act(async () => undefined);

    view.rerender(<WorldPrompt busy={false} interaction={LOCKED_GLASSWAY} />);
    expect(screen.getByRole("button", { name: "Locked" }).hasAttribute("disabled")).toBe(true);
    worldEvents.off("mobileInput", onInput);
  });

  it("releases held input when controls become disabled", () => {
    const inputs: MobileWorldInput[] = [];
    const onInput = (input: MobileWorldInput) => inputs.push(input);
    worldEvents.on("mobileInput", onInput);
    const view = render(<MobileWorldControls disabled={false} />);
    fireEvent.pointerDown(screen.getByRole("button", { name: /move right/i }), { pointerId: 2 });
    expect(inputs.at(-1)?.horizontal).toBe(1);

    view.rerender(<MobileWorldControls disabled />);
    expect(inputs.at(-1)).toMatchObject({ horizontal: 0, vertical: 0 });
    worldEvents.off("mobileInput", onInput);
  });
});
