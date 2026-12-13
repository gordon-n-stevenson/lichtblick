// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { compare, Time } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";

import { CachingIterableSource } from "./CachingIterableSource";
import { DeserializingIterableSource } from "./DeserializingIterableSource";
import {
  ISerializedIterableSource,
  Initialization,
  IteratorResult,
  MessageIteratorArgs,
} from "./IIterableSource";

const enc = new TextEncoder();

class JsonSource implements ISerializedIterableSource {
  public readonly sourceType = "serialized";
  public reads = 0;
  public async initialize(): Promise<Initialization> {
    return {
      start: { sec: 0, nsec: 0 },
      end: { sec: 10, nsec: 0 },
      topics: [
        { name: "foo", schemaName: "t", messageEncoding: "json" },
        { name: "bar", schemaName: "t", messageEncoding: "json" },
      ],
      topicStats: new Map(),
      profile: undefined,
      alerts: [],
      datatypes: new Map(),
      publishersByTopic: new Map(),
    };
  }
  public async *messageIterator(
    args: MessageIteratorArgs,
  ): AsyncIterableIterator<Readonly<IteratorResult<Uint8Array>>> {
    this.reads++;
    for (let i = 0; i <= 100; i++) {
      const t: Time = { sec: Math.floor(i / 10), nsec: (i % 10) * 1e8 };
      if (args.start && compare(t, args.start) < 0) {
        continue;
      }
      for (const topic of ["foo", "bar"]) {
        if (!args.topics.has(topic)) {
          continue;
        }
        const message = enc.encode(JSON.stringify({ i }));
        yield {
          type: "message-event",
          msgEvent: { topic, receiveTime: t, message, sizeInBytes: message.byteLength, schemaName: "t" },
        };
      }
    }
  }
  public async getBackfillMessages(): Promise<MessageEvent<Uint8Array>[]> {
    return [];
  }
}

const sel = (...topics: string[]) => new Map(topics.map((t) => [t, { topic: t }]));

async function pass(src: DeserializingIterableSource, topics: string[]) {
  const r = { foo: 0, bar: 0, alerts: 0, alertText: "" };
  for await (const it of src.messageIterator({ topics: sel(...topics), consumptionType: "partial" })) {
    if (it.type === "message-event") {
      r[it.msgEvent.topic as "foo" | "bar"]++;
    } else if (it.type === "alert") {
      r.alerts++;
      r.alertText = it.alert.message;
    }
  }
  return r;
}

describe("CachingIterableSource topic changes through DeserializingIterableSource", () => {
  beforeEach(() => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });
  it("does not yield unsubscribed topics after a topic is removed", async () => {
    const raw = new JsonSource();
    const src = new DeserializingIterableSource(new CachingIterableSource(raw));
    await src.initialize();
    await pass(src, ["foo", "bar"]);
    const r = await pass(src, ["foo"]);
    expect(r).toEqual({ foo: 101, bar: 0, alerts: 0, alertText: "" });
  });
  it("yields a newly added topic over a range that was already cached", async () => {
    const raw = new JsonSource();
    const src = new DeserializingIterableSource(new CachingIterableSource(raw));
    await src.initialize();
    await pass(src, ["foo"]);
    const r = await pass(src, ["foo", "bar"]);
    expect(r).toEqual({ foo: 101, bar: 101, alerts: 0, alertText: "" });
  });
});
