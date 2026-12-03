import { Star, ShoppingCart, Heart } from "lucide-react";
import { ShopifyProduct, formatPrice } from "@/lib/shopify";
import { Button } from "@/components/ui/button";
import { useProductReviewSummary } from "@/hooks/useProductReview";
import { useFavoriteAction } from "@/hooks/useFavoriteAction";
import { useAuthStore } from "@/stores/authStore";
import { useAutoDiscounts } from "@/lib/autoDiscount";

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

function StarRow({ avgRating, count }: { avgRating: number; count: number }) {
  const rounded = Math.round(avgRating);
  return (
    <div className="flex items-center gap-1 mb-1">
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

  return (
    <div
      onClick={onClick}
      className="bg-card rounded-xl border border-border overflow-hidden shadow-sm hover:shadow-md transition-all cursor-pointer group"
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
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#B2EE2B] text-[#111111] leading-tight">
                -{discountPercent}%
              </span>
            )}
          </div>
        )}

        {/* 행사 배지: 이미지 오른쪽 아래 원형 */}
        {showDiscount && eventDiscount && (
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
      <div className="p-3">
        {count > 0 && <StarRow avgRating={avgRating} count={count} />}

        <h3 className="text-xs font-medium text-foreground line-clamp-2 mb-2 min-h-[32px]">
          {product.node.title}
        </h3>

        <div className="flex items-center justify-between gap-1">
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
