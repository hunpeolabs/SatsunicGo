import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  auth: { currentUser: { uid: "A" } },
  call: vi.fn(),
}));
vi.mock("../../src/shared/firebase", () => ({
  auth: state.auth,
  callService: state.call,
}));
import { useAskImages } from "../../src/features/ask/ImageIntake";
it("account switch while first upload awaits cannot transmit the next photo under the new session", async () => {
  let release!: () => void;
  state.call
    .mockImplementationOnce(
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    )
    .mockResolvedValue(undefined);
  const canvasContext = vi
    .spyOn(
      Object.getPrototypeOf(document.createElement("canvas")),
      "getContext",
    )
    .mockReturnValue({
      fillStyle: "",
      fillRect() {},
      drawImage() {},
    } as unknown as CanvasRenderingContext2D);
  const dataUrl = vi
    .spyOn(Object.getPrototypeOf(document.createElement("canvas")), "toDataURL")
    .mockReturnValue("data:image/jpeg;base64," + "a".repeat(40));
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn().mockResolvedValue({ width: 20, height: 20, close() {} }),
  );
  let images!: ReturnType<typeof useAskImages>;
  function Harness({ orderId }: { orderId?: string }) {
    images = useAskImages({
      uid: "A",
      orderId,
      conversationId: "conversation-a",
      busy: false,
      vi: false,
    });
    return null;
  }
  const container = document.createElement("div"),
    root = createRoot(container);
  try {
    await act(async () => root.render(createElement(Harness, {})));
    await act(async () => {
      images.add([
        new File(["first"], "one.jpg", { type: "image/jpeg" }),
        new File(["second"], "two.jpg", { type: "image/jpeg" }),
      ]);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(images.photos).toHaveLength(2);
    await act(async () =>
      root.render(createElement(Harness, { orderId: "order-a" })),
    );
    expect(state.call).toHaveBeenCalledTimes(1);
    state.auth.currentUser = { uid: "B" };
    await act(async () => {
      release();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(state.call).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    canvasContext.mockRestore();
    dataUrl.mockRestore();
    vi.unstubAllGlobals();
  }
});
