import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { ChevronLeft, Loader2, Truck, CreditCard, AlertTriangle, PartyPopper } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useCartStore } from '@/stores/cartStore';
import { useAuthStore } from '@/stores/authStore';
import { formatPrice, EMAIL_POPUP_PLACEHOLDER_CODE } from '@/lib/shopify';
import { isLoggedIn as isCustomerLoggedIn } from '@/lib/customer-auth';
import { fetchCustomerAccount } from '@/lib/customer-account';
import { toast } from 'sonner';
import { decorateWithGaLinker, appendUtmToUrl } from '@/lib/browser-utils';
import { IS_B2C_SITE } from '@/lib/site';
import { useCartDiscountPreview } from '@/hooks/useCartDiscountPreview';
import { SubscribeNudge } from '@/components/subscribe/SubscribeNudge';
import { getSubscribeSettings, resolveOffer, wasSubscribeRequested } from '@/lib/subscribe-offer';
import type { SignupOffer } from '@/lib/klaviyo';
import type { EmailPopupConfig } from '@/lib/shopify';

const B2B_MIN_ORDER = 300;
const SHIPPING_THRESHOLD = 75;
const SHIPPING_OVER = 0;
const SHIPPING_UNDER = 30;
// B2C 체크아웃 직전 구독 유도 창 — 방문(탭 세션)당 1회
const CHECKOUT_NUDGE_SESSION_KEY = 'bm_subscribe_nudge_checkout_v1';

