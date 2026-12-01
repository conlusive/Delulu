import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getLegalDoc, LEGAL_DOCS } from "@/lib/legal";

export function generateStaticParams() {
  return LEGAL_DOCS.map((doc) => ({ doc: doc.slug }));
}

// Templates must not be indexed until the real text replaces them.
export async function generateMetadata({ params }: PageProps<"/legal/[doc]">): Promise<Metadata> {
  const doc = getLegalDoc((await params).doc);
  return { title: doc?.title ?? "Документ", robots: { index: false, follow: false } };
}

export default async function LegalPage({ params }: PageProps<"/legal/[doc]">) {
  const doc = getLegalDoc((await params).doc);
  if (!doc) notFound();

  return (
    <article className="shell flex max-w-3xl flex-col gap-8 pt-8">
      <h1 className="text-4xl sm:text-6xl">{doc.title}</h1>
      <p className="text-sm text-muted">Шаблон: текст ще не затверджений.</p>
      {doc.sections.map((section) => (
        <section key={section.heading} className="flex flex-col gap-3">
          <h2 className="text-2xl">{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} className="leading-relaxed text-muted">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </article>
  );
}
