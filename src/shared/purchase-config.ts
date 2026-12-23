import { useEffect, useState } from "react";
import { callService } from "./firebase";
import type { ManualPurchaseConfig } from "../../packages/domain/us-purchase";
export type PublicPurchaseConfig = Pick<
  ManualPurchaseConfig,
  | "usdRateVnd"
  | "serviceFeeVnd"
  | "shippingPerLbVnd"
  | "messengerUrl"
  | "zaloUrl"
> & { checkoutReady: boolean };
export function usePurchaseConfig() {
  const [config, setConfig] = useState<PublicPurchaseConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const online = () => setAttempt((value) => value + 1);
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void callService<PublicPurchaseConfig | null>(
      "publicPurchaseConfig",
      {},
      "inline",
    )
      .then(
        (value) => {
          if (active) setConfig(value);
        },
        () => {
          if (active) setConfig(null);
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  return { config, loading, retry: () => setAttempt((value) => value + 1) };
}
