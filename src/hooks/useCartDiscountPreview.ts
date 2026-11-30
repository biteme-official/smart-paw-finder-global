import { useEffect, useState } from 'react';
import { fetchCartDiscountPreview, type CartDiscountPreview } from '@/lib/shopify';

interface PreviewItem {
  variantId: string;
  quantity: number;
}

/**
 * 장바구니 상품으로 Shopify 할인 미리보기를 받는다 (결제 화면과 같은 계산).
 * enabled=false거나, 실패했거나, 지금 장바구니와 다른 내용의 결과면 null — 화면은 기존처럼 정가를 보여준다.
 * 수량을 연달아 바꿔도 마지막 상태로 한 번만 요청한다.
 */
export function useCartDiscountPreview(items: PreviewItem[], enabled: boolean): CartDiscountPreview | null {
  const [result, setResult] = useState<{ key: string; preview: CartDiscountPreview | null } | null>(null);
  const key = enabled ? items.map((i) => `${i.variantId}:${i.quantity}`).join(',') : '';

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const requestItems = key.split(',').map((pair) => {
      const idx = pair.lastIndexOf(':');
      return { variantId: pair.slice(0, idx), quantity: Number(pair.slice(idx + 1)) };
    });
    const timer = setTimeout(() => {
      fetchCartDiscountPreview(requestItems)
        .then((preview) => {
          if (!cancelled) setResult({ key, preview });
        })
        .catch((err) => {
          console.warn('[CartDiscountPreview] failed, showing list prices', err);
          if (!cancelled) setResult({ key, preview: null });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  return key && result?.key === key ? result.preview : null;
}
