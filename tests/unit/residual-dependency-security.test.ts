import { it, expect } from "vitest";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const manifest = fileURLToPath(
  new URL("../../functions/package.json", import.meta.url),
);
const require = createRequire(manifest);
const {
  ROOT_CONTEXT,
  propagation,
  defaultTextMapGetter,
  defaultTextMapSetter,
  trace,
} = require("@opentelemetry/api");
const {
  W3CBaggagePropagator,
  W3CTraceContextPropagator,
} = require("@opentelemetry/core");
const baggage = new W3CBaggagePropagator();
const extract = (header: string | string[]) =>
  propagation.getBaggage(
    baggage.extract(ROOT_CONTEXT, { baggage: header }, defaultTextMapGetter),
  );

it("preserves valid baggage metadata and W3C trace identity", () => {
  const context = baggage.extract(
    ROOT_CONTEXT,
    { baggage: "tenant=synthetic;flag" },
    defaultTextMapGetter,
  );
  const carrier: Record<string, string> = {};
  baggage.inject(context, carrier, defaultTextMapSetter);
  expect(carrier.baggage).toBe("tenant=synthetic;flag");
  const tc = new W3CTraceContextPropagator();
  const traced = tc.extract(
    context,
    { traceparent: "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01" },
    defaultTextMapGetter,
  );
  expect(trace.getSpanContext(traced)?.traceId).toBe(
    "0123456789abcdef0123456789abcdef",
  );
});

it("bounds baggage entry count, individual size and total bytes across headers", () => {
  expect(
    extract(
      Array.from({ length: 500 }, (_, i) => `k${i}=v`).join(","),
    ).getAllEntries(),
  ).toHaveLength(180);
  expect(
    extract(`large=${"x".repeat(1000000)},safe=ok`).getAllEntries(),
  ).toEqual([["safe", { value: "ok" }]]);
  const entries = extract([
    `a=${"x".repeat(4000)}`,
    `b=${"x".repeat(4000)}`,
    `c=${"x".repeat(4000)}`,
  ]).getAllEntries();
  expect(entries.map(([key]: [string]) => key)).toEqual(["a", "b"]);
});

it("ignores malformed baggage safely and preserves later valid input", () => {
  expect(() => extract("bad=%ZZ,=missing,noequals,safe=ok")).not.toThrow();
  expect(extract("bad=%ZZ,=missing,noequals,safe=ok").getEntry("safe")).toEqual(
    { value: "ok" },
  );
});

it("renders KaTeX math and refuses inherited trust and malicious resources", () => {
  const katex = require("katex");
  expect(katex.renderToString("x^2 + 1")).toContain("katex");
  const options = Object.create({ trust: true });
  const result = katex.renderToString(
    String.raw`\href{javascript:alert(1)}{click}`,
    options,
  );
  expect(result).not.toContain("href=");
  expect(
    katex.renderToString(
      String.raw`\includegraphics{https://invalid.example/synthetic.png}`,
      options,
    ),
  ).not.toContain("<img");
  expect(() => katex.renderToString(String.raw`\notARealCommand`)).toThrow();
});

it("a failed or hanging trace exporter has bounded flush/shutdown", async () => {
  const {
    BatchSpanProcessor,
    BasicTracerProvider,
  } = require("@opentelemetry/sdk-trace-base");
  for (const hangs of [false, true]) {
    let calls = 0;
    const processor = new BatchSpanProcessor(
      {
        export: (
          _spans: unknown,
          done: (result: { code: number; error: Error }) => void,
        ) => {
          calls++;
          if (!hangs)
            done({ code: 1, error: new Error("synthetic exporter failure") });
        },
        shutdown: async () => {},
      },
      { exportTimeoutMillis: 25, scheduledDelayMillis: 10000 },
    );
    const provider = new BasicTracerProvider({ spanProcessors: [processor] });
    provider.getTracer("regression").startSpan("synthetic").end();
    await expect(processor.forceFlush()).rejects.toThrow();
    expect(calls).toBe(1);
    await provider.shutdown();
  }
});
