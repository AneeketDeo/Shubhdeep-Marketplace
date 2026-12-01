export const STANDARD_SHIPPING_FEE = 49;

export type ShippingCalculation = {
  priorOrderCount: number;
  isFirstOrderFree: boolean;
  shippingFee: number;
};

export function calculateShippingCost(priorOrderCount: number): ShippingCalculation {
  const safeCount = Math.max(0, Math.floor(Number(priorOrderCount || 0)));
  const isFirstOrderFree = safeCount === 0;
  return {
    priorOrderCount: safeCount,
    isFirstOrderFree,
    shippingFee: isFirstOrderFree ? 0 : STANDARD_SHIPPING_FEE,
  };
}
