export const STANDARD_SHIPPING_FEE = 49;
export const FREE_SHIPPING_THRESHOLD = 500;

export type ShippingCalculation = {
  priorOrderCount: number;
  isFirstOrderFree: boolean;
  isAboveFreeThreshold: boolean;
  isFreeShipping: boolean;
  freeShippingThreshold: number;
  amountRemainingForFreeShipping: number;
  shippingFee: number;
};

/**
 * Calculates order shipping charges:
 * - First non-cancelled order for an account: Free shipping (Rs 0)
 * - Subsequent orders with subtotal >= Rs 500: Free shipping (Rs 0)
 * - Subsequent orders under Rs 500: Standard Rs 49 shipping
 */
export function calculateShippingCost(
  priorOrderCount: number,
  orderSubtotal = 0
): ShippingCalculation {
  const safeCount = Math.max(0, Math.floor(Number(priorOrderCount || 0)));
  const safeSubtotal = Math.max(0, Number(orderSubtotal || 0));
  const isFirstOrderFree = safeCount === 0;
  const isAboveFreeThreshold = safeSubtotal >= FREE_SHIPPING_THRESHOLD;
  const isFreeShipping = isFirstOrderFree || isAboveFreeThreshold;
  const amountRemainingForFreeShipping = isFreeShipping
    ? 0
    : Math.max(0, Math.round((FREE_SHIPPING_THRESHOLD - safeSubtotal) * 100) / 100);

  return {
    priorOrderCount: safeCount,
    isFirstOrderFree,
    isAboveFreeThreshold,
    isFreeShipping,
    freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
    amountRemainingForFreeShipping,
    shippingFee: isFreeShipping ? 0 : STANDARD_SHIPPING_FEE,
  };
}
