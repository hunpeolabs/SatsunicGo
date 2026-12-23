import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, it } from "vitest";

it("retired model and its vulnerable telemetry dependencies are absent from both lockfiles", () => {
  for (const path of [
    "../../package-lock.json",
    "../../functions/package-lock.json",
  ]) {
    const lock = JSON.parse(
      readFileSync(new URL(path, import.meta.url), "utf8"),
    );
    const names = Object.keys(lock.packages);
    expect(
      names.filter((name) =>
        /\/node_modules\/(?:genkit|@genkit-ai\/|@opentelemetry\/(?:sdk-node|exporter-prometheus|propagator-jaeger))/.test(
          `/${name}`,
        ),
      ),
    ).toEqual([]);
  }
  const require = createRequire(
    new URL("../../functions/package.json", import.meta.url),
  );
  for (const name of ["genkit", "@genkit-ai/google-genai"]) {
    expect(() => require.resolve(name)).toThrow();
  }
});
