import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { doc, getDocFromServer } from "firebase/firestore";
import { catalogSelectionSchema } from "../../../packages/domain/catalog-checkout";
import { auth, db } from "../../shared/firebase";
import { useCart } from "../cart/cart-store";
import { admitAskCartSelection, stageAskRequest } from "./purchase-entry";
import type { CommerceMutation } from "./Commerce";

export function usePurchaseEntry(
  setError: (message: string) => void,
  language: "vi" | "en" = "vi",
  hasReferencePhotos: () => boolean = () => false,
) {
  const cart = useCart(),
    navigate = useNavigate(),
    flight = useRef(false);
  const current = useRef(cart),
    generation = useRef(0),
    mounted = useRef(true);
  current.current = cart;
  useEffect(() => {
    mounted.current = true;
    const unsubscribe = auth
      ? onAuthStateChanged(auth, () => {
          ++generation.current;
        })
      : undefined;
    return () => {
      mounted.current = false;
      ++generation.current;
      unsubscribe?.();
    };
  }, []);
  return async (input: CommerceMutation, admit: () => boolean = () => true) => {
    const vi = language === "vi";
    if (
      flight.current ||
      current.current.busy ||
      current.current.pending ||
      current.current.loading
    ) {
      setError(
        vi
          ? "Giỏ đang xử lý. Kiểm tra giỏ rồi thử lại."
          : "Your cart is processing. Check the cart before trying again.",
      );
      return false;
    }
    const uid = auth?.currentUser?.uid ?? null,
      epoch = generation.current;
    const owns = () =>
      admit() &&
      mounted.current &&
      generation.current === epoch &&
      (auth?.currentUser?.uid ?? null) === uid &&
      (current.current.user?.uid ?? null) === uid;
    if (!owns()) return false;
    flight.current = true;
    setError("");
    try {
      if (input.action === "submitRequest") {
        if (hasReferencePhotos()) {
          setError(
            vi
              ? "Mở biểu mẫu mua hộ và chọn lại ảnh trước khi thêm món vào giỏ."
              : "Open the request form and reselect your photos before adding items to cart.",
          );
          return false;
        }
        const target = stageAskRequest(sessionStorage, uid, input.payload);
        if (!owns()) return false;
        navigate(target);
        return true;
      }
      if (input.action !== "catalogCheckout" || !db) return false;
      const selection = catalogSelectionSchema.parse(input.payload);
      const product = await getDocFromServer(
        doc(db, "products", selection.productId),
      );
      if (!owns()) return false;
      const item = admitAskCartSelection(
        product.data(),
        selection,
        crypto.randomUUID(),
      );
      const added = await current.current.change({
        action: "merge",
        items: [item],
      });
      if (!owns()) return false;
      if (!added) {
        setError(
          vi
            ? "Chưa xác nhận được lần thêm vào giỏ. Mở giỏ để kiểm tra trước khi thêm lại."
            : "Adding to cart is not confirmed. Open the cart to check before adding again.",
        );
        return false;
      }
      navigate("/cart");
      return true;
    } catch {
      if (owns())
        setError(
          vi
            ? "Chưa chuyển được lựa chọn. Kiểm tra kết nối, sản phẩm và bản nháp rồi thử lại."
            : "The selection could not be transferred. Check your connection, product and draft, then try again.",
        );
      return false;
    } finally {
      flight.current = false;
    }
  };
}
