import { Star, ShoppingCart, Heart } from "lucide-react";
import { ShopifyProduct, formatPrice } from "@/lib/shopify";
import { Button } from "@/components/ui/button";
import { useProductReviewSummary } from "@/hooks/useProductReview";
import { useFavoriteAction } from "@/hooks/useFavoriteAction";
import { useAuthStore } from "@/stores/authStore";
import { useAutoDiscounts } from "@/lib/autoDiscount";
import { IS_B2C_SITE } from "@/lib/site";

export interface ProductCardBadge {
  label: string;
  className: string;
}

interface ProductCardProps {
  product: ShopifyProduct;
  badge?: ProductCardBadge;
  onAddToCart: (e: React.MouseEvent) => void;
  onClick: () => void;
  isSoldOut?: boolean;
}

function ChristmasTreeIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M12 1.5l1.1 2.2 2.4.3-1.8 1.6.5 2.4L12 6.8 9.8 8l.5-2.4L8.5 4l2.4-.3z" fill="#FFD43B" />
      <path d="M12 6.5l4.5 5.5h-2.2l4.2 5H5.5l4.2-5H7.5z" fill="#2FA84F" stroke="#fff" strokeWidth="0.8" strokeLinejoin="round" />
      <rect x="10.5" y="17" width="3" height="4" rx="0.5" fill="#8B5A2B" />
    </svg>
  );
}

function StarRow({ avgRating, count }: { avgRating: number; count: number }) {
  const rounded = Math.round(avgRating);
  return (
    <div className="flex items-center gap-1 h-4 mb-1">
      <div className="flex gap-0.5">
        {[1, 2, 3, 4, 5].map((s) => (
          <Star
            key={s}
            className={`h-4 w-4 ${rounded >= s ? "fill-yellow-400 text-yellow-400" : "fill-gray-200 text-gray-200"}`}
          />
        ))}
      </div>
      <span className="text-xs text-muted-foreground font-medium">({count})</span>
    </div>
  );
}

