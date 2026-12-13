/** @jest-environment jsdom */

// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { act, render, waitFor } from "@testing-library/react";
import { Profiler } from "react";

import { Topic } from "@lichtblick/suite";
import { BuiltinPanelExtensionContext } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { useAnalytics } from "@lichtblick/suite-base/context/AnalyticsContext";
import MessageEventBuilder from "@lichtblick/suite-base/testing/builders/MessageEventBuilder";

import { Renderer } from "./Renderer";
import { ThreeDeeRender } from "./ThreeDeeRender";

jest.mock("./ModelCache", () => ({
  ModelCache: jest.fn(),
}));

jest.mock("./SceneExtensionConfig", () => ({
  DEFAULT_SCENE_EXTENSION_CONFIG: {},
}));

jest.mock("@lichtblick/suite-base/context/AnalyticsContext", () => ({
  useAnalytics: jest.fn(),
}));

const createMockRenderer = (overrides?: Record<string, any>) => {
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  const defaultRenderer = {
    dispose: jest.fn(),
    config: {},
    setTopics: jest.fn(),
    setParameters: jest.fn(),
    setCurrentTime: jest.fn(),
    handleSeek: jest.fn(),
    setColorScheme: jest.fn(),
    handleAllFramesMessages: jest.fn(),
    addMessageEvent: jest.fn(),
    setCameraState: jest.fn(),
    getCameraState: jest.fn().mockReturnValue(undefined),
    animationFrame: jest.fn(),
    addListener: jest.fn((event: string, listener: (...args: any[]) => void) => {
      if (!listeners.has(event)) {
        listeners.set(event, new Set());
      }
      listeners.get(event)!.add(listener);
    }),
    removeListener: jest.fn((event: string, listener: (...args: any[]) => void) => {
      listeners.get(event)?.delete(listener);
    }),
    emit: (event: string, ...args: unknown[]) => {
      listeners.get(event)?.forEach((listener) => {
        listener(...args);
      });
    },
    topicSubscriptions: new Map(),
    schemaSubscriptions: new Map(),
    settings: {
      handleAction: jest.fn(),
      tree: jest.fn().mockReturnValue({}),
      errors: {
        on: jest.fn(),
        off: jest.fn(),
      },
    },
    getDropStatus: jest.fn(),
    handleDrop: jest.fn(),
    setAnalytics: jest.fn(),
    setCustomCameraModels: jest.fn(),
    setCameraSyncError: jest.fn(),
    followFrameId: "base_link",
    ros: false,
    currentTime: undefined,
    measurementTool: {
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      startMeasuring: jest.fn(),
      stopMeasuring: jest.fn(),
    },
    publishClickTool: {
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      start: jest.fn(),
      stop: jest.fn(),
      setPublishClickType: jest.fn(),
      publishClickType: "point",
    },
    settleVideoDecodes: jest.fn().mockResolvedValue(undefined),
  };

  return { ...defaultRenderer, ...overrides };
};

jest.mock("./Renderer", () => ({
  Renderer: jest.fn().mockImplementation(() => createMockRenderer()),
}));

jest.mock("@lichtblick/suite-base/theme/ThemeProvider", () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

jest.mock("./RendererOverlay", () => ({
  RendererOverlay: () => <div data-testid="renderer-overlay">Renderer Overlay</div>,
}));

const createMockContext = (
  overrides: Partial<BuiltinPanelExtensionContext> = {},
): BuiltinPanelExtensionContext => {
  return {
    initialState: {},
    saveState: jest.fn(),
    watch: jest.fn(),
    onRender: undefined,
    subscribe: jest.fn(),
    unsubscribeAll: jest.fn(),
    updatePanelSettingsEditor: jest.fn(),
    setDefaultPanelTitle: jest.fn(),
    unstable_fetchAsset: jest.fn(),
    unstable_setMessagePathDropConfig: jest.fn(),
    unstable_subscribeMessageRange: jest.fn(),
    unstable_setAlert: jest.fn(),
    dataSourceProfile: "ros1",
    layout: {
      addPanel: jest.fn(),
    },
    setVariable: jest.fn(),
    setSharedPanelState: jest.fn(),
    advertise: jest.fn(),
    unadvertise: jest.fn(),
    publish: jest.fn(),
    subscribeAppSettings: jest.fn(),
    ...overrides,
  } as BuiltinPanelExtensionContext;
};

describe("ThreeDeeRender frame barrier", () => {
  beforeEach(() => {
    (useAnalytics as jest.Mock).mockReturnValue({ logEvent: jest.fn() });
    HTMLCanvasElement.prototype.getContext = jest.fn().mockReturnValue({
      canvas: document.createElement("canvas"),
      drawArrays: jest.fn(),
      clearColor: jest.fn(),
      clear: jest.fn(),
      viewport: jest.fn(),
    });
  });

  async function drive() {
    const context = createMockContext();
    let commits = 0;
    render(
      <Profiler
        id="3d"
        onRender={() => {
          commits++;
        }}
      >
        <ThreeDeeRender
          context={context}
          interfaceMode="3d"
          testOptions={{}}
          customCameraModels={new Map()}
        />
      </Profiler>,
    );
    await waitFor(() => {
      expect(context.onRender).toBeDefined();
    });
    await waitFor(() => {
      expect(jest.mocked(Renderer).mock.results.length).toBeGreaterThan(0);
    });
    const renderer = jest.mocked(Renderer).mock.results.at(-1)!.value;
    const log: string[] = [];
    renderer.animationFrame.mockImplementation(() => log.push("frame"));
    const topics: Topic[] = [{ name: "/markers", schemaName: "visualization_msgs/MarkerArray" }];
    const parameters = new Map();
    const appSettings = new Map();
    const tick = async (i: number) => {
      await act(async () => {
        context.onRender!(
          {
            topics,
            colorScheme: "dark",
            parameters,
            appSettings,
            sharedPanelState: undefined,
            currentTime: { sec: i, nsec: 0 },
            currentFrame: [
              MessageEventBuilder.messageEvent({
                topic: "/markers",
                schemaName: "visualization_msgs/MarkerArray",
                receiveTime: { sec: i, nsec: 0 },
              }),
            ],
          } as never,
          () => log.push("done"),
        );
      });
    };
    for (let i = 0; i < 3; i++) {
      await tick(i);
    }
    log.length = 0;
    commits = 0;
    const TICKS = 50;
    for (let i = 3; i < 3 + TICKS; i++) {
      await tick(i);
    }
    return { commitsPerTick: commits / TICKS, log };
  }

  it("renders each frame before releasing the frame barrier, in one commit per tick", async () => {
    const { commitsPerTick, log } = await drive();
    expect(log).toEqual(Array.from({ length: 50 }, () => ["frame", "done"]).flat());
    expect(commitsPerTick).toBe(1);
  });
});
