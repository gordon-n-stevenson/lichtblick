/** @jest-environment jsdom */

// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import FakePlayer from "@lichtblick/suite-base/components/MessagePipeline/FakePlayer";
import MockUserScriptPlayerWorker from "@lichtblick/suite-base/players/UserScriptPlayer/MockUserScriptPlayerWorker";
import { PlayerStateActiveData } from "@lichtblick/suite-base/players/types";
import { DEFAULT_STUDIO_SCRIPT_PREFIX } from "@lichtblick/suite-base/util/constants";

import UserScriptPlayer from ".";

const OUT_TOPIC = `${DEFAULT_STUDIO_SCRIPT_PREFIX}1`;

const okCode = `
  export const inputs = ["/np_input"];
  export const output = "${OUT_TOPIC}";
  export default (message: { message: { payload: string } }): { value: string } => {
    return { value: message.message.payload };
  };
`;

const registerErrorCode = `
  export const inputs = ["/np_input"];
  export const output = "${OUT_TOPIC}";
  throw "";
  export default (messages: any): { num: number } => {
    return { num: 42 };
  };
`;

const userScriptActions = {
  setUserScriptDiagnostics: jest.fn(),
  addUserScriptLogs: jest.fn(),
  setUserScriptRosLib: jest.fn(),
  setUserScriptTypesLib: jest.fn(),
};

function frame(index: number, perFrame: number): PlayerStateActiveData {
  const messages = Array.from({ length: perFrame }, (_, j) => ({
    topic: "/np_input",
    receiveTime: { sec: index, nsec: j + 1 },
    message: { payload: `${index}.${j}` },
    schemaName: "foo",
    sizeInBytes: 0,
  }));
  return {
    startTime: { sec: 0, nsec: 0 },
    endTime: { sec: 100, nsec: 0 },
    isPlaying: true,
    speed: 1,
    lastSeekTime: 0,
    totalBytesReceived: 0,
    messages,
    currentTime: messages[messages.length - 1]!.receiveTime,
    topics: [{ name: "/np_input", schemaName: "std_msgs/Header" }],
    topicStats: new Map(),
    datatypes: new Map(
      Object.entries({ foo: { definitions: [] }, "std_msgs/Header": { definitions: [] } }),
    ),
  };
}

async function runFrames(
  code: string,
  frames: number,
  perFrame: number,
): Promise<{ workers: number; outputs: string[] }> {
  let workers = 0;
  const originalCreate = UserScriptPlayer.CreateRuntimeWorker;
  // @ts-expect-error MockUserScriptPlayerWorker is not a fully valid SharedWorker
  UserScriptPlayer.CreateRuntimeWorker = () => {
    workers++;
    return new MockUserScriptPlayerWorker();
  };
  const originalCreateTransform = UserScriptPlayer.CreateTransformWorker;
  // @ts-expect-error MockUserScriptPlayerWorker is not a fully valid SharedWorker
  UserScriptPlayer.CreateTransformWorker = () => new MockUserScriptPlayerWorker();
  try {
    const fakePlayer = new FakePlayer();
    const player = new UserScriptPlayer(fakePlayer, userScriptActions);
    player.setSubscriptions([{ topic: OUT_TOPIC }]);
    await player.setUserScripts({ nodeId: { name: OUT_TOPIC, sourceCode: code } });
    const outputs: string[] = [];
    let resolveEmit: (() => void) | undefined;
    player.setListener(async (state) => {
      for (const msg of state.activeData?.messages ?? []) {
        if (msg.topic === OUT_TOPIC) {
          outputs.push((msg.message as { value: string }).value);
        }
      }
      resolveEmit?.();
    });
    const emitFrame = async (activeData: PlayerStateActiveData) => {
      const emitted = new Promise<void>((resolve) => {
        resolveEmit = resolve;
      });
      await fakePlayer.emit({ activeData });
      await emitted;
    };
    for (let i = 0; i < frames; i++) {
      await emitFrame(frame(i, perFrame));
    }
    return { workers, outputs };
  } finally {
    UserScriptPlayer.CreateRuntimeWorker = originalCreate;
    UserScriptPlayer.CreateTransformWorker = originalCreateTransform;
  }
}

describe("UserScriptPlayer runtime workers", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("reuses one runtime worker when a script fails to register", async () => {
    const { workers } = await runFrames(registerErrorCode, 20, 1);
    expect(workers).toBe(1);
  });

  it("keeps output order for a healthy script", async () => {
    const { outputs } = await runFrames(okCode, 5, 50);
    expect(outputs).toEqual(
      Array.from({ length: 250 }, (_, i) => `${Math.floor(i / 50)}.${i % 50}`),
    );
  });
});
