import Link from "next/link";
import { EventPoster } from "@/components/EventPoster";
import { EventRow } from "@/components/EventRow";
import { NightStrip } from "@/components/NightTimeline";
import { getSchedule } from "@/lib/queries";

const FAQ = [
  ["Як потрапити на вечірку?", "Коли відкриється продаж, квитки з’являться на сторінці події. Покажіть квиток на вході."],
  ["Скільки років треба мати?", "Вікове обмеження вказане на кожній події. Візьміть документ."],
  ["Що буде під час повітряної тривоги?", "Приклад: музика зупиняється, команда веде гостей в укриття. Правила та умови повернення коштів буде додано."],
  ["Чи можна повернути квиток?", "Умови повернення з’являться до старту продажів."],
];

const PASSPORT_SIZE = 5;
const SAMPLE_STAMPS = 3;

export default async function Home() {
  const { now, upcoming } = await getSchedule();
  const [next, ...later] = upcoming;

  return (
    <div className="shell flex flex-col gap-24 pt-3">
      <div className="flex flex-col gap-16">
        <h1 className="sr-only">Вечірки у Львові</h1>
        {next ? (
          <section aria-label="Найближча вечірка">
            <EventPoster
              event={next}
              now={now}
              titleAs="h2"
              actions={
                <>
                  <Link href={`/events/${next.slug}`} className="btn btn-primary">
                    Деталі та квитки
                  </Link>
                  <Link href="/events" className="btn btn-quiet">
                    Уся афіша
                  </Link>
                </>
              }
            >
              <NightStrip event={next} />
            </EventPoster>
          </section>
        ) : (
          <section className="flex flex-col items-start gap-4 rounded-3xl bg-surface p-6 sm:p-10">
            <h2 className="text-4xl">Наступну вечірку ще готуємо</h2>
            <p className="text-muted">Дата й лайнап з’являться тут.</p>
            <Link href="/events" className="btn btn-primary">
              Подивитися минулі
            </Link>
          </section>
        )}

        {later.length > 0 && (
          <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line pb-3">
              <h2 className="text-3xl">Далі в афіші</h2>
              <Link href="/events" className="text-sm font-semibold underline underline-offset-4">
                Усі вечірки
              </Link>
            </div>
            <ul className="divide-y divide-line">
              {later.slice(0, 3).map((event) => (
                <li key={event.slug}>
                  <EventRow event={event} now={now} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section id="passport" className="grid scroll-mt-6 items-center gap-8 rounded-3xl bg-surface p-6 sm:p-10 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <h2 className="text-3xl">Паспорт маршрутів</h2>
          <p className="max-w-md">
            Кожен вхід на вечірку дає відмітку в паспорті. П’ять відміток відкривають бонус.
          </p>
          <p className="text-sm text-muted">Паспорт запрацює разом із власними квитками.</p>
        </div>
        <figure className="flex flex-col gap-3 md:items-end">
          <div aria-hidden className="flex gap-2 sm:gap-3">
            {Array.from({ length: PASSPORT_SIZE }, (_, index) => (
              <span
                key={index}
                className={`wide grid size-12 place-items-center rounded-full text-lg font-extrabold sm:size-16 sm:text-2xl ${index < SAMPLE_STAMPS ? "bg-fg text-bg" : "border-2 border-dashed border-line text-muted"}`}
              >
                {index + 1}
              </span>
            ))}
          </div>
          <figcaption className="text-sm text-muted">
            Приклад: {SAMPLE_STAMPS} відмітки з {PASSPORT_SIZE}
          </figcaption>
        </figure>
      </section>

      <section id="faq" className="grid scroll-mt-6 gap-6 md:grid-cols-[1fr_2fr]">
        <h2 className="text-3xl">Питання</h2>
        <div className="divide-y divide-line border-y border-line">
          {FAQ.map(([question, answer]) => (
            <details key={question} className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
                {question}
                <span aria-hidden className="text-2xl font-normal leading-none group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="max-w-2xl pb-5 text-muted">{answer}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
