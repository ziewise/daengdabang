export const FREE_SHIPPING_THRESHOLD_KRW = 30_000;
export const BASE_SHIPPING_FEE_KRW = 3_000;
export const JEJU_SURCHARGE_KRW = 3_000;
export const ISLAND_SURCHARGE_KRW = 5_000;

export const CHECKOUT_DELIVERY_ZONES = ["mainland", "jeju", "island"] as const;
export type CheckoutDeliveryZone = typeof CHECKOUT_DELIVERY_ZONES[number];

export function isCheckoutDeliveryZone(value: unknown): value is CheckoutDeliveryZone {
    return typeof value === "string"
        && CHECKOUT_DELIVERY_ZONES.includes(value as CheckoutDeliveryZone);
}

export function baseShippingFee(subtotal: number): number {
    if (!Number.isFinite(subtotal) || subtotal <= 0) return 0;
    return subtotal >= FREE_SHIPPING_THRESHOLD_KRW ? 0 : BASE_SHIPPING_FEE_KRW;
}

export function deliveryZoneSurcharge(zone: CheckoutDeliveryZone): number {
    if (zone === "jeju") return JEJU_SURCHARGE_KRW;
    if (zone === "island") return ISLAND_SURCHARGE_KRW;
    return 0;
}

export function checkoutShippingFee(subtotal: number, zone: CheckoutDeliveryZone = "mainland"): number {
    return baseShippingFee(subtotal) + deliveryZoneSurcharge(zone);
}

/** Only current, approved supplier items use this estimate. */
export function isRuffwearOrderItem(p: {
    brandEn?: string; supplierCatalogSource?: string; supplierGoodsNo?: string;
    supplierCatalogHistorical?: boolean;
}): boolean {
    return p.brandEn === "Ruffwear" && p.supplierCatalogSource === "jsk_approved_account"
        && Boolean(p.supplierGoodsNo) && !p.supplierCatalogHistorical;
}

export function ruffwearDeliveryNote(locale: string, compact = false): string {
    if (locale === "en") return compact
        ? "Ruffwear · Estimated delivery within 2 business days if paid by 2 PM KST, or 3 after cutoff. Excludes weekends and Korean holidays."
        : "Ruffwear · Estimated delivery within 2 business days for payments completed by 2 PM KST, or 3 after cutoff. Weekend and Korean holiday payments join the next business day’s batch. Supplier stock and carrier delays may affect delivery.";
    return compact
        ? "러프웨어 · 오후 2시까지 결제 시 2영업일 이내, 이후 3영업일 이내 도착 예정 (토·일·공휴일 제외)"
        : "러프웨어는 영업일 오후 2시(한국 시간)까지 결제 완료 시 2영업일 이내, 이후에는 3영업일 이내 도착 예정입니다. 토·일·공휴일 결제 건은 다음 영업일에 취합하며 공급처 재고와 택배 사정에 따라 달라질 수 있습니다.";
}
