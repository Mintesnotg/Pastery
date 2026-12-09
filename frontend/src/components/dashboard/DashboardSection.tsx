import type { ReactNode } from "react";

type DashboardSectionProps = {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
};

export function DashboardSection({
  title,
  description,
  action,
  children,
}: DashboardSectionProps) {
  return (
    <section className="rounded-2xl border border-crust/10 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-crust-deep">{title}</h2>
          {description ? <p className="mt-1 text-sm text-crust/65">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
