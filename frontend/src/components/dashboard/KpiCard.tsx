import Link from "next/link";

type KpiCardProps = {
  label: string;
  value: string;
  hint?: string;
  deltaPct?: number | null;
  href?: string;
};

export function KpiCard({ label, value, hint, deltaPct, href }: KpiCardProps) {
  const delta =
    deltaPct == null
      ? null
      : `${deltaPct > 0 ? "+" : ""}${deltaPct.toFixed(1)}% vs prior`;

  const body = (
    <div className="rounded-2xl border border-crust/10 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-crust/55">{label}</p>
      <p className="mt-2 font-display text-2xl font-bold text-crust-deep">{value}</p>
      {hint ? <p className="mt-1 text-xs text-crust/60">{hint}</p> : null}
      {delta ? (
        <p
          className={`mt-1 text-xs font-medium ${
            deltaPct != null && deltaPct >= 0 ? "text-green-700" : "text-red-700"
          }`}
        >
          {delta}
        </p>
      ) : null}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block transition hover:opacity-90">
        {body}
      </Link>
    );
  }
  return body;
}
