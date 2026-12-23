import { usePurchaseBusy } from "../cart/purchase-navigation";
import { isKnownRiskRejection } from "../../shared/risk-client";
import {
  isPurchaseMarketActive,
  purchaseUnavailableMessage,
} from "../../../packages/domain/service-availability";
import "./request-form.css";
import { useCart } from "../cart/cart-store";
import {
  researchedRequestSchema,
  decimalSourceMinor,
} from "../../../packages/domain/purchase-checkout";
import { notify } from "../../shared/feedback";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import type { User } from "firebase/auth";
import { Link, useLocation } from "react-router-dom";
import { cartSchema } from "../../../packages/domain/cart";
import { requestSchema, money, weightLbSchema } from "../../../packages/domain";
import { usePurchaseConfig } from "../../shared/purchase-config";
import {
  normalizeRequestInput,
  requestInputText,
} from "../../../packages/domain/request-input";
import { doc, getDoc, getDocFromServer } from "firebase/firestore";
import { configured, db, callService } from "../../shared/firebase";
import {
  ProductComposer,
  anonymousImageHandoff,
  type RequestImage,
} from "./ProductComposer";
import {
  hasEditableContent,
  storeEditableRequest,
  draftOwnerAction,
  sameSubmissionOwner,
  pendingRequestSchema,
  readEditableRequest,
  recoveryMatch,
  type EditableRequest,
} from "./manual-purchase-hardening";
type Item = {
  content: string;
  quantity: number;
  variant: string;
  researchedPrice?: string;
  researchedVnd?: string;
  weightLb?: string;
  condition?: "new" | "used" | "any";
};
type Attempt = {
  cartRevision: number;
  operationId: string;
  payload: string;
  orderId?: string;
  images: {
    hash: string;
    operationId: string;
    itemIndex: number;
    uploaded: boolean;
    name?: string;
    mime?: "image/png" | "image/jpeg" | "image/webp";
  }[];
};
function savedRequestName() {
  try {
    return sessionStorage.getItem("request-name") ?? "";
  } catch {
    return "";
  }
}
function pendingFor(uid?: string): Attempt | null {
  if (!uid) return null;
  try {
    const x = pendingRequestSchema.safeParse(
      JSON.parse(
        sessionStorage.getItem(`request-cart-pending:${uid}`) ?? "null",
      ),
    );
    return x.success ? x.data : null;
  } catch {
    return null;
  }
}
export function RequestForm({
  user,
  signIn,
}: {
  user: User | null;
  signIn: () => Promise<void>;
}) {
  const { cart, refresh: refreshCart } = useCart();
  const [legacyPending, setLegacyPending] = useState(() =>
    (() => {
      try {
        return Boolean(
          user && sessionStorage.getItem(`request-pending:${user.uid}`),
        );
      } catch {
        return false;
      }
    })(),
  );
  const location = useLocation(),
    draftKey = `request-draft:${user?.uid ?? "anonymous"}`;
  const [initial] = useState(() => {
    try {
      return (
        readEditableRequest(sessionStorage.getItem(draftKey)) ??
        (!user
          ? readEditableRequest(
              sessionStorage.getItem("request-draft:anonymous"),
            )
          : null)
      );
    } catch {
      return null;
    }
  });
  const [askHandoff, setAskHandoff] = useState(() => {
    if (new URLSearchParams(location.search).get("from") !== "ask") return null;
    try {
      const owner = user?.uid ?? "anonymous";
      const draft = readEditableRequest(
        sessionStorage.getItem(`request-draft-handoff:${owner}`),
      );
      if (!draft) return null;
      return {
        ...draft,
        items: draft.items.map((item) => ({
          ...item,
          content: ["Sản phẩm theo ảnh", "Sản phẩm từ ảnh"].includes(
            item.content,
          )
            ? ""
            : item.content,
        })),
      };
    } catch {
      return null;
    }
  });
  const existingDraft = hasEditableContent(initial);
  const [submitted] = useState(() => {
    const pending = pendingFor(user?.uid);
    return pending ? readEditableRequest(pending.payload) : null;
  });
  const starting =
    submitted ?? (existingDraft ? initial : (askHandoff ?? initial));
  const [items, setItems] = useState<Item[]>(
    starting?.items ?? [
      { content: savedRequestName(), quantity: 1, variant: "" },
    ],
  );
  const { config: purchaseConfig } = usePurchaseConfig();
  const [market, setMarket] = useState<"US" | "JP" | "KR">(
      starting?.market ?? "US",
    ),
    [notes, setNotes] = useState(starting?.notes ?? ""),
    [preferredStore, setPreferredStore] = useState(
      starting?.preferredStore ?? "",
    ),
    [budget, setBudget] = useState(starting?.budget ?? ""),
    [desiredBy, setDesiredBy] = useState(starting?.desiredBy ?? "");
  const [missingImages, setMissingImages] = useState<EditableRequest["images"]>(
    starting?.images ?? [],
  );
  const [priceErrors, setPriceErrors] = useState<Record<number, string>>({});
  const [images, setImages] = useState<RequestImage[]>(() => {
    if (user) {
      const files = anonymousImageHandoff.images;
      return files;
    }
    return [];
  });
  useEffect(() => {
    if (user) anonymousImageHandoff.images = [];
  }, [user?.uid]);
  const [pendingUnreadable, setPendingUnreadable] = useState(() => {
    try {
      return Boolean(
        user &&
        sessionStorage.getItem(`request-cart-pending:${user.uid}`) &&
        !pendingFor(user.uid),
      );
    } catch {
      return true;
    }
  });
  const [imageReading, setImageReading] = useState(false);
  const [added, setAdded] = useState(false);
  const [prefillOffered, setPrefillOffered] = useState(
    Boolean(initial && new URLSearchParams(location.search).get("name")),
  );
  const [attempt, setAttempt] = useState<Attempt | null>(() =>
      pendingFor(user?.uid),
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [step, setStep] = useState(() => (pendingFor(user?.uid) ? 2 : 0));
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const successHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (added) requestAnimationFrame(() => successHeading.current?.focus());
  }, [added]);
  const mounted = useRef(true),
    locked = useRef(false);
  const [accountDraftChoice, setAccountDraftChoice] =
    useState<EditableRequest | null>(null);
  const accountDraftChoiceRef = useRef<EditableRequest | null>(null);
  const previousOwner = useRef(user?.uid ?? null);
  const skipPersistence = useRef(false);
  const ownerEpoch = useRef({ uid: user?.uid ?? null, version: 0 });
  if (ownerEpoch.current.uid !== (user?.uid ?? null))
    ownerEpoch.current = {
      uid: user?.uid ?? null,
      version: ownerEpoch.current.version + 1,
    };
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;
  useLayoutEffect(() => {
    const uid = user?.uid ?? null;
    const previous = previousOwner.current;
    previousOwner.current = uid;
    if (previous !== uid) setImageReading(false);
    try {
      const saved = readEditableRequest(
        sessionStorage.getItem(`request-draft:${uid ?? "anonymous"}`),
      );
      const recovered = pendingFor(uid ?? undefined);
      const ownerAction = draftOwnerAction(
        previous,
        uid,
        hasEditableContent(saved),
        Boolean(recovered),
      );
      if (ownerAction === "reset") {
        skipPersistence.current = true;
        setItems(saved?.items ?? [{ content: "", quantity: 1, variant: "" }]);
        setMarket(saved?.market ?? "US");
        setNotes(saved?.notes ?? "");
        setPreferredStore(saved?.preferredStore ?? "");
        setBudget(saved?.budget ?? "");
        setDesiredBy(saved?.desiredBy ?? "");
        setImages([]);
        setImageReading(false);
        setAskHandoff(null);
        setPrefillOffered(false);
        setPriceErrors({});
        setAdded(false);
        setMissingImages(saved?.images ?? []);
        anonymousImageHandoff.images = [];
        setAccountDraftChoice(null);
        accountDraftChoiceRef.current = null;
        setAttempt(recovered);
        attemptRef.current = recovered;
        setStep(recovered ? 2 : 0);
        setError("");
        setBusy(false);
        locked.current = false;
      } else if (ownerAction === "choose" && saved) {
        accountDraftChoiceRef.current = saved;
        setAccountDraftChoice(saved);
      }
      setLegacyPending(
        Boolean(uid && sessionStorage.getItem(`request-pending:${uid}`)),
      );
      const stored =
        uid && sessionStorage.getItem(`request-cart-pending:${uid}`);
      setPendingUnreadable(Boolean(stored && !recovered));
      if (recovered) {
        const snapshot = readEditableRequest(recovered.payload);
        if (snapshot) {
          setItems(snapshot.items);
          setMarket(snapshot.market);
          setNotes(snapshot.notes);
          setPreferredStore(snapshot.preferredStore);
          setBudget(snapshot.budget);
          setDesiredBy(snapshot.desiredBy);
        }
        attemptRef.current = recovered;
        setAttempt(recovered);
        setStep(2);
      }
    } catch {
      if (previous && previous !== uid) {
        skipPersistence.current = true;
        setItems([{ content: "", quantity: 1, variant: "" }]);
        setImages([]);
        setImageReading(false);
        setMissingImages([]);
        setNotes("");
        setPreferredStore("");
        setBudget("");
        setDesiredBy("");
        setAskHandoff(null);
        setPrefillOffered(false);
        setPriceErrors({});
        setAdded(false);
        setAttempt(null);
        attemptRef.current = null;
        setStep(0);
        setBusy(false);
        locked.current = false;
        accountDraftChoiceRef.current = null;
        setAccountDraftChoice(null);
        anonymousImageHandoff.images = [];
      }
      setPendingUnreadable(true);
    }
  }, [user?.uid]);
  useEffect(() => {
    // The guest form now stays mounted on login. Re-admit private recovery
    // state without replacing the person's in-progress fields or images.
    if (!user) return;
    try {
      setLegacyPending(
        Boolean(sessionStorage.getItem(`request-pending:${user.uid}`)),
      );
      const stored = sessionStorage.getItem(`request-cart-pending:${user.uid}`);
      const recovered = pendingFor(user.uid);
      setPendingUnreadable(Boolean(stored && !recovered));
      if (recovered) {
        attemptRef.current = recovered;
        setAttempt(recovered);
        setStep(2);
      }
    } catch {
      setPendingUnreadable(true);
    }
  }, [user?.uid]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const frozen = busy || imageReading || Boolean(attempt && !attempt.orderId);
  usePurchaseBusy(busy || imageReading);
  function payload() {
    return {
      market,
      items: items.map((i, n) => ({
        ...normalizeRequestInput(
          i.content,
          images.some((image) => (image.line ?? 0) === n),
        ),
        quantity: i.quantity,
        variant: i.variant,
        ...(i.researchedVnd && purchaseConfig
          ? {
              unitPriceVnd: Number(i.researchedVnd),
              unitSourceMinor: Math.max(
                1,
                Math.floor(
                  (Number(i.researchedVnd) * 100) / purchaseConfig.usdRateVnd,
                ),
              ),
            }
          : i.researchedPrice
            ? { unitSourceMinor: decimalSourceMinor(i.researchedPrice, market) }
            : {}),
        ...(i.weightLb ? { weightLb: Number(i.weightLb) } : {}),
        ...(i.condition ? { condition: i.condition } : {}),
      })),
      notes,
      preferredStore,
      ...(budget ? { budget: Number(budget) } : {}),
      ...(desiredBy ? { desiredAt: new Date(desiredBy).getTime() } : {}),
    };
  }
  useEffect(() => {
    if (skipPersistence.current) {
      skipPersistence.current = false;
      return;
    }
    if (accountDraftChoiceRef.current) return;
    if (attempt || added) return; // Never replace submitted snapshot with editable values.
    try {
      const metadata = [
        ...missingImages,
        ...images.map(({ id, hash, name, mime, line }) => ({
          id,
          hash,
          name,
          mime: mime as "image/png" | "image/jpeg" | "image/webp",
          line: line ?? 0,
        })),
      ].filter(
        (image, index, all) =>
          all.findIndex(
            (i) => i.hash === image.hash && i.line === image.line,
          ) === index,
      );
      const draft = {
        version: 2,
        market,
        items,
        notes,
        preferredStore,
        budget,
        desiredBy,
        images: metadata,
      };
      storeEditableRequest(sessionStorage, draftKey, draft);
      if (user) sessionStorage.removeItem("request-draft:anonymous");
    } catch {
      setError(
        "Chưa lưu được bản nháp trên trình duyệt này. Giữ trang mở để không mất nội dung.",
      );
    }
  }, [
    draftKey,
    market,
    items,
    notes,
    preferredStore,
    budget,
    desiredBy,
    user,
    images,
    missingImages,
    attempt,
    accountDraftChoice,
    added,
  ]);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("reorder");
    if (!id || !user || !db || attempt) return;
    let active = true;
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(id)) {
      setError("Mã đặt lại không hợp lệ.");
      return;
    }
    void getDoc(doc(db, "orders", id))
      .then((s) => {
        if (!active) return;
        const d = s.data();
        if (!d || d.ownerId !== user.uid) throw Error();
        const old = requestSchema.parse({
          market: d.market,
          items: d.items.filter((i: { quantity: number }) => i.quantity > 0),
          notes: d.notes,
        });
        setMarket(old.market);
        setItems(
          old.items.map((i) => ({ content: requestInputText(i), quantity: i.quantity, variant: i.variant, condition: i.condition, researchedVnd: i.unitPriceVnd !== undefined ? String(i.unitPriceVnd) : "", weightLb: i.weightLb !== undefined ? String(i.weightLb) : "" })),
        );
        setNotes(old.notes);
      })
      .catch(() => {
        if (active)
          setError("Chưa tải được đơn để đặt lại. Bạn có thể tạo yêu cầu mới.");
      });
    return () => {
      active = false;
    };
  }, [location.search, user?.uid]);
  function applyProductPrefill() {
    const query = new URLSearchParams(location.search);
    const name = query.get("name"),
      url = query.get("url"),
      source = query.get("market");
    if (frozen || attempt || (!name && !url)) return;
    setItems([
      {
        content: [name?.slice(0, 200), url?.slice(0, 2048)]
          .filter(Boolean)
          .join("\n"),
        quantity: 1,
        variant: "",
      },
    ]);
    if (source === "US" || source === "JP" || source === "KR")
      setMarket(source);
    setNotes("");
    setImages([]);
    setMissingImages([]);
    setPreferredStore("");
    setBudget("");
    setDesiredBy("");
    setPrefillOffered(false);
  }
  useEffect(() => {
    if (!initial && !askHandoff) {
      if (
        items.some((item) => item.content || item.researchedPrice) ||
        images.length ||
        missingImages.length ||
        frozen
      )
        setPrefillOffered(
          Boolean(
            new URLSearchParams(location.search).get("name") ||
            new URLSearchParams(location.search).get("url"),
          ),
        );
      else applyProductPrefill();
    }
  }, [location.search]);
  function chooseAccountDraft(restore: boolean) {
    if (frozen) return;
    const saved = accountDraftChoiceRef.current;
    if (!saved) return;
    if (restore) {
      setItems(saved.items);
      setMarket(saved.market);
      setNotes(saved.notes);
      setPreferredStore(saved.preferredStore);
      setBudget(saved.budget);
      setDesiredBy(saved.desiredBy);
      setImages([]);
      setMissingImages(saved.images);
      setStep(0);
    }
    accountDraftChoiceRef.current = null;
    setAccountDraftChoice(null);
  }
  function applyAskHandoff() {
    if (!askHandoff || attempt) return;
    setMarket(askHandoff.market);
    setItems(askHandoff.items);
    setNotes(askHandoff.notes);
    setPreferredStore(askHandoff.preferredStore);
    setBudget(askHandoff.budget);
    setDesiredBy(askHandoff.desiredBy);
    setImages([]);
    setMissingImages(askHandoff.images);
    setAskHandoff(null);
    setStep(0);
    setError("");
  }
  function edit(index: number, patch: Partial<Item>) {
    setPriceErrors((errors) => {
      const next = { ...errors };
      delete next[index];
      return next;
    });
    setItems((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }
  function remember(next: Attempt) {
    attemptRef.current = next;
    setAttempt(next);
    sessionStorage.setItem(
      `request-cart-pending:${user!.uid}`,
      JSON.stringify(next),
    );
  }
  function moveStep(next: number) {
    setStep(next);
    setError("");
    requestAnimationFrame(() => stepHeading.current?.focus());
  }
  function validateItems() {
    if (!isPurchaseMarketActive(market)) {
      setError(purchaseUnavailableMessage);
      return false;
    }
    const errors: Record<number, string> = {};
    items.forEach((item, index) => {
      if (!purchaseConfig)
        errors[index] = "Chưa tải được cấu hình mua hộ. Thử tải lại trang.";
      else if (!money.positive().safeParse(Number(item.researchedVnd)).success)
        errors[index] = "Nhập giá mỗi sản phẩm bằng VND, lớn hơn 0.";
      else if (!weightLbSchema.safeParse(Number(item.weightLb)).success)
        errors[index] =
          "Nhập cân nặng mỗi sản phẩm (lb), tối đa 3 số thập phân.";
    });
    setPriceErrors(errors);
    const first = Object.keys(errors)[0];
    if (first !== undefined) {
      setStep(0);
      setError("Kiểm tra giá từng món trước khi tiếp tục.");
      requestAnimationFrame(() =>
        document.getElementById(`request-price-${first}`)?.focus(),
      );
      return false;
    }
    if (
      missingImages.some(
        (expected) =>
          !images.some(
            (actual) =>
              expected.hash === actual.hash &&
              expected.line === (actual.line ?? 0),
          ),
      )
    ) {
      setStep(0);
      setError(
        "Một số ảnh chưa có trên trang này. Chọn lại ảnh gốc hoặc bỏ ảnh trước khi tiếp tục.",
      );
      return false;
    }
    return true;
  }
  function advanceStep() {
    if (step === 0 && !validateItems()) return;
    try {
      const data = payload();
      const candidate = requestSchema.safeParse(
        step === 0 ? { market: data.market, items: data.items } : data,
      );
      if (!candidate.success) {
        setError(
          step === 0
            ? "Nhập tên, link hoặc thêm ảnh; kiểm tra số lượng từng món."
            : "Kiểm tra ngân sách và ngày mong muốn.",
        );
        return;
      }
      moveStep(step + 1);
    } catch {
      setError("Kiểm tra link sản phẩm.");
    }
  }
  async function restoreMissingDraft() {
    const pending = attemptRef.current;
    if (frozen || !pending?.orderId || !user || !db) return;
    const epoch = ownerEpoch.current.version;
    setBusy(true);
    setError("");
    const active = () =>
      mounted.current &&
      sameSubmissionOwner(
        { uid: user.uid, version: epoch },
        ownerEpoch.current,
      );
    try {
      const snapshot = await getDocFromServer(doc(db, "carts", user.uid));
      if (!active()) return;
      if (!snapshot.exists() || snapshot.metadata.fromCache)
        throw Error(
          "Chưa xác minh được giỏ hiện tại. Thử tải lại hoặc kiểm tra Đơn của tôi.",
        );
      const fresh = cartSchema.parse(snapshot.data());
      if (fresh.ownerId !== user.uid || fresh.activeCheckoutId)
        throw Error(
          "Giỏ đang có lần thanh toán cần đối chiếu. Kiểm tra giỏ và Đơn của tôi trước khi tạo bản nháp mới.",
        );
      if (fresh.items.some((item) => item.custom?.draftId === pending.orderId))
        throw Error(
          "Món vẫn còn trong giỏ. Chọn lại ảnh gốc và tiếp tục tải ảnh cho lần thêm này.",
        );
      const restored = readEditableRequest(pending.payload);
      if (!restored)
        throw Error(
          "Chưa đọc được nội dung lần thêm trước. Kiểm tra Đơn của tôi.",
        );
      const metadata = pending.images.map((image) => ({
        id: image.operationId,
        hash: image.hash,
        line: image.itemIndex,
        name: image.name ?? "Ảnh sản phẩm",
        ...(image.mime ? { mime: image.mime } : {}),
      }));
      const restoredItems = restored.items.map((item, index) => ({
        ...item,
        content:
          metadata.some((image) => image.line === index) &&
          ["Sản phẩm theo ảnh", "Sản phẩm từ ảnh"].includes(item.content)
            ? ""
            : item.content,
      }));
      // Persist the replacement before clearing a known result. No server draft,
      // order, payment or hold is mutated, and nothing is automatically submitted.
      storeEditableRequest(sessionStorage, draftKey, {
        ...restored,
        items: restoredItems,
        images: metadata,
      });
      sessionStorage.removeItem(`request-cart-pending:${user.uid}`);
      setAttempt(null);
      attemptRef.current = null;
      setItems(restoredItems);
      setMarket(restored.market);
      setNotes(restored.notes);
      setPreferredStore(restored.preferredStore);
      setBudget(restored.budget);
      setDesiredBy(restored.desiredBy);
      setImages([]);
      setMissingImages(metadata);
      setStep(0);
      setError(
        "Đã khôi phục nội dung thành bản nháp mới. Kiểm tra Đơn của tôi để tránh thêm lại món đã mua; chọn lại ảnh trước khi tiếp tục.",
      );
    } catch (e) {
      if (active()) setError((e as Error).message);
    } finally {
      if (active()) setBusy(false);
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!isPurchaseMarketActive(market) && !attemptRef.current?.orderId) {
      setError(purchaseUnavailableMessage);
      return;
    }
    if (legacyPending) {
      setError(
        "Còn lần gửi yêu cầu cũ chưa rõ kết quả. Kiểm tra Đơn của tôi hoặc liên hệ hỗ trợ trước khi thêm yêu cầu mới.",
      );
      return;
    }
    if (
      locked.current ||
      imageReading ||
      pendingUnreadable ||
      accountDraftChoiceRef.current
    )
      return;
    if (step < 2 && !attempt) {
      advanceStep();
      return;
    }
    setError("");
    let next = attemptRef.current;
    if (!next) {
      if (!validateItems()) return;
      let candidate;
      try {
        candidate = researchedRequestSchema.safeParse(payload());
      } catch {
        setError("Kiểm tra link sản phẩm.");
        return;
      }
      if (!candidate.success) {
        setError(
          "Nhập tên, giá bạn đã tìm hiểu và kiểm tra số lượng từng món.",
        );
        return;
      }
      if (!user) {
        anonymousImageHandoff.images = images;
        locked.current = true;
        setBusy(true);
        try {
          await signIn();
        } catch {
          if (mounted.current)
            setError(
              "Chưa đăng nhập được. Nội dung vẫn được giữ trên trang này; bạn có thể thử lại.",
            );
        } finally {
          locked.current = false;
          if (mounted.current) setBusy(false);
        }
        return;
      }
      next = {
        cartRevision: cart.revision,
        operationId: crypto.randomUUID(),
        payload: JSON.stringify(candidate.data),
        images: images.map((x) => ({
          hash: x.hash,
          operationId: x.id,
          itemIndex: x.line ?? 0,
          uploaded: false,
          name: x.name.slice(0, 255),
          mime: x.mime as "image/png" | "image/jpeg" | "image/webp",
        })),
      };
    }
    if (!user) return;
    const submissionEpoch = ownerEpoch.current.version;
    const stillOwner = () =>
      mounted.current &&
      sameSubmissionOwner(
        { uid: user.uid, version: submissionEpoch },
        ownerEpoch.current,
      );
    locked.current = true;
    setBusy(true);
    try {
      remember(next);
      if (!next.orderId) {
        const result = await callService<{ id: string }>("purchaseCheckout", {
          action: "addRequest",
          request: JSON.parse(next.payload),
          expectedRevision: next.cartRevision,
          operationId: next.operationId,
          expectedImages: next.images.map(
            ({ hash, operationId, itemIndex }) => ({
              hash,
              operationId,
              itemIndex,
            }),
          ),
        });
        if (!stillOwner()) return;
        next = { ...next, orderId: result.id };
        remember(next);
      }
      for (let index = 0; index < next.images.length; index++) {
        const imageState = next.images[index];
        if (imageState.uploaded) continue;
        const image = images.find((x) => recoveryMatch(imageState, x));
        if (!image)
          throw Error(
            "Món đã lưu trong giỏ. Chọn lại ảnh đã chọn để tiếp tục tải ảnh lên.",
          );
        await callService("purchaseDraftImage", {
          action: "upload",
          draftId: next.orderId,
          itemIndex: imageState.itemIndex,
          operationId: imageState.operationId,
          mime: image.mime,
          base64: image.base64,
        });
        if (!stillOwner()) return;
        next = {
          ...next,
          images: next.images.map((x, n) =>
            n === index ? { ...x, uploaded: true } : x,
          ),
        };
        remember(next);
      }
      sessionStorage.removeItem(`request-cart-pending:${user.uid}`);
      sessionStorage.removeItem(draftKey);
      sessionStorage.removeItem("request-name");
      await refreshCart();
      if (!stillOwner()) return;
      notify("Đã thêm các món cần tìm mua vào giỏ hàng.", "success");
      setAdded(true);
      setAttempt(null);
      attemptRef.current = null;
      setItems([
        { content: "", quantity: 1, variant: "", researchedPrice: "" },
      ]);
      setImages([]);
      setMissingImages([]);
      setStep(0);
    } catch (e) {
      if (!stillOwner()) return;
      const code = (e as { code?: string }).code;
      if (isKnownRiskRejection(e)) {
        if (!next.orderId) {
          sessionStorage.removeItem(`request-cart-pending:${user.uid}`);
          setAttempt(null);
          attemptRef.current = null;
        }
        setError(code === "risk/cancelled" ? "" : (e as Error).message);
        return;
      }
      const rejected =
        !next.orderId &&
        [
          "functions/invalid-argument",
          "functions/permission-denied",
          "functions/unauthenticated",
          "functions/failed-precondition",
          "functions/aborted",
        ].includes(code ?? "");
      if (rejected) {
        sessionStorage.removeItem(`request-cart-pending:${user.uid}`);
        setAttempt(null);
        attemptRef.current = null;
      }
      setError(
        next.orderId
          ? `Món đã thêm vào giỏ, ảnh chưa tải đủ. ${(e as Error).message}`
          : rejected
            ? `Chưa thêm được món vào giỏ. ${(e as Error).message}`
            : "Chưa rõ kết quả thêm vào giỏ. Giữ nội dung và kiểm tra lại cùng lần thêm để tránh trùng.",
      );
    } finally {
      if (stillOwner()) {
        locked.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <section className="page quickRequestPage">
      {!isPurchaseMarketActive(market) && (
        <p role="status">
          {purchaseUnavailableMessage} Bản nháp của bạn vẫn được giữ. Chọn Mỹ để
          nhập lại giá cho thị trường này.
        </p>
      )}
      {legacyPending && (
        <p className="error" role="alert">
          Còn lần gửi yêu cầu cũ cần đối chiếu.{" "}
          <Link to="/account">Kiểm tra Đơn của tôi</Link> trước khi thêm yêu cầu
          mới.
        </p>
      )}
      <header className="requestHeading" hidden={added}>
        <div className="requestHeadingRow">
          <h1>Bạn muốn mua gì?</h1>{" "}
          <div className="requestMarkets" aria-label="Quốc gia mua hàng">
            {market === "US" ? (
              <span>Mỹ → Việt Nam</span>
            ) : (
              <button
                type="button"
                disabled={frozen || Boolean(attempt?.orderId)}
                onClick={() => {
                  setMarket("US");
                  setPriceErrors({});
                  setItems(
                    items.map((item) => ({
                      ...item,
                      researchedPrice: "",
                      researchedVnd: "",
                    })),
                  );
                }}
              >
                Đổi sang mua hàng Mỹ
              </button>
            )}
          </div>
        </div>
        <p>
          Nhập giá VND và cân nặng từng sản phẩm. Thêm vào giỏ, kiểm tra tổng
          phí rồi chuyển khoản 100% để nhân viên mua hàng.
        </p>
        <Link className="requestCatalogLink" to="/products">
          Sản phẩm niêm yết: mua và thanh toán toàn bộ ngay →
        </Link>
      </header>
      {added ? (
        <section
          className="requestSuccess"
          aria-labelledby="request-success-heading"
        >
          <h1 id="request-success-heading" tabIndex={-1} ref={successHeading}>
            Đã thêm vào giỏ hàng
          </h1>
          <p role="status">
            Kiểm tra các món trong giỏ trước khi tiếp tục thanh toán.
          </p>
          <div className="requestSuccessActions">
            <Link className="requestSuccessCart" to="/cart">
              Xem giỏ hàng →
            </Link>
            <button
              type="button"
              className="textbutton"
              onClick={() => {
                setAdded(false);
                setNotes("");
                setPreferredStore("");
                setBudget("");
                setDesiredBy("");
                setPrefillOffered(false);
                setAskHandoff(null);
                requestAnimationFrame(() => stepHeading.current?.focus());
              }}
            >
              Thêm yêu cầu khác
            </button>
          </div>
        </section>
      ) : (
        <form
          noValidate
          onSubmit={(e) => void submit(e)}
          className="quickRequestForm"
        >
          <nav className="requestStepper" aria-label="Các bước tạo yêu cầu">
            {(["Món hàng", "Thông tin thêm", "Kiểm tra"] as const).map(
              (label, index) => (
                <button
                  key={label}
                  type="button"
                  aria-current={step === index ? "step" : undefined}
                  className={
                    index < step
                      ? "isComplete"
                      : index === step
                        ? "isCurrent"
                        : ""
                  }
                  disabled={index > step || frozen || Boolean(attempt)}
                  onClick={() => moveStep(index)}
                >
                  <span aria-hidden="true">
                    {index < step ? "✓" : index + 1}
                  </span>
                  <span>
                    {label}
                    <small>
                      {index < step
                        ? "Đã hoàn thành"
                        : index === step
                          ? "Đang nhập"
                          : ""}
                    </small>
                  </span>
                </button>
              ),
            )}
          </nav>
          <h2
            ref={stepHeading}
            tabIndex={-1}
            className="requestStageTitle"
            style={
              step === 0
                ? {
                    position: "absolute",
                    width: 1,
                    height: 1,
                    padding: 0,
                    margin: -1,
                    overflow: "hidden",
                    clipPath: "inset(50%)",
                    whiteSpace: "nowrap",
                    border: 0,
                  }
                : undefined
            }
          >
            {step === 0
              ? "Món hàng"
              : step === 1
                ? "Thông tin thêm"
                : "Kiểm tra yêu cầu"}
          </h2>
          {new URLSearchParams(location.search).get("from") === "ask" && (
            <p className="requestImageHint">
              Kiểm tra tên, giá và chọn lại ảnh sản phẩm nếu bạn đã gửi ảnh
              trong Ask.
            </p>
          )}
          {accountDraftChoice && (
            <section
              className="requestRecovery"
              aria-label="Chọn bản nháp sau đăng nhập"
            >
              <p>
                Tài khoản này có bản nháp đã lưu. Bạn muốn tiếp tục nội dung vừa
                nhập hay dùng bản nháp đó?
              </p>
              <button
                type="button"
                className="textbutton"
                disabled={frozen}
                onClick={() => chooseAccountDraft(false)}
              >
                Tiếp tục nội dung vừa nhập
              </button>
              <button
                type="button"
                className="textbutton"
                disabled={frozen}
                onClick={() => chooseAccountDraft(true)}
              >
                Dùng bản nháp đã lưu
              </button>
            </section>
          )}
          {askHandoff && existingDraft && !attempt && (
            <div className="requestRecovery" role="status">
              <p>
                Bạn đang có bản nháp. Có thể giữ nội dung này hoặc dùng yêu cầu
                vừa chuẩn bị trong Ask.
              </p>
              <button
                type="button"
                className="textbutton"
                disabled={frozen}
                onClick={applyAskHandoff}
              >
                Dùng bản nháp từ Ask
              </button>
            </div>
          )}
          {prefillOffered && (
            <button
              type="button"
              className="textbutton"
              disabled={frozen || Boolean(attempt)}
              onClick={applyProductPrefill}
            >
              Thay bản nháp bằng sản phẩm đang xem
            </button>
          )}
          <div className="requestProducts" hidden={step !== 0}>
            {items.map((item, index) => (
              <div className="requestItem" key={index}>
                {items.length > 1 && <h3>Món {index + 1}</h3>}
                <p
                  className="requestFieldLabel"
                  data-required={
                    !images.some((image) => (image.line ?? 0) === index)
                  }
                >
                  Tên hoặc link sản phẩm{" "}
                  {!images.some((image) => (image.line ?? 0) === index) && (
                    <span className="requiredMark" aria-hidden="true">
                      *
                    </span>
                  )}
                </p>
                <ProductComposer
                  key={`${ownerEpoch.current.version}:${index}`}
                  inputId={`request-item-${index}`}
                  value={item.content}
                  onChange={(content) => edit(index, { content })}
                  images={images.filter((image) => (image.line ?? 0) === index)}
                  onImages={(next) =>
                    setImages((current) => [
                      ...current.filter((image) => (image.line ?? 0) !== index),
                      ...next.map((image) => ({ ...image, line: index })),
                    ])
                  }
                  onReadingChange={setImageReading}
                  limit={
                    6 -
                    images.filter((image) => (image.line ?? 0) !== index).length
                  }
                  disabled={frozen || imageReading || Boolean(attempt)}
                  readOnly={Boolean(attempt)}
                />
                <button
                  type="button"
                  className="requestRemove requestRemoveIcon"
                  disabled={frozen || Boolean(attempt)}
                  onClick={() => {
                    if (frozen || attempt) return;
                    setItems((rows) =>
                      rows.length === 1
                        ? [{ content: "", quantity: 1, variant: "" }]
                        : rows.filter((_, n) => n !== index),
                    );
                    setMissingImages((current) =>
                      current
                        .filter((image) => image.line !== index)
                        .map((image) => ({
                          ...image,
                          line:
                            image.line > index ? image.line - 1 : image.line,
                        })),
                    );
                    setImages((current) =>
                      current
                        .filter((image) => (image.line ?? 0) !== index)
                        .map((image) => ({
                          ...image,
                          line:
                            (image.line ?? 0) > index
                              ? (image.line ?? 0) - 1
                              : image.line,
                        })),
                    );
                  }}
                  aria-label={
                    items.length === 1
                      ? "Xóa nội dung món hàng"
                      : `Bỏ món ${index + 1}`
                  }
                  title={
                    items.length === 1
                      ? "Xóa nội dung món hàng"
                      : `Bỏ món ${index + 1}`
                  }
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M3 6h18M9 6V4h6v2M5 6l1 14h12l1-14M10 10v6M14 10v6" />
                  </svg>
                </button>
                {missingImages
                  .filter(
                    (expected) =>
                      expected.line === index &&
                      !images.some(
                        (actual) =>
                          actual.hash === expected.hash &&
                          (actual.line ?? 0) === index,
                      ),
                  )
                  .map((expected) => (
                    <div
                      key={expected.id}
                      className="requestRecovery"
                      role="status"
                    >
                      <p>
                        Ảnh “{expected.name}” cần chọn lại sau khi tải lại
                        trang. Dùng nút thêm ảnh để chọn ảnh gốc.
                      </p>
                      <button
                        type="button"
                        className="textbutton"
                        disabled={frozen || Boolean(attempt)}
                        onClick={() =>
                          setMissingImages((current) =>
                            current.filter((image) => image.id !== expected.id),
                          )
                        }
                      >
                        Bỏ ảnh này khỏi bản nháp
                      </button>
                    </div>
                  ))}
                <p className="requestImageHint">
                  PNG, JPEG, WebP · 2 MB/ảnh · 6 ảnh/yêu cầu
                </p>
                <div className="itemOptions">
                  <div className="twoCols">
                    <label>
                      <span className="formLabelText">
                        Số lượng{" "}
                        <span className="requiredMark" aria-hidden="true">
                          *
                        </span>
                      </span>
                      <input
                        required
                        type="number"
                        min={1}
                        max={100}
                        step={1}
                        value={item.quantity}
                        disabled={frozen || Boolean(attempt?.orderId)}
                        onChange={(e) =>
                          edit(index, { quantity: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label>
                      <span className="formLabelText">
                        Giá mỗi sản phẩm (₫){" "}
                        <span className="requiredMark" aria-hidden="true">
                          *
                        </span>
                      </span>
                      <input
                        required
                        id={`request-price-${index}`}
                        aria-invalid={Boolean(priceErrors[index])}
                        aria-describedby={
                          priceErrors[index]
                            ? `request-price-error-${index}`
                            : undefined
                        }
                        inputMode="decimal"
                        value={item.researchedVnd ?? ""}
                        disabled={frozen || Boolean(attempt?.orderId)}
                        maxLength={16}
                        placeholder="Ví dụ: 1450000"
                        onChange={(e) =>
                          edit(index, { researchedVnd: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      <span className="formLabelText">Cân nặng mỗi sản phẩm (lb) <span className="requiredMark" aria-hidden="true">*</span></span>
                      <input
                        required
                        type="number"
                        min="0.001"
                        max="1000"
                        step="0.001"
                        value={item.weightLb ?? ""}
                        disabled={frozen || Boolean(attempt?.orderId)}
                        onChange={(e) =>
                          edit(index, { weightLb: e.target.value })
                        }
                        placeholder="Ví dụ: 1.5"
                      />
                    </label>
                    {priceErrors[index] && (
                      <p
                        id={`request-price-error-${index}`}
                        className="error"
                        role="alert"
                      >
                        {priceErrors[index]}
                      </p>
                    )}
                    <label>
                      Mẫu, màu, kích cỡ
                      <input
                        maxLength={200}
                        value={item.variant}
                        disabled={frozen || Boolean(attempt?.orderId)}
                        onChange={(e) =>
                          edit(index, { variant: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Tình trạng
                      <select
                        value={item.condition ?? ""}
                        disabled={frozen || Boolean(attempt?.orderId)}
                        onChange={(e) =>
                          edit(index, {
                            condition: (e.target.value ||
                              undefined) as Item["condition"],
                          })
                        }
                      >
                        <option value="">Chưa xác định</option>
                        <option value="new">Hàng mới</option>
                        <option value="used">Hàng đã qua sử dụng</option>
                        <option value="any">Có thể xem cả hai</option>
                      </select>
                    </label>
                  </div>
                </div>
              </div>
            ))}

            <button
              type="button"
              className="textbutton"
              disabled={
                items.length >= 30 || frozen || Boolean(attempt?.orderId)
              }
              onClick={() =>
                setItems((rows) => [
                  ...rows,
                  { content: "", quantity: 1, variant: "" },
                ])
              }
            >
              ＋ Thêm món
            </button>
          </div>
          <aside
            className="requestInformation"
            hidden={step !== 1}
            aria-labelledby="request-stage-title"
          >
            <div className="requestExtras">
              <label className="requestNotes">
                Ghi chú
                <textarea
                  value={notes}
                  maxLength={2000}
                  disabled={frozen || Boolean(attempt?.orderId)}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
              <label>
                Cửa hàng
                <input
                  maxLength={160}
                  value={preferredStore}
                  disabled={frozen || Boolean(attempt?.orderId)}
                  onChange={(e) => setPreferredStore(e.target.value)}
                />
              </label>
              <label>
                Ngân sách dự kiến (₫)
                <input
                  type="number"
                  min={0}
                  max={1000000000000}
                  value={budget}
                  disabled={frozen || Boolean(attempt?.orderId)}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </label>
              <label>
                Ngày mong muốn
                <input
                  type="date"
                  value={desiredBy}
                  disabled={frozen || Boolean(attempt?.orderId)}
                  onChange={(e) => setDesiredBy(e.target.value)}
                />
                <small>Cần nhân viên xác nhận.</small>
              </label>
            </div>
          </aside>
          {step === 2 && (
            <section className="requestReview" aria-label="Tóm tắt yêu cầu">
              <div className="requestReviewHeading">
                <h3>
                  {market === "US"
                    ? "Mỹ"
                    : market === "JP"
                      ? "Nhật Bản"
                      : "Hàn Quốc"}{" "}
                  · {items.length} món
                </h3>
                <button
                  type="button"
                  className="textbutton"
                  disabled={frozen || Boolean(attempt)}
                  onClick={() => moveStep(0)}
                >
                  Chỉnh sửa
                </button>
              </div>
              <ul>
                {items.map((item, index) => (
                  <li key={index}>
                    <strong>{item.content || "Sản phẩm từ ảnh"}</strong>
                    <span>
                      Số lượng: {item.quantity} · Giá đã nhập:{" "}
                      {item.researchedVnd
                        ? `${Number(item.researchedVnd).toLocaleString("vi-VN")} ₫`
                        : "Chưa nhập"}{" "}
                      / sản phẩm · {item.weightLb || "Chưa rõ"} lb
                      {item.variant ? ` · ${item.variant}` : ""}
                      {item.condition
                        ? ` · ${item.condition === "new" ? "Hàng mới" : item.condition === "used" ? "Hàng đã qua sử dụng" : "Có thể xem cả hai"}`
                        : ""}
                    </span>
                  </li>
                ))}
              </ul>
              {images.length > 0 && <p>{images.length} ảnh sản phẩm</p>}
              <div className="requestReviewHeading">
                <h3>Thông tin thêm</h3>
                <button
                  type="button"
                  className="textbutton"
                  disabled={frozen || Boolean(attempt)}
                  onClick={() => moveStep(1)}
                >
                  Chỉnh sửa
                </button>
              </div>
              <dl>
                {notes && (
                  <>
                    <dt>Ghi chú</dt>
                    <dd>{notes}</dd>
                  </>
                )}
                {preferredStore && (
                  <>
                    <dt>Cửa hàng</dt>
                    <dd>{preferredStore}</dd>
                  </>
                )}
                {budget && (
                  <>
                    <dt>Ngân sách dự kiến</dt>
                    <dd>{Number(budget).toLocaleString("vi-VN")} ₫</dd>
                  </>
                )}
                {desiredBy && (
                  <>
                    <dt>Ngày mong muốn</dt>
                    <dd>
                      {desiredBy.split("-").reverse().join("/")} · Cần nhân viên
                      xác nhận.
                    </dd>
                  </>
                )}
              </dl>
              {!notes && !preferredStore && !budget && !desiredBy && (
                <p>Không có thông tin thêm.</p>
              )}
            </section>
          )}
          {attempt && attempt.images.some((image) => !image.uploaded) && (
            <section
              className="requestRecovery"
              aria-label="Khôi phục ảnh sản phẩm"
            >
              <h3>Tiếp tục tải ảnh sản phẩm</h3>
              <p>
                Nội dung lần thêm đã được giữ. Chọn đúng ảnh gốc cho từng món,
                rồi tiếp tục tải ảnh.
              </p>
              {attempt.images
                .filter((image) => !image.uploaded)
                .map((expected, imageIndex) => (
                  <div key={expected.operationId}>
                    <p>
                      Món {expected.itemIndex + 1} ·{" "}
                      {expected.name || `Ảnh ${imageIndex + 1}`} ·{" "}
                      {images.some((image) => recoveryMatch(expected, image))
                        ? "Ảnh gốc đã sẵn sàng"
                        : "Cần chọn lại ảnh gốc"}
                    </p>
                    <ProductComposer
                      key={`${ownerEpoch.current.version}:${expected.operationId}`}
                      value=""
                      onChange={() => {}}
                      readOnly
                      imageOnly
                      disabled={busy || imageReading}
                      limit={1}
                      images={images.filter((image) =>
                        recoveryMatch(expected, image),
                      )}
                      onReadingChange={setImageReading}
                      onImages={(selected) => {
                        const image = selected[0];
                        if (!image) {
                          setImages((current) =>
                            current.filter(
                              (actual) => !recoveryMatch(expected, actual),
                            ),
                          );
                          return;
                        }
                        if (image.hash !== expected.hash) {
                          setError(
                            "Ảnh vừa chọn khác ảnh gốc. Chọn lại đúng ảnh đã dùng cho lần thêm này.",
                          );
                          return;
                        }
                        setImages((current) => [
                          ...current.filter(
                            (actual) => !recoveryMatch(expected, actual),
                          ),
                          {
                            ...image,
                            id: expected.operationId,
                            line: expected.itemIndex,
                          },
                        ]);
                        setError("");
                      }}
                    />
                  </div>
                ))}
            </section>
          )}
          {attempt?.orderId &&
            attempt.images.some((image) => !image.uploaded) && (
              <aside
                className="requestRecovery"
                aria-label="Khôi phục món đã bỏ khỏi giỏ"
              >
                <p>
                  Nếu bạn đã bỏ món này khỏi giỏ, có thể khôi phục nội dung
                  thành bản nháp mới. Kiểm tra Đơn của tôi để tránh thêm lại món
                  đã mua.
                </p>
                <p>
                  Đơn trước đó không bị hủy. Bạn sẽ kiểm tra và tự thêm bản nháp
                  mới vào giỏ.
                </p>
                <button
                  type="button"
                  className="textbutton"
                  disabled={frozen}
                  onClick={() => void restoreMissingDraft()}
                >
                  Tạo bản nháp mới từ nội dung này
                </button>
              </aside>
            )}
          <div className="requestFinalActions">
            {!configured && (
              <p role="status">Chức năng gửi chưa được kích hoạt.</p>
            )}
            {attempt?.orderId && (
              <p className="requestRecovery" role="status">
                Yêu cầu đã lưu.{" "}
                {attempt.images.filter((x) => x.uploaded).length}/
                {attempt.images.length} ảnh đã tải.{" "}
                <Link to="/cart">Xem giỏ hàng</Link>
              </p>
            )}
            {pendingUnreadable && (
              <p className="error" role="alert">
                Chưa đọc được lần gửi trước.{" "}
                <Link to="/account">Kiểm tra đơn của bạn</Link> trước khi tiếp
                tục.
              </p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            {step > 0 && !attempt && (
              <button
                type="button"
                className="requestBack"
                disabled={frozen}
                onClick={() => moveStep(step - 1)}
              >
                ← Quay lại
              </button>
            )}
            {step < 2 && !attempt ? (
              <button
                type="submit"
                className="primary requestSubmit"
                disabled={frozen || pendingUnreadable}
              >
                Tiếp tục →
              </button>
            ) : (
              <button
                className="primary requestSubmit"
                disabled={
                  !configured ||
                  busy ||
                  imageReading ||
                  pendingUnreadable ||
                  Boolean(accountDraftChoice)
                }
              >
                {busy
                  ? "Đang thêm…"
                  : attempt?.orderId
                    ? "Tiếp tục tải ảnh"
                    : attempt
                      ? "Kiểm tra lại lần thêm"
                      : user
                        ? "Thêm vào giỏ hàng →"
                        : "Đăng nhập để thêm vào giỏ →"}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
