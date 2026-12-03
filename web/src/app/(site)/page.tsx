import Link from "next/link";
import { EventPoster } from "@/components/EventPoster";
import { EventCard } from "@/components/EventCard";
import { Marquee } from "@/components/Marquee";
import { NightStrip } from "@/components/NightTimeline";
import { REFUND_HOURS } from "@/lib/legal";
import { getSchedule } from "@/lib/queries";
import { SITE, socialLinks } from "@/lib/site";

const FAQ = [
  ["Як потрапити на вечірку?", "Квиток купується на сторінці події й одразу з’являється в розділі «Мої квитки». На вході покажіть QR-код або назвіть код квитка."],
  ["Скільки років треба мати?", "Вікове обмеження вказане на сторінці кожної події. Візьміть із собою документ: без нього можуть не пропустити."],
  ["Що буде під час повітряної тривоги?", "Музика зупиняється, команда веде гостей в укриття. Після відбою вечірка продовжується."],
  ["Чи можна повернути квиток?", `Так, не пізніше ніж за ${REFUND_HOURS} години до початку: у розділі «Мої квитки» натисніть «Повернути квиток». Якщо вечірку скасовано, повертаємо повну вартість. Докладніше на сторінці «Повернення квитків».`],
  ["Де мій квиток?", "У розділі «Мої квитки»: увійдіть у акаунт з email, на який купували."],
];

const STEPS = [
  ["Оберіть вечірку", "Дата, час, місце й лайнап є на сторінці події."],
  ["Купіть квиток", "Оплата карткою онлайн. Квиток одразу з’являється в розділі «Мої квитки»."],
  ["Покажіть QR на вході", "Відкрийте квиток на телефоні й покажіть код охороні."],
] as const;

export default async function Home() {
  const { now, upcoming, past } = await getSchedule();
  const [next] = upcoming;

  return (
    <div className="shell flex flex-col gap-16 pt-3 sm:gap-24">
      <div className="flex flex-col gap-16">
        <h1 className="sr-only">Вечірки у Львові</h1>
        {/* The first screen fills the window: the ticker closes it at the bottom edge on any screen. */}
        <div className="flex min-h-[calc(100svh-4.5rem)] flex-col gap-12">
          {next ? (
            <section aria-label="Найближча вечірка" className="my-auto">
              <EventPoster
                event={next}
                now={now}
                titleAs="h2"
                posterHref={`/events/${next.slug}`}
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
            <section className="my-auto flex flex-col items-start gap-4 rounded-2xl bg-surface p-6 sm:p-10">
              <h2 className="display text-3xl">Наступну вечірку ще готуємо</h2>
              <p className="text-muted">Щойно з’явиться дата, вона буде тут.</p>
              <Link href="/events" className="btn btn-primary">
                Подивитися минулі
              </Link>
            </section>
          )}

          <div className="[margin-inline:calc(50%-50vw)]">
            <Marquee words={[SITE.name, SITE.city, ...upcoming.map((event) => event.title)]} />
          </div>
        </div>

        {upcoming.length > 0 && (
          <section aria-labelledby="lineup" className="flex flex-col gap-6">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 id="lineup" className="display text-2xl sm:text-3xl">
                Афіша
              </h2>
              <Link href="/events" className="text-sm font-semibold underline underline-offset-4">
                Уся афіша
              </Link>
            </div>
            {/* On a phone a swipeable row, with the edge of the next card showing; a grid from sm. */}
            <ul className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 [scroll-padding-inline:1rem] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-x-5 sm:gap-y-10 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3">
              {upcoming.slice(0, 6).map((event) => (
                <li key={event.slug} className="w-[72vw] max-w-72 shrink-0 snap-start sm:w-auto sm:max-w-none">
                  <EventCard event={event} now={now} />
                </li>
              ))}
            </ul>
          </section>
        )}

        {past.length > 0 && (
          <section className="flex flex-col gap-6">
            <h2 className="display text-2xl sm:text-3xl">Було</h2>
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-x-5 sm:gap-y-10 lg:grid-cols-4">
              {past.slice(0, 4).map((event) => (
                <li key={event.slug} className="reveal">
                  <EventCard event={event} now={now} compact />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <section aria-labelledby="about" className="grid gap-6 md:grid-cols-[1fr_2fr]">
        <h2 id="about" className="display text-2xl sm:text-3xl">
          Про нас
        </h2>
        <div className="flex max-w-2xl flex-col gap-4">
          {SITE.about.map((paragraph) => (
            <p key={paragraph} className="text-lg leading-relaxed text-muted">
              {paragraph}
            </p>
          ))}
          {socialLinks().length > 0 && (
            <p className="flex flex-wrap gap-x-6 gap-y-2 font-semibold">
              {socialLinks().map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-4"
                >
                  {link.label}
                </a>
              ))}
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="how" className="flex flex-col gap-8">
        <h2 id="how" className="display text-2xl sm:text-3xl">
          Як це працює
        </h2>
        <ol className="grid gap-8 sm:grid-cols-3">
          {STEPS.map(([title, text], index) => (
            <li key={title} className="flex flex-col gap-2 border-t border-line pt-4">
              <span aria-hidden className="display text-4xl text-muted">
                {index + 1}
              </span>
              <h3 className="text-lg font-bold">{title}</h3>
              <p className="text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="faq" className="grid scroll-mt-24 gap-6 md:grid-cols-[1fr_2fr]">
        <h2 className="display text-2xl sm:text-3xl">Питання</h2>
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
