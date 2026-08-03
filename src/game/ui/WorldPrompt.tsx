import { useCallback } from "react";
import type { NearbyWorldInteraction } from "../../world";
import { pulseMobileAction } from "./worldUi";

type WorldPromptProps = {
  readonly interaction: NearbyWorldInteraction | null;
  readonly busy: boolean;
};

const KIND_LABELS: Readonly<Record<NearbyWorldInteraction["kind"], string>> = {
  travel: "Follow path",
  fishing: "Listen",
  npc: "Speak",
  inspect: "Inspect",
  sit: "Rest",
};

export function WorldPrompt({ interaction, busy }: WorldPromptProps) {
  const interact = useCallback(() => pulseMobileAction("interact"), []);
  if (!interaction) return null;

  return (
    <section
      className={`world-prompt ${interaction.locked ? "locked" : ""}`}
      aria-label="Nearby world interaction"
      aria-live="polite"
      data-interaction-kind={interaction.kind}
      data-interaction-id={interaction.id}
    >
      <div>
        <span>{KIND_LABELS[interaction.kind]}</span>
        <strong>{interaction.label}</strong>
      </div>
      <button disabled={busy || interaction.locked} onClick={interact} type="button">
        {interaction.locked ? "Locked" : busy ? "Please wait…" : "Interact · E"}
      </button>
    </section>
  );
}
