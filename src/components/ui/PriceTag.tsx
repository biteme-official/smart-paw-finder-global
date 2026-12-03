import { formatPrice } from '@/lib/shopify';
import { useAuthStore } from '@/stores/authStore';
import { useAutoDiscounts } from '@/lib/autoDiscount';

interface PriceTagProps {
  amount: string;
  currencyCode: string;
  className?: string;
  originalClassName?: string;
  /** 옵션 ID — 자동 할인(블프 등) 표시용 */
  variantId?: string;
  /** 상품 ID — 상품 전체에 걸린 자동 할인 표시용 */
  productId?: string;
}

export function PriceTag({ amount, currencyCode, className = '', originalClassName = '', variantId, productId }: PriceTagProps) {
  const isB2B = useAuthStore((s) => s.isB2B);
  const discountRate = useAuthStore((s) => s.b2bDiscountRate);
  const autoDiscounts = useAutoDiscounts();
  const eventDiscount = autoDiscounts.find(variantId, productId);

  // 일반 고객(비로그인 포함)은 자동 할인, 도매 고객은 도매 할인 + 자동 할인 합산
  const rate = autoDiscounts.displayRate(isB2B, discountRate, variantId, productId);

  if (!rate) {
    return <span className={className} translate="no">{formatPrice(amount, currencyCode)}</span>;
  }

  const discounted = (parseFloat(amount) * (1 - rate)).toFixed(2);
  const discountPercent = Math.round(rate * 100);

  return (
    <span className="inline-flex flex-wrap items-baseline gap-1.5">
      <span className={`${className} !text-red-500`} translate="no">
        {formatPrice(discounted, currencyCode)}
      </span>
      <span className={`line-through text-muted-foreground ${originalClassName}`} translate="no">
        {formatPrice(amount, currencyCode)}
      </span>
      {eventDiscount && (
        <span className="inline-flex items-center rounded-full bg-[#111111] px-2 py-0.5 text-xs font-extrabold tracking-wide text-[#B2EE2B]">
          {eventDiscount.badge}
        </span>
      )}
      <span className="inline-flex items-center rounded-full bg-[#B2EE2B] px-2 py-0.5 text-xs font-extrabold text-[#111111]">
        -{discountPercent}%
      </span>
    </span>
  );
}

export function getB2BPrice(amount: string): string {
  const rate = useAuthStore.getState().b2bDiscountRate;
  return (parseFloat(amount) * (1 - rate)).toFixed(2);
}