function takeCheckoutNudgeSlot(): boolean {
  try {
    if (sessionStorage.getItem(CHECKOUT_NUDGE_SESSION_KEY)) return false;
    sessionStorage.setItem(CHECKOUT_NUDGE_SESSION_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

interface NudgeCustomer {
  email: string | null;
  subscribed: boolean;
  hasOrders: boolean;
}

export default function Checkout() {
  const navigate = useNavigate();
  const location = useLocation();
  const { items: allItems, isLoading, createCheckout } = useCartStore();
  const isB2B = useAuthStore((s) => s.isB2B);
  const isLoggedIn = useAuthStore((s) => s.isLoggedIn);

  const selectedVariantIds: string[] | undefined = location.state?.selectedVariantIds;
  const items = useMemo(() => {
    if (!selectedVariantIds || selectedVariantIds.length === 0) return allItems;
    return allItems.filter(item => selectedVariantIds.includes(item.variantId));
  }, [allItems, selectedVariantIds]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [customerCountry, setCustomerCountry] = useState<string | null>(null);
  const [countryLoading, setCountryLoading] = useState(true);
  // B2C 구독 유도 창: 로그인 고객 정보(비로그인은 null)
  const [nudgeCustomer, setNudgeCustomer] = useState<NudgeCustomer | null>(null);
  const [nudge, setNudge] = useState<{ settings: EmailPopupConfig; offer: SignupOffer } | null>(null);

  useEffect(() => {
    if (isLoggedIn && isCustomerLoggedIn()) {
      fetchCustomerAccount()
        .then((data) => {
          setCustomerCountry(data?.defaultAddress?.country || null);
          setNudgeCustomer({
            email: data?.emailAddress || null,
            subscribed: data?.emailMarketingState === 'SUBSCRIBED' || data?.emailMarketingState === 'PENDING',
            hasOrders: (data?.orders?.length ?? 0) > 0,
          });
        })
        .catch(() => setCustomerCountry(null))
        .finally(() => setCountryLoading(false));
    } else {
      setCountryLoading(false);
    }
  }, [isLoggedIn]);

  // B2C: 체크아웃 직전 구독 유도 (비로그인 포함). 이미 동의한 로그인 고객·B2B·이 브라우저에서 신청함·이번 방문에 이미 띄움이면 생략
  useEffect(() => {
    if (!IS_B2C_SITE || countryLoading || isB2B || allItems.length === 0) return;
    if (nudgeCustomer?.subscribed || wasSubscribeRequested()) return;
    let cancelled = false;
    getSubscribeSettings().then((settings) => {
      if (cancelled || !settings.checkoutNudge || !takeCheckoutNudgeSlot()) return;
      setNudge({ settings, offer: resolveOffer(settings, !!nudgeCustomer?.hasOrders) });
    });
    return () => { cancelled = true; };
  }, [countryLoading, isB2B, nudgeCustomer, allItems.length]);

  useEffect(() => {
    if (allItems.length === 0) navigate('/');
  }, [allItems.length, navigate]);

  const subtotal = items.reduce((sum, item) => sum + parseFloat(item.price.amount) * item.quantity, 0);
  // B2C: Shopify 할인 미리보기(블프 등 자동 할인·쿠폰) — 결제 화면과 같은 금액
  const discountPreview = useCartDiscountPreview(items, IS_B2C_SITE);
  const totalSavings = discountPreview?.totalSavings ?? 0;
  // Shopify 무료배송 기준은 할인 후 금액으로 판단한다
  const discountedSubtotal = Math.max(subtotal - totalSavings, 0);
  // B2C: 팝업에서 복사한 쿠폰 코드는 결제 화면을 만들 때 붙는다 — 미리 안내만 한다
  const rawPendingCode = useMemo(() => {
    if (!IS_B2C_SITE) return null;
    try {
      const code = localStorage.getItem('affiliate_discount');
      // createStorefrontCheckout이 빼는 코드(BUSINESS)와 미리보기 자리표시 코드는 안내하지 않는다
      if (!code || ['BUSINESS', EMAIL_POPUP_PLACEHOLDER_CODE].includes(code.toUpperCase())) return null;
      return code;
    } catch {
      return null;
    }
  }, []);
  // 미리보기에 이미 할인 줄로 나온 쿠폰이면 "결제 때 적용" 안내는 빼서 중복을 없앤다
  const pendingCode = rawPendingCode && discountPreview?.discounts.some(
    (d) => d.title.toUpperCase() === rawPendingCode.toUpperCase()
  ) ? null : rawPendingCode;
  const currencyCode = items[0]?.price.currencyCode || 'USD';

  const isKorean = customerCountry === 'KR';
  const shipping = isKorean ? 0 : (discountedSubtotal >= SHIPPING_THRESHOLD ? SHIPPING_OVER : SHIPPING_UNDER);
  const total = discountedSubtotal + shipping;

  const b2bEligible = subtotal >= B2B_MIN_ORDER;

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const lineItems = items.map((item) => ({
        variantId: item.variantId,
        quantity: item.quantity,
      }));
      const checkoutUrl = await createCheckout(lineItems);
      if (checkoutUrl) {
        // GA4 purchase attribution: 결제 전 구매 데이터를 저장해
        // CheckoutReturn에서 biteme.one 세션 기준으로 purchase 이벤트 발사
        try {
          const ga4Items = items.map(item => ({
            item_id: item.product.node.id,
            item_name: item.product.node.title,
            item_brand: item.product.node.vendor,
            item_category: item.product.node.productType,
            item_variant: item.variantTitle !== 'Default Title' ? item.variantTitle : undefined,
            price: parseFloat(item.price.amount),
            quantity: item.quantity,
          }));
          sessionStorage.setItem('bm_pending_purchase', JSON.stringify({
            txnId: `BM_${Date.now()}`,
            items: ga4Items,
            currency: currencyCode,
            value: Math.round(total * 100) / 100,
            shipping: Math.round(shipping * 100) / 100,
          }));
        } catch {}
        window.location.href = decorateWithGaLinker(appendUtmToUrl(checkoutUrl));
      }
    } catch (err) {
      console.error('Checkout error:', err);
      toast.error('Failed to proceed to checkout. Please try again.', { position: 'top-center' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background pb-32">
      <header className="sticky top-0 z-50 bg-background border-b border-border">
        <div className="max-w-lg mx-auto flex items-center px-4 h-14">
          <button onClick={() => navigate(-1)} className="p-2 -ml-2">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <h1 className="flex-1 text-center font-semibold">Order Summary</h1>
          <div className="w-9" />
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 py-6 space-y-6">
        {isB2B && !b2bEligible && (
          <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-4 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                Minimum order of {formatPrice(B2B_MIN_ORDER.toString(), currencyCode)} required for B2B pricing
              </p>
              <p className="text-xs text-amber-600 dark:text-amber-500 mt-1">
                Add {formatPrice((B2B_MIN_ORDER - subtotal).toFixed(2), currencyCode)} more to unlock your {Math.round(useAuthStore.getState().b2bDiscountRate * 100)}% B2B discount at checkout.
              </p>
            </div>
          </div>
        )}

        <div className="bg-card rounded-xl border border-border p-4">
          <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-muted-foreground" />
            Order Summary
          </h2>
          <div className="space-y-2">
            {items.map((item) => (
              <div key={item.variantId} className="flex items-center gap-3">
                {item.product.node.images?.edges?.[0]?.node && (
                  <img
                    src={item.product.node.images.edges[0].node.url}
                    alt={item.product.node.title}
                    className="w-12 h-12 rounded-lg object-cover"
                  />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate">{item.product.node.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.variantTitle !== 'Default Title' && item.selectedOptions.map((o) => o.value).join(' / ')}
                    {' '}x{item.quantity}
                  </p>
                </div>
                {(() => {
                  const linePreview = discountPreview?.lines[item.variantId];
                  if (linePreview && linePreview.discounted < linePreview.original - 0.004) {
                    return (
                      <div className="text-right" translate="no">
                        <p className="text-xs text-muted-foreground line-through">
                          {formatPrice(linePreview.original.toFixed(2), item.price.currencyCode)}
                        </p>
                        <p className="text-sm font-semibold">
                          {formatPrice(linePreview.discounted.toFixed(2), item.price.currencyCode)}
                        </p>
                      </div>
                    );
                  }
                  return (
                    <span className="text-sm font-semibold text-right" translate="no">
                      {formatPrice((parseFloat(item.price.amount) * item.quantity).toFixed(2), item.price.currencyCode)}
                    </span>
                  );
                })()}
              </div>
            ))}
          </div>
          <div className="border-t border-border mt-3 pt-3 space-y-1">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Subtotal</span>
              <span translate="no">{formatPrice(subtotal.toFixed(2), currencyCode)}</span>
            </div>
            {discountPreview?.discounts.map((d) => (
              <div key={d.title} className="flex justify-between text-sm text-green-700">
                <span translate="no">{d.title}</span>
                <span translate="no">-{formatPrice(d.amount.toFixed(2), currencyCode)}</span>
              </div>
            ))}
            {totalSavings > 0 && (
              <div className="flex justify-between text-sm font-semibold text-green-700">
                <span>Total savings</span>
                <span translate="no">-{formatPrice(totalSavings.toFixed(2), currencyCode)}</span>
              </div>
            )}
            {pendingCode && (
              <p className="text-xs font-medium text-orange-700" translate="no">
                {pendingCode} will be applied at checkout
              </p>
            )}
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground flex items-center gap-1">
                <Truck className="h-3.5 w-3.5" />Shipping
              </span>
              {countryLoading ? (
                <span className="text-xs text-muted-foreground">...</span>
              ) : isKorean ? (
                <span className="text-sm font-medium text-green-600">Free</span>
              ) : (
                <span translate="no">{formatPrice(shipping.toFixed(2), currencyCode)}</span>
              )}
            </div>
            {!countryLoading && !isKorean && !isB2B && (() => {
              const progress = Math.min((discountedSubtotal / SHIPPING_THRESHOLD) * 100, 100);
              const remaining = SHIPPING_THRESHOLD - discountedSubtotal;
              const qualifies = discountedSubtotal >= SHIPPING_THRESHOLD;
              return (
                <div className={`rounded-lg p-3 mt-2 ${qualifies ? 'bg-green-50 border border-green-200 dark:bg-green-950/30 dark:border-green-800' : 'bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200 dark:from-amber-950/30 dark:to-orange-950/30 dark:border-amber-800'}`}>
                  <div className="flex items-center gap-2 mb-1.5">
                    {qualifies ? (
                      <PartyPopper className="h-3.5 w-3.5 text-green-600 flex-shrink-0" />
                    ) : (
                      <Truck className="h-3.5 w-3.5 text-amber-600 flex-shrink-0" />
                    )}
                    {qualifies ? (
                      <span className="text-xs font-bold text-green-600">Free Shipping Unlocked!</span>
                    ) : (
                      <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                        Add <span className="text-primary font-bold">{formatPrice(remaining.toFixed(2), currencyCode)}</span> more for <span className="font-bold">Free Shipping!</span>
                      </span>
                    )}
                  </div>
                  <div className="relative w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ease-out ${qualifies ? 'bg-green-500' : 'bg-gradient-to-r from-amber-400 to-orange-500'}`}
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <div className="flex justify-between mt-1">
                    <span className="text-[10px] text-muted-foreground">{formatPrice(discountedSubtotal.toFixed(2), currencyCode)}</span>
                    <span className="text-[10px] text-muted-foreground">{formatPrice(SHIPPING_THRESHOLD.toString(), currencyCode)}</span>
                  </div>
                </div>
              );
            })()}
            {isB2B && b2bEligible && (
              <div className="flex justify-between text-sm text-green-600">
                <span>B2B Discount ({Math.round(useAuthStore.getState().b2bDiscountRate * 100)}%)</span>
                <span translate="no">Applied at checkout</span>
              </div>
            )}
            <div className="flex justify-between text-base font-bold pt-1 border-t border-border">
              <span>Total</span>
              <span translate="no">{formatPrice(total.toFixed(2), currencyCode)}</span>
            </div>
          </div>
        </div>
      </main>

      <div className="fixed bottom-0 left-0 right-0 bg-background border-t border-border p-4 z-40">
        <div className="max-w-lg mx-auto">
          <Button
            onClick={handleSubmit}
            disabled={isSubmitting || isLoading}
            className="w-full h-12 text-base font-semibold"
          >
            {isSubmitting || isLoading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Processing...
              </>
            ) : (
              <>Proceed to Payment — {formatPrice(total.toFixed(2), currencyCode)}</>
            )}
          </Button>
        </div>
      </div>
      {nudge && (
        <SubscribeNudge
          settings={nudge.settings}
          offer={nudge.offer}
          source="checkout"
          accountEmail={nudgeCustomer?.email}
          onDismiss={() => setNudge(null)}
          onDone={() => setNudge(null)}
        />
      )}
    </div>
  );
}
