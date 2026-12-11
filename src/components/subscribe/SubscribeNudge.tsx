import { useState } from "react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import type { SignupOffer, SignupSource } from "@/lib/klaviyo";
import type { EmailPopupConfig } from "@/lib/shopify";
import { nudgeCopy, requestCouponSubscription } from "@/lib/subscribe-offer";

// B2C 구독 유도 창 (마이페이지·체크아웃 직전). 코드는 보여주지 않고, 싱글 옵트인이라 구독 즉시 Klaviyo가 쿠폰 메일을 보낸다.
// 로그인 고객은 계정 이메일로 바로 신청(입력칸 없음), 비로그인은 이메일 입력.
// 문구·Klaviyo 리스트는 Shopify 메타객체 email_popup 설정(settings)에서 온다.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface SubscribeNudgeProps {
  settings: EmailPopupConfig;
  offer: SignupOffer;
  source: SignupSource;
  // 로그인 고객의 계정 이메일 — 있으면 입력칸 없이 이 주소로 신청
  accountEmail?: string | null;
  // "Not now"·닫기
  onDismiss: () => void;
  // 신청 완료 후 "Continue"
  onDone: () => void;
}

export function SubscribeNudge({ settings, offer, source, accountEmail, onDismiss, onDone }: SubscribeNudgeProps) {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const { pct, title, subtitle, button } = nudgeCopy(settings, offer);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = (accountEmail || email).trim();
    if (!EMAIL_RE.test(value)) {
      setError("Enter a valid email address.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await requestCouponSubscription(value, offer, source, settings.klaviyoListId);
      setSent(true);
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const close = () => {
    if (submitting) return;
    if (sent) onDone();
    else onDismiss();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-xl md:max-w-md">
        {sent ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-xl font-extrabold">You're in! Check your inbox</DialogTitle>
              <DialogDescription className="text-balance">
                Your {pct} off code is on its way to your inbox.
                Can't find it? Check your spam or promotions folder.
              </DialogDescription>
            </DialogHeader>
            <button
              type="button"
              onClick={onDone}
              className="h-12 w-full rounded-md bg-neutral-900 text-sm font-bold tracking-[0.12em] text-white"
            >
              CONTINUE
            </button>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-balance text-xl font-extrabold">{title}</DialogTitle>
              <DialogDescription className="text-balance">{subtitle}</DialogDescription>
            </DialogHeader>
            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-3">
              {accountEmail ? (
                <p className="truncate rounded-md bg-neutral-100 px-4 py-3 text-sm text-neutral-700">{accountEmail}</p>
              ) : (
                <>
                  <label htmlFor="subscribe-nudge-email" className="sr-only">Email address</label>
                  <input
                    id="subscribe-nudge-email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email address"
                    className="h-12 w-full rounded-md bg-neutral-100 px-4 text-base outline-none focus:ring-2 focus:ring-neutral-900"
                  />
                </>
              )}
              {error && <p className="text-left text-xs text-red-600">{error}</p>}
              <p className="text-xs text-neutral-600">By subscribing, you agree to receive email marketing.</p>
              <button
                type="submit"
                disabled={submitting}
                className="h-12 w-full rounded-md bg-neutral-900 text-sm font-bold tracking-[0.12em] text-white disabled:opacity-60"
              >
                {submitting ? "SENDING..." : button}
              </button>
              <button
                type="button"
                onClick={onDismiss}
                disabled={submitting}
                className="h-10 w-full text-sm text-neutral-600 underline-offset-4 hover:underline"
              >
                Not now
              </button>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
