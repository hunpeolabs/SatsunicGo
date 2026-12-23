// Narrow, guarded local-demo migration. Never connects to a cloud database.
import process from "node:process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import ts from "typescript";
import { createConnection } from "node:net";

// The domain package uses CommonJS for Functions; transpile its current TS source
// in memory so this ESM operator tool never reads stale compiled output.
const domain = ts
  .transpileModule(
    readFileSync(
      new URL("../packages/domain/shipping-rates.ts", import.meta.url),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
    },
  )
  .outputText.replace(
    'from "zod"',
    `from ${JSON.stringify(import.meta.resolve("zod"))}`,
  );
const { storedShippingRateConfigSchema } = await import(
  `data:text/javascript;base64,${Buffer.from(domain).toString("base64")}`
);

const hash = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
function legacyFieldPaths(value, path = "config") {
  if (typeof value === "string")
    return /viet[ _-]?cargo/i.test(value) ? [path] : [];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, item]) =>
    legacyFieldPaths(item, `${path}.${key}`),
  );
}
const paths = ["settings/shippingRates", "shippingRatePublic/current"];
const [mode = "check", expected, backupPath] = process.argv.slice(2);
if (
  process.env.GCLOUD_PROJECT !== "demo-satsunicgo" ||
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:18207"
)
  throw Error("EXPLICIT_SHARED_DEMO_ONLY");
if (
  !["check", "apply", "rollback"].includes(mode) ||
  (mode !== "check" && !/^[a-f0-9]{64}$/.test(expected ?? "")) ||
  (mode === "rollback" && !backupPath)
)
  throw Error(
    "Use check; apply <reviewed-plan-sha256>; rollback <applied-plan-sha256> <backup-file>",
  );

// Fail quickly if the shared emulator is down; never start or reset it here.
await new Promise((resolve, reject) => {
  const socket = createConnection({ host: "127.0.0.1", port: 18207 });
  const done = (error) => {
    socket.destroy();
    error ? reject(error) : resolve();
  };
  socket.setTimeout(1500, () => done(Error("SHARED_EMULATOR_UNAVAILABLE")));
  socket.once("error", () => done(Error("SHARED_EMULATOR_UNAVAILABLE")));
  socket.once("connect", () => done());
});

const app = initializeApp(
  { projectId: "demo-satsunicgo" },
  `shipping-brand-${randomUUID()}`,
);
const db = getFirestore(app);
try {
  const snapshots = await db.getAll(...paths.map((path) => db.doc(path)));
  const plan = snapshots.map((doc) => {
    const data = doc.data();
    const before = data?.config ?? null;
    const after =
      before === null ? null : storedShippingRateConfigSchema.parse(before);
    return {
      path: doc.ref.path,
      exists: doc.exists,
      updateTime: doc.updateTime?.toDate().toISOString() ?? null,
      version: data?.version ?? null,
      before,
      after,
    };
  });
  // Include exact updateTime (nanosecond precision) in the plan fencing hash.
  const fence = snapshots.map((doc) => ({
    path: doc.ref.path,
    updateTime: doc.updateTime
      ? {
          seconds: doc.updateTime.seconds,
          nanoseconds: doc.updateTime.nanoseconds,
        }
      : null,
  }));
  const planHash = hash({ plan, fence });
  let backup = null;
  let rollbackPlan = null;
  if (mode === "apply") {
    if (planHash !== expected)
      throw Error("TARIFF_CHANGED_RECHECK_BEFORE_APPLY");
    backup = `/private/tmp/shipping-brand-backup-${randomUUID()}.json`;
    writeFileSync(backup, JSON.stringify({ plan, fence, planHash }), {
      mode: 0o600,
      flag: "wx",
    });
    await db.runTransaction(async (tx) => {
      const live = await tx.getAll(...paths.map((path) => db.doc(path)));
      if (
        hash(
          live.map((doc) => ({
            path: doc.ref.path,
            updateTime: doc.updateTime
              ? {
                  seconds: doc.updateTime.seconds,
                  nanoseconds: doc.updateTime.nanoseconds,
                }
              : null,
          })),
        ) !== hash(fence)
      )
        throw Error("CONCURRENT_TARIFF_CHANGE_ABORTED");
      for (const item of plan)
        if (item.exists && hash(item.before) !== hash(item.after))
          tx.update(db.doc(item.path), { config: item.after });
    });
  } else if (mode === "rollback") {
    const saved = JSON.parse(readFileSync(backupPath, "utf8"));
    if (
      saved.planHash !== expected ||
      hash({ plan: saved.plan, fence: saved.fence }) !== expected ||
      saved.plan.length !== paths.length ||
      saved.plan.some((item, i) => item.path !== paths[i])
    )
      throw Error("BACKUP_SCOPE_MISMATCH");
    await db.runTransaction(async (tx) => {
      const live = await tx.getAll(...paths.map((path) => db.doc(path)));
      for (const [i, doc] of live.entries()) {
        const item = saved.plan[i];
        if (
          doc.exists !== item.exists ||
          hash(doc.data()?.config ?? null) !== hash(item.after) ||
          (doc.data()?.version ?? null) !== item.version
        )
          throw Error("TARIFF_CHANGED_ROLLBACK_REQUIRES_REVIEW");
      }
      for (const item of saved.plan)
        if (item.exists && hash(item.before) !== hash(item.after))
          tx.update(db.doc(item.path), { config: item.before });
    });
    rollbackPlan = saved.plan;
  }
  const current = await db.getAll(...paths.map((path) => db.doc(path)));
  if (
    mode === "apply" &&
    current.some(
      (doc, i) => hash(doc.data()?.config ?? null) !== hash(plan[i].after),
    )
  )
    throw Error("TARIFF_READBACK_MISMATCH");
  if (
    mode === "rollback" &&
    current.some(
      (doc, i) =>
        hash(doc.data()?.config ?? null) !== hash(rollbackPlan[i].before),
    )
  )
    throw Error("TARIFF_ROLLBACK_READBACK_MISMATCH");
  // Historical operation results are inventoried only, never rewritten or replayed.
  let afterId;
  let inspected = 0;
  let legacyResults = 0;
  let complete = false;
  while (inspected < 5000) {
    let query = db
      .collection("idempotencyKeys")
      .orderBy("__name__")
      .select("result.config")
      .limit(100);
    if (afterId) query = query.startAfter(afterId);
    const page = await query.get();
    for (const doc of page.docs)
      if (/viet[ _-]?cargo/i.test(JSON.stringify(doc.data()?.result?.config)))
        legacyResults++;
    inspected += page.size;
    if (page.size < 100) {
      complete = true;
      break;
    }
    afterId = page.docs.at(-1).id;
  }
  const rootCollectionCount = (await db.listCollections()).length;
  process.stdout.write(
    JSON.stringify(
      {
        project: "demo-satsunicgo",
        mode,
        planHash,
        backup,
        documents: plan.map((item, i) => ({
          path: item.path,
          exists: item.exists,
          version: item.version,
          beforeHash: hash(item.before),
          afterHash: hash(item.after),
          changed: hash(item.before) !== hash(item.after),
          legacyFieldsBefore: legacyFieldPaths(item.before),
          currentContainsLegacyBrand: /viet[ _-]?cargo/i.test(
            JSON.stringify(current[i].data()?.config),
          ),
        })),
        historicalOperationInventory: { inspected, legacyResults, complete },
        rootCollectionCount,
        scope:
          "Two tariff configs and projected historical result.config only; not a whole-database audit.",
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await db.terminate();
  await deleteApp(app);
}