export function ProductCard({ product, badge, onAddToCart, onClick, isSoldOut = false }: ProductCardProps) {
  const { toggleFavorite, checkFavorite } = useFavoriteAction();
  const numericId = product.node.id.split("/").pop() ?? "";
  const { avgRating, count } = useProductReviewSummary(numericId);
  const isB2B = useAuthStore((s) => s.isB2B);
  const b2bDiscountRate = useAuthStore((s) => s.b2bDiscountRate);
  const autoDiscounts = useAutoDiscounts();

  const image = product.node.images.edges[0]?.node;
  const price = product.node.priceRange.minVariantPrice;
  const originalAmt = parseFloat(price.amount);

  // 최저가 옵션 기준. 일반 고객(비로그인 포함)은 Shopify 자동 할인(블프 등),
  // B2B 고객은 도매 할인에 자동 할인을 겹친 합산 할인율 (결제와 같은 계산).
  const minVariant = product.node.variants?.edges?.find(({ node }) => node.price.amount === price.amount)?.node;
  const rate = autoDiscounts.displayRate(isB2B, b2bDiscountRate, minVariant?.id, product.node.id);
  const showDiscount = rate > 0 && !isSoldOut;
  const eventDiscount = autoDiscounts.find(minVariant?.id, product.node.id);
  const saleAmt = (originalAmt * (1 - rate)).toFixed(2);
  const discountPercent = Math.round(rate * 100);
  // 미국 B2C몰의 크리스마스 행사(배지 CHRISTMAS) 상품만 크리스마스 색 배지로 표시 (B2B 사이트는 기존 디자인)
  const isChristmas = IS_B2C_SITE && (eventDiscount?.badge.toUpperCase().startsWith("CHRISTMAS") ?? false);

  return (
    <div
      onClick={onClick}
      className="h-full flex flex-col bg-card rounded-xl border border-border overflow-hidden shadow-sm hover:shadow-md transition-all cursor-pointer group"
    >
      {/* Image */}
      <div className="aspect-square bg-secondary relative overflow-hidden">
        {image ? (
          <img
            src={image.url}
            alt={image.altText || product.node.title}
            className={`w-full h-full object-cover group-hover:scale-105 transition-transform duration-300 ${isSoldOut ? "opacity-50" : ""}`}
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground text-xs">
            No Image
          </div>
        )}

        {/* Top-left badges: 기존 배지 + 할인 시 -N% */}
        {(badge || showDiscount) && (
          <div className="absolute top-2 left-2 z-10 flex flex-col items-start gap-1">
            {badge && (
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-sm ${badge.className}`}>
                {badge.label}
              </span>
            )}
            {showDiscount && (
              <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full leading-tight ${isChristmas ? "bg-[#16752E] text-white" : "bg-[#B2EE2B] text-[#111111]"}`}>
                -{discountPercent}%
              </span>
            )}
          </div>
        )}

        {/* 크리스마스 행사 배지: 레드 원형 + 트리 아이콘 + CHRISTMAS / SALE */}
        {showDiscount && isChristmas && (
          <span className="absolute bottom-2 right-2 z-10 flex h-10 w-10 flex-col items-center justify-center rounded-full bg-[#C90000] text-center font-extrabold leading-[1.05] text-white text-[6px] tracking-tight md:h-[46px] md:w-[46px] md:text-[7px]">
            <ChristmasTreeIcon className="mb-px h-2.5 w-2.5 md:h-3 md:w-3" />
            <span>CHRISTMAS</span>
            <span>SALE</span>
          </span>
        )}

        {/* 행사 배지: 이미지 오른쪽 아래 원형 */}
        {showDiscount && eventDiscount && !isChristmas && (
          <span className={`absolute bottom-2 right-2 z-10 flex flex-col h-12 w-12 items-center justify-center rounded-full bg-[#111111] text-center font-extrabold leading-[1.1] text-[#B2EE2B] md:h-14 md:w-14 ${eventDiscount.badge.split(' ').some((w) => w.length > 6) ? "text-[7px] md:text-[8px]" : "text-[9px] md:text-[10px]"}`}>
            {eventDiscount.badge.split(' ').map((w) => <span key={w}>{w}</span>)}
          </span>
        )}

        {/* Heart */}
        <button
          onClick={(e) => { e.stopPropagation(); toggleFavorite(product.node.handle); }}
          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white/80 backdrop-blur-sm flex items-center justify-center hover:bg-white transition-colors z-10"
        >
          <Heart className={`h-3.5 w-3.5 ${checkFavorite(product.node.handle) ? "fill-red-500 text-red-500" : "text-muted-foreground"}`} />
        </button>

        {/* Sold out overlay */}
        {isSoldOut && (
          <div className="absolute inset-0 flex items-center justify-center z-10">
            <span className="bg-transparent text-gray-700 text-base font-extrabold uppercase tracking-wider">
              Sold Out
            </span>
          </div>
        )}
      </div>

      {/* Body */}
      {/* Fixed-height star row + 2-line title keep every card the same height; price row is pinned to the bottom. */}
      <div className="p-3 flex flex-col flex-1">
        {count > 0 ? <StarRow avgRating={avgRating} count={count} /> : <div className="h-4 mb-1" aria-hidden />}

        <h3 className="text-xs leading-4 font-medium text-foreground line-clamp-2 mb-2 h-8">
          {product.node.title}
        </h3>

        <div className="mt-auto flex items-center justify-between gap-1">
          <div className={`flex flex-wrap items-baseline gap-x-1 gap-y-0.5 min-w-0 ${isSoldOut ? "opacity-40" : ""}`}>
            {showDiscount ? (
              <>
                <span className="text-sm font-bold text-red-500 leading-none" translate="no">
                  {formatPrice(saleAmt, price.currencyCode)}
                </span>
                <span className="text-[11px] text-muted-foreground line-through leading-none" translate="no">
                  {formatPrice(price.amount, price.currencyCode)}
                </span>
              </>
            ) : (
              <span className="text-sm font-bold text-foreground leading-none" translate="no">
                {formatPrice(price.amount, price.currencyCode)}
              </span>
            )}
          </div>
          <Button
            size="sm"
            onClick={(e) => { e.stopPropagation(); onAddToCart(e); }}
            disabled={isSoldOut}
            className="h-8 w-8 p-0 flex-shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/80 disabled:opacity-40"
          >
            <ShoppingCart className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
