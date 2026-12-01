import { SITE } from "./site.ts";

export type LegalSection = { heading: string; paragraphs: string[] };
export type LegalDoc = { slug: string; title: string; sections: LegalSection[] };

/** Marks text a lawyer or the organizer must fill in before launch. */
export const TODO = "[заповнити]";

const organizer = SITE.legal.organizer ?? TODO;

/**
 * Templates, not legal advice: every section is a placeholder to replace with text reviewed by a lawyer.
 * Organizer details come from `SITE.legal`.
 */
export const LEGAL_DOCS: LegalDoc[] = [
  {
    slug: "offer",
    title: "Публічна оферта",
    sections: [
      {
        heading: "Сторони",
        paragraphs: [
          `Організатор: ${organizer}, код ${SITE.legal.taxId ?? TODO}, адреса ${SITE.legal.address ?? TODO}.`,
          `Покупець: особа, яка оформлює квиток на ${SITE.name}.`,
        ],
      },
      { heading: "Предмет", paragraphs: [`${TODO} Опис послуги: доступ на захід за квитком.`] },
      { heading: "Ціна й оплата", paragraphs: [`${TODO} Порядок оплати, валюта, комісії.`] },
      { heading: "Вхід на захід", paragraphs: [`${TODO} Вікові обмеження, право відмови у вході, правила поведінки.`] },
      { heading: "Відповідальність", paragraphs: [`${TODO}`] },
      { heading: "Контакти", paragraphs: [`Email: ${SITE.legal.email ?? TODO}.`] },
    ],
  },
  {
    slug: "privacy",
    title: "Політика конфіденційності",
    sections: [
      { heading: "Які дані ми збираємо", paragraphs: [`${TODO} Перелік: email, дані замовлення, технічні дані.`] },
      { heading: "Навіщо", paragraphs: [`${TODO} Мета обробки та правова підстава.`] },
      { heading: "Кому передаємо", paragraphs: [`${TODO} Платіжний сервіс, хостинг, сервіс квитків.`] },
      { heading: "Скільки зберігаємо", paragraphs: [`${TODO}`] },
      { heading: "Ваші права", paragraphs: [`${TODO} Доступ, виправлення, видалення. Запити: ${SITE.legal.email ?? TODO}.`] },
      { heading: "Cookies", paragraphs: [`${TODO} Публічна частина сайту не використовує cookies; адмінка має службовий cookie входу.`] },
    ],
  },
  {
    slug: "refund",
    title: "Повернення квитків",
    sections: [
      { heading: "Коли можна повернути", paragraphs: [`${TODO} Строки та умови повернення.`] },
      { heading: "Скасування або перенесення заходу", paragraphs: [`${TODO} Що відбувається з квитками.`] },
      { heading: "Як подати запит", paragraphs: [`Напишіть на ${SITE.legal.email ?? TODO} з номером замовлення.`] },
    ],
  },
];

export function getLegalDoc(slug: string): LegalDoc | undefined {
  return LEGAL_DOCS.find((doc) => doc.slug === slug);
}
