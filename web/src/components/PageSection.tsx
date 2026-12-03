import type { ReactNode } from "react";

/** A block of an event page: a rule on top like the facts row of the poster, the heading beside the content. */
export function PageSection({
  title,
  id,
  className = "",
  children,
}: {
  title: string;
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      className={`grid scroll-mt-24 gap-5 border-t border-line pt-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-12 lg:pt-8 ${className}`}
    >
      <h2 className="display text-2xl">{title}</h2>
      <div className="flex min-w-0 max-w-2xl flex-col gap-4">{children}</div>
    </section>
  );
}
