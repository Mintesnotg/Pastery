"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Plus,
  Minus,
  Trash2,
  ShoppingBasket,
  CheckCircle2,
  Loader2,
  Croissant,
} from "lucide-react";
import { Toast, useToast } from "@/components/ui/Toast";
import { TimeSelect24 } from "@/components/ui/TimeSelect24";
import { useCart } from "@/context/CartContext";
import { apiFetch, apiUrl, withPermission } from "@/lib/api";
import {
  earliestFulfillmentDate,
  fetchPublicOrderSettings,
  type PublicOrderSettings,
} from "@/lib/orderSettings";
import { effectiveUnitPrice, type StoreProduct } from "@/lib/products";

type Category = { id: number; name: string; description: string | null };

export type OrderCheckoutProps = {
  products: StoreProduct[];
  categories: Category[];
  variant?: "public" | "dashboard";
};

export default function OrderCheckout({
  products,
  categories,
  variant = "public",
}: OrderCheckoutProps) {
  const router = useRouter();
  const { cart, addToCart, changeQty, removeItem, clearCart, itemCount } = useCart();
  const { toast, showToast, dismiss } = useToast();
  const [activeCategoryId, setActiveCategoryId] = useState<number | "all">("all");
  const [submitting, setSubmitting] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [pricingMode, setPricingMode] = useState<"retail" | "wholesale">("retail");
  const [minPickupDate, setMinPickupDate] = useState("");
  const [orderSettings, setOrderSettings] = useState<PublicOrderSettings | null>(null);
  const [error, setError] = useState("");
  const [fulfillmentType, setFulfillmentType] = useState<"pickup" | "delivery">("pickup");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [details, setDetails] = useState({
    customerName: "",
    email: "",
    phone: "",
    pickupDate: "",
    pickupTime: "",
    notes: "",
  });

  useEffect(() => {
    let cancelled = false;
    const DRAFT_KEY = "hob.checkout.draft.v1";

    try {
      const raw = sessionStorage.getItem(DRAFT_KEY);
      if (raw) {
        const draft = JSON.parse(raw) as {
          customerName?: string;
          email?: string;
          phone?: string;
          pickupDate?: string;
          pickupTime?: string;
          notes?: string;
        };
        setDetails((prev) => ({
          ...prev,
          customerName: draft.customerName ?? prev.customerName,
          email: draft.email ?? prev.email,
          phone: draft.phone ?? prev.phone,
          pickupDate: draft.pickupDate ?? prev.pickupDate,
          pickupTime: draft.pickupTime ?? prev.pickupTime,
          notes: draft.notes ?? prev.notes,
        }));
      }
    } catch {
      /* ignore */
    }

    (async () => {
      const settings = await fetchPublicOrderSettings();
      if (cancelled) return;
      setOrderSettings(settings);
      const earliest = earliestFulfillmentDate(settings);
      setMinPickupDate(earliest);
      setDetails((prev) => ({
        ...prev,
        pickupDate: prev.pickupDate && prev.pickupDate >= earliest ? prev.pickupDate : earliest,
      }));
    })();

    (async () => {
      try {
        const res = await apiFetch("/api/auth/me");
        if (!res.ok) {
          if (!cancelled) setIsAuthenticated(false);
          return;
        }
        const data = await res.json();
        if (cancelled) return;
        setIsAuthenticated(true);
        const email =
          (data.email as string | undefined) ??
          (data.user?.email as string | undefined) ??
          "";
        const name = (data.fullName as string | null | undefined) ?? "";
        setDetails((prev) => ({
          ...prev,
          customerName: prev.customerName || name || "",
          email: prev.email || email,
        }));

        if (variant === "dashboard") {
          const baRes = await apiFetch("/api/business-accounts/me");
          if (!cancelled && baRes.ok) {
            const account = await baRes.json();
            if (account?.approval_status === "approved") {
              setPricingMode("wholesale");
              const line1 = (account.address_line1 as string | undefined) ?? "";
              const line2 = (account.address_line2 as string | null | undefined) ?? "";
              const city = (account.city as string | undefined) ?? "";
              const postcode = (account.postcode as string | undefined) ?? "";
              const prefill = [line1, line2, city, postcode].filter(Boolean).join(", ");
              if (prefill) setDeliveryAddress((prev) => prev || prefill);
            }
          }
        }
      } catch {
        if (!cancelled) setIsAuthenticated(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [variant]);

  const unitPrice = (product: StoreProduct) => effectiveUnitPrice(product, pricingMode);

  const total = useMemo(
    () => cart.reduce((sum, i) => sum + unitPrice(i.product) * i.qty, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unitPrice depends on pricingMode
    [cart, pricingMode],
  );

  const visible = useMemo(
    () =>
      activeCategoryId === "all"
        ? products
        : products.filter((p) => p.category.id === activeCategoryId),
    [products, activeCategoryId],
  );

  const handleAdd = (product: StoreProduct) => {
    addToCart(product);
    showToast("Item added to your cart", "success");
  };

  const stashCheckoutDraft = () => {
    try {
      sessionStorage.setItem(
        "hob.checkout.draft.v1",
        JSON.stringify({
          customerName: details.customerName,
          email: details.email,
          phone: details.phone,
          pickupDate: details.pickupDate,
          pickupTime: details.pickupTime,
          notes: details.notes,
        }),
      );
    } catch {
      /* ignore */
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) return;

    if (!isAuthenticated) {
      stashCheckoutDraft();
      router.push("/account?next=/dashboard/place-order");
      return;
    }

    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(details.pickupTime.trim())) {
      setError("Choose a pickup time in 24-hour HH:mm format.");
      return;
    }

    if (fulfillmentType === "delivery" && !deliveryAddress.trim()) {
      setError("Delivery address is required for delivery orders.");
      return;
    }

    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(
        apiUrl("/api/orders"),
        withPermission("create.order", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...details,
            channel: pricingMode,
            fulfillmentType,
            deliveryAddress: fulfillmentType === "delivery" ? deliveryAddress.trim() : null,
            items: cart.map((i) => ({
              id: i.product.id,
              name: i.product.name,
              price: unitPrice(i.product),
              qty: i.qty,
            })),
            total: Number(total.toFixed(2)),
          }),
        }),
      );
      if (res.status === 401) {
        stashCheckoutDraft();
        setIsAuthenticated(false);
        router.push("/account?next=/dashboard/place-order");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 403) {
        throw new Error(
          (data as { error?: string }).error ||
            "You cannot place this order (permission, credit, or account pause).",
        );
      }
      if (!res.ok) throw new Error((data as { error?: string }).error || "Something went wrong.");
      try {
        sessionStorage.removeItem("hob.checkout.draft.v1");
      } catch {
        /* ignore */
      }
      clearCart();
      router.push("/dashboard/my-orders");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`mx-auto grid max-w-7xl gap-10 lg:grid-cols-3 ${
        variant === "dashboard" ? "px-0 py-2" : "px-4 py-12 sm:px-6 lg:px-8"
      }`}
    >
      <Toast toast={toast} onDismiss={dismiss} />

      <div className="lg:col-span-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setActiveCategoryId("all")}
            className={`cursor-pointer rounded-full px-4 py-2 text-sm font-semibold transition ${
              activeCategoryId === "all"
                ? "bg-crust text-white"
                : "bg-white text-crust-deep hover:bg-warm"
            }`}
          >
            All Bakes
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveCategoryId(c.id)}
              className={`cursor-pointer rounded-full px-4 py-2 text-sm font-semibold transition ${
                activeCategoryId === c.id
                  ? "bg-crust text-white"
                  : "bg-white text-crust-deep hover:bg-warm"
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>

        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          {visible.map((p) => (
            <div
              key={p.id}
              className="group flex gap-4 overflow-hidden rounded-2xl border border-crust/10 bg-white p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg"
            >
              <div className="h-28 w-28 shrink-0 overflow-hidden rounded-xl">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.image} alt={p.name} className="h-full w-full object-cover" />
              </div>
              <div className="flex flex-1 flex-col">
                <span className="text-xs font-semibold uppercase tracking-wider text-crust">
                  {p.category.name}
                </span>
                <h3 className="font-display font-bold text-crust-deep">{p.name}</h3>
                <p className="mt-0.5 line-clamp-2 text-xs text-crust-deep/60">{p.description}</p>
                <div className="mt-auto flex items-center justify-between pt-2">
                  <span className="font-bold text-crust-dark">
                    £{unitPrice(p).toFixed(2)}
                    {pricingMode === "wholesale" && p.wholesalePrice != null && (
                      <span className="ml-1 text-xs font-medium text-crust/50">wholesale</span>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAdd(p)}
                    className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-crust text-white transition hover:bg-crust-dark"
                    aria-label={`Add ${p.name}`}
                  >
                    <Plus size={18} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>

        {visible.length === 0 && (
          <p className="mt-8 text-center text-sm text-crust/60">No products in this category yet.</p>
        )}
      </div>

      <div className="lg:col-span-1">
        <div className="sticky top-24 flex max-h-[calc(100vh-7rem)] flex-col rounded-3xl border border-crust/10 bg-white p-6 shadow-sm">
          <div className="flex shrink-0 items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-xl font-bold text-crust-deep">
              <ShoppingBasket size={20} className="text-crust" /> Your Order
            </h2>
            <span className="rounded-full bg-warm px-3 py-1 text-sm font-bold text-crust">
              {itemCount}
            </span>
          </div>

          {cart.length === 0 ? (
            <div className="mt-6 rounded-2xl border border-dashed border-crust/20 p-8 text-center text-sm text-crust/60">
              <Croissant size={30} className="mx-auto mb-2 text-crust/40" />
              Your basket is empty. Add some fresh bakes to get started.
            </div>
          ) : (
            <>
              <div className="mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                {cart.map((i) => (
                  <div
                    key={i.product.id}
                    className="flex items-center gap-3 rounded-xl bg-cream/60 p-2.5"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={i.product.image}
                      alt={i.product.name}
                      className="h-12 w-12 rounded-lg object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-crust-deep">
                        {i.product.name}
                      </p>
                      <p className="text-xs text-crust/60">£{unitPrice(i.product).toFixed(2)}</p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => changeQty(i.product.id, -1)}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-white text-crust shadow-sm"
                      >
                        <Minus size={12} />
                      </button>
                      <span className="w-5 text-center text-sm font-bold">{i.qty}</span>
                      <button
                        type="button"
                        onClick={() => changeQty(i.product.id, 1)}
                        className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-white text-crust shadow-sm"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(i.product.id)}
                      className="cursor-pointer text-red-500 hover:text-red-700"
                      aria-label="Remove"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>

              <div className="mt-3 flex shrink-0 items-center justify-between border-t border-crust/10 pt-3">
                <span className="font-medium text-crust-deep">Total</span>
                <span className="text-xl font-bold text-crust-dark">£{total.toFixed(2)}</span>
              </div>
            </>
          )}

          {cart.length > 0 && (
            <form onSubmit={handleSubmit} className="mt-5 shrink-0 space-y-3">
              <input
                required
                value={details.customerName}
                onChange={(e) => setDetails({ ...details, customerName: e.target.value })}
                placeholder="Full name *"
                className="w-full rounded-xl border border-crust/15 bg-cream/50 px-4 py-2.5 text-sm outline-none focus:border-crust"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  type="email"
                  value={details.email}
                  onChange={(e) => setDetails({ ...details, email: e.target.value })}
                  placeholder="Email *"
                  className="w-full rounded-xl border border-crust/15 bg-cream/50 px-4 py-2.5 text-sm outline-none focus:border-crust"
                />
                <input
                  value={details.phone}
                  onChange={(e) => setDetails({ ...details, phone: e.target.value })}
                  placeholder="Phone"
                  className="w-full rounded-xl border border-crust/15 bg-cream/50 px-4 py-2.5 text-sm outline-none focus:border-crust"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  required
                  type="date"
                  min={minPickupDate || undefined}
                  value={details.pickupDate}
                  onChange={(e) => setDetails({ ...details, pickupDate: e.target.value })}
                  className="w-full rounded-xl border border-crust/15 bg-cream/50 px-4 py-2.5 text-sm outline-none focus:border-crust"
                />
                <TimeSelect24
                  id="checkout-pickup-time"
                  variant="crust"
                  value={details.pickupTime}
                  onChange={(next) => setDetails({ ...details, pickupTime: next })}
                />
              </div>
              {orderSettings && (
                <p className="text-xs text-crust/60">
                  Orders after {orderSettings["order.cutoff_time"]}{" "}
                  {orderSettings["order.timezone"]} time skip the next morning.
                </p>
              )}
              {pricingMode === "wholesale" && (
                <p className="text-xs font-medium text-emerald-800">
                  Wholesale pricing applied for your approved cafe account.
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFulfillmentType("pickup")}
                  className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                    fulfillmentType === "pickup"
                      ? "border-crust bg-crust text-white"
                      : "border-crust/15 bg-cream/50 text-crust-deep hover:bg-warm"
                  }`}
                >
                  Pickup
                </button>
                <button
                  type="button"
                  onClick={() => setFulfillmentType("delivery")}
                  className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                    fulfillmentType === "delivery"
                      ? "border-crust bg-crust text-white"
                      : "border-crust/15 bg-cream/50 text-crust-deep hover:bg-warm"
                  }`}
                >
                  Delivery
                </button>
              </div>
              {fulfillmentType === "delivery" && (
                <textarea
                  required
                  rows={2}
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Delivery address *"
                  className="w-full rounded-xl border border-crust/15 bg-cream/50 px-4 py-2.5 text-sm outline-none focus:border-crust"
                />
              )}
              <textarea
                rows={2}
                value={details.notes}
                onChange={(e) => setDetails({ ...details, notes: e.target.value })}
                placeholder="Special requests (optional)"
                className="w-full rounded-xl border border-crust/15 bg-cream/50 px-4 py-2.5 text-sm outline-none focus:border-crust"
              />
              {error && <p className="text-sm font-medium text-red-600">{error}</p>}
              <button
                type="submit"
                disabled={submitting}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-crust py-3 font-semibold text-white transition hover:bg-crust-dark disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={16} />
                )}
                {submitting ? "Placing order…" : `Place Order · £${total.toFixed(2)}`}
              </button>
              <p className="text-center text-xs text-crust/60">
                {pricingMode === "wholesale"
                  ? "Credit terms follow your cafe tier. We bake to order for freshness."
                  : "Pay when you collect. We bake to order for guaranteed freshness."}
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
