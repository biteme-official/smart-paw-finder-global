import { formatPrice } from '@/lib/shopify';
import { useAuthStore } from '@/stores/authStore';
import { useAutoDiscounts } from '@/lib/autoDiscount';
import { IS_B2C_SITE } from '@/lib/site';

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
  // 미국 B2C몰의 크리스마스 행사(배지 CHRISTMAS…) 상품은 상품 카드와 같은 크리스마스 색 (B2B 사이트는 기존 디자인)
  const isChristmas = IS_B2C_SITE && (eventDiscount?.badge.toUpperCase().startsWith('CHRISTMAS') ?? false);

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
        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-extrabold tracking-wide ${isChristmas ? "bg-[#C90000] text-white" : "bg-[#111111] text-[#B2EE2B]"}`}>
          {eventDiscount.badge}
        </span>
      )}
      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-extrabold ${isChristmas ? "bg-[#16752E] text-white" : "bg-[#B2EE2B] text-[#111111]"}`}>
        -{discountPercent}%
      </span>
    </span>
  );
}

export function getB2BPrice(amount: string): string {
  const rate = useAuthStore.getState().b2bDiscountRate;
  return (parseFloat(amount) * (1 - rate)).toFixed(2);
}
