import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { fetchCollectionProductIds } from "@/lib/shopify";
import { useAuthStore } from "@/stores/authStore";

/** 도매 고객에게만 — 푸드가 있으면 북미·유럽 직배송이 안 된다고 알린다 (실제 차단은 Shopify 결제 단계) */
export function FoodShippingNotice({ productIds, className = "" }: { productIds: string[]; className?: string }) {
  const isB2B = useAuthStore((s) => s.isB2B);
  const { data: foodIds } = useQuery({
    queryKey: ["food-product-ids"],
    queryFn: () => fetchCollectionProductIds("food"),
    enabled: isB2B && productIds.length > 0,
    staleTime: 10 * 60 * 1000,
  });
  if (!isB2B || !foodIds || !productIds.some((id) => foodIds.has(id))) return null;

  return (
    <div className={`flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 ${className}`}>
      <AlertTriangle className="h-4 w-4 flex-shrink-0 mt-0.5 text-amber-600" />
      <p className="text-xs text-amber-700">
        Food, treats and supplements can't be shipped to North America or Europe.
        To order them, please use a delivery address in Korea at checkout.
      </p>
    </div>
  );
}
