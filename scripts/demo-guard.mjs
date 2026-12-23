export function assertDemoEnvironment(env, { allowShared = false } = {}) {
  const dedicated =
    env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:9198" &&
    env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:8181";
  const shared =
    allowShared &&
    env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:19207" &&
    env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:18207";
  if (env.GCLOUD_PROJECT !== "demo-satsunicgo" || !(dedicated || shared)) {
    throw Error(
      "Only demo-satsunicgo on the permitted loopback Auth/Firestore emulators is allowed",
    );
  }
}
