/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

describe("save functions", () => {
  test("ensure creates one complete save and is idempotent", async () => {
    const t = convexTest(schema, modules);

    const firstId = await t.mutation(api.saves.ensure, { playerKey: "player-one" });
    const secondId = await t.mutation(api.saves.ensure, { playerKey: "player-one" });
    const save = await t.query(api.saves.load, { playerKey: "player-one" });

    expect(secondId).toBe(firstId);
    expect(save).toMatchObject({
      _id: firstId,
      playerKey: "player-one",
      schemaVersion: 1,
      revision: 0,
      day: 1,
      stamina: 10,
      coins: 24,
      player: { x: 384, y: 320, facing: "down" },
      inventory: [{ itemId: "mistleaf_seed", quantity: 3 }],
      beaconRelit: false,
    });
    expect(save?.plots).toHaveLength(12);
  });

  test("load returns null for a missing save", async () => {
    const t = convexTest(schema, modules);

    await expect(t.query(api.saves.load, { playerKey: "missing-player" })).resolves.toBeNull();
  });

  test("updatePosition clamps coordinates and advances the revision", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.saves.ensure, { playerKey: "moving-player" });

    await expect(
      t.mutation(api.saves.updatePosition, {
        playerKey: "moving-player",
        x: -100,
        y: 9_999,
        facing: "left",
      }),
    ).resolves.toBeNull();

    const save = await t.query(api.saves.load, { playerKey: "moving-player" });
    expect(save?.player).toEqual({ x: 48, y: 848, facing: "left" });
    expect(save?.revision).toBe(1);

    await t.mutation(api.saves.updatePosition, {
      playerKey: "moving-player",
      x: 100.4,
      y: 200.6,
      facing: "down",
    });
    const roundedSave = await t.query(api.saves.load, { playerKey: "moving-player" });
    expect(roundedSave?.player).toEqual({ x: 100, y: 201, facing: "down" });
    expect(roundedSave?.revision).toBe(2);
  });

  test("updatePosition rejects missing saves and non-finite coordinates", async () => {
    const t = convexTest(schema, modules);

    await expect(
      t.mutation(api.saves.updatePosition, {
        playerKey: "missing-player",
        x: 100,
        y: 100,
        facing: "up",
      }),
    ).rejects.toThrow(/Save not found/);

    await t.mutation(api.saves.ensure, { playerKey: "invalid-position-player" });
    await expect(
      t.mutation(api.saves.updatePosition, {
        playerKey: "invalid-position-player",
        x: Number.NaN,
        y: 100,
        facing: "up",
      }),
    ).rejects.toThrow(/Position must be finite/);
  });

  test.each(["", "   ", "x".repeat(129)])(
    "all functions reject an invalid player key",
    async (playerKey) => {
      const t = convexTest(schema, modules);

      await expect(t.query(api.saves.load, { playerKey })).rejects.toThrow(/Invalid player key/);
      await expect(t.mutation(api.saves.ensure, { playerKey })).rejects.toThrow(
        /Invalid player key/,
      );
      await expect(
        t.mutation(api.saves.updatePosition, {
          playerKey,
          x: 100,
          y: 100,
          facing: "right",
        }),
      ).rejects.toThrow(/Invalid player key/);
    },
  );

  test("a different capability key cannot read or update another save", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(api.saves.ensure, { playerKey: "owner-capability" });

    await expect(t.query(api.saves.load, { playerKey: "other-capability" })).resolves.toBeNull();
    await expect(
      t.mutation(api.saves.updatePosition, {
        playerKey: "other-capability",
        x: 100,
        y: 100,
        facing: "right",
      }),
    ).rejects.toThrow(/Save not found/);

    const ownerSave = await t.query(api.saves.load, { playerKey: "owner-capability" });
    expect(ownerSave?.player).toEqual({ x: 384, y: 320, facing: "down" });
  });
});
