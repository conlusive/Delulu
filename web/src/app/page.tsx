import Link from "next/link";
import { Countdown } from "@/components/Countdown";
import { EventTicket } from "@/components/EventTicket";
import { RouteLine } from "@/components/RouteLine";
import { formatDate, formatTime } from "@/lib/event-logic";
import { getSchedule } from "@/lib/queries";
import { SITE } from "@/lib/site";

const FAQ = [
  ["Як потрапити на вечірку?", "Коли відкриється продаж, квитки з’являться на сторінці події. Покажіть квиток на вході."],
  ["Скільки років треба мати?", "Вікове обмеження вказане на кожній події. Візьміть документ."],
  ["Що буде під час повітряної тривоги?", "Приклад: музика зупиняється, команда веде гостей в укриття. Правила та умови повернення коштів буде додано."],
  ["Чи можна повернути квиток?", "Умови повернення з’являться до старту продажів."],
];

export default async function Home() {
  const { now, upcoming } = await getSchedule();
  const next = upcoming[0];

  return (
    <div className="flex flex-col gap-20">
      <section className="shell grid items-end gap-12 pt-12 lg:grid-cols-[3fr_2fr]">
        <div className="flex flex-col gap-8">
          <h1 className="text-[clamp(4rem,12vw,9rem)]">
            {SITE.city}.<br />
            <span className="text-signal">Наступна зупинка</span>
          </h1>
          {next ? (
            <div className="flex flex-col gap-6">
              <p className="max-w-xl text-lg">
                «{next.title}», {formatDate(next.startsAt)}, {formatTime(next.startsAt)}.{" "}
                {next.summary}
              </p>
              <Countdown target={next.startsAt} />
              <Link href={`/events/${next.slug}`} className="pill pill-primary self-start">
                Деталі та квитки
              </Link>
            </div>
          ) : (
            <p className="text-lg text-mute">Наступний маршрут ще готуємо. Зазирніть трохи пізніше.</p>
          )}
        </div>
        {upcoming.length > 1 && <RouteLine events={upcoming.slice(0, 4)} />}
      </section>

      {upcoming.length > 0 && (
        <section className="shell flex flex-col gap-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-5xl">Афіша</h2>
            <Link href="/events" className="text-sm font-medium text-signal">
              Уся афіша
            </Link>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {upcoming.slice(0, 4).map((event) => (
              <EventTicket key={event.slug} event={event} now={now} />
            ))}
          </div>
        </section>
      )}

      <section id="passport" className="bg-signal py-14 text-ink">
        <div className="shell flex flex-col gap-6">
          <h2 className="text-6xl">Паспорт маршрутів</h2>
          <p className="max-w-xl text-lg font-medium">
            {SITE.tagline}. На вході квиток компостують, відмітка потрапляє у ваш паспорт. П’ять
            маршрутів відкривають бонус. Паспорт запрацює разом із власними квитками.
          </p>
          <p className="-mb-3 text-sm font-bold">Приклад паспорта: три відмітки з п’яти</p>
          <ol aria-hidden className="flex gap-3">
            {[1, 2, 3, 4, 5].map((stop) => (
              <li
                key={stop}
                className={`grid size-12 place-items-center rounded-full border-4 border-ink font-display text-2xl font-black sm:size-16 ${stop <= 3 ? "bg-ink text-signal" : ""}`}
              >
                {stop}
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="faq" className="shell flex flex-col gap-4">
        <h2 className="text-5xl">Питання</h2>
        <div className="divide-y divide-line border-y border-line">
          {FAQ.map(([question, answer]) => (
            <details key={question} className="py-4">
              <summary className="cursor-pointer font-bold">{question}</summary>
              <p className="max-w-2xl pt-2 text-mute">{answer}</p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
