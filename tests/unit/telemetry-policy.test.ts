import { expect, it } from "vitest";
import { assertSafeTelemetryEnvironment } from "../../functions/src/ai/telemetry-policy";
it("preserves supported W3C and exporter configurations and rejects unsafe opt-ins", () => {
  for (const env of [
    {},
    { OTEL_PROPAGATORS: "tracecontext,baggage", OTEL_METRICS_EXPORTER: "otlp" },
    { OTEL_METRICS_EXPORTER: "none" },
  ])
    expect(() => assertSafeTelemetryEnvironment(env)).not.toThrow();
  for (const env of [
    { OTEL_PROPAGATORS: "jaeger" },
    { OTEL_PROPAGATORS: "tracecontext,jaeger" },
    { OTEL_METRICS_EXPORTER: "otlp,prometheus" },
    {
      NODE_OPTIONS:
        "--require @opentelemetry/auto-instrumentations-node/register",
    },
  ])
    expect(() => assertSafeTelemetryEnvironment(env)).toThrow();
});
