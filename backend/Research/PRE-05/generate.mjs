import { writeFileSync } from 'node:fs';

const topics = [
  [
    "auth",
    "Восстановление пароля",
    "password reset",
    "Сбросить забытый пароль по ссылке из письма",
    "Recover account with a reset link"
  ],
  [
    "auth",
    "Обновление токена",
    "token renewal",
    "Продлить истёкший токен доступа",
    "Renew an expired access token"
  ],
  [
    "auth",
    "Вход с кодом",
    "two factor authentication",
    "Подтвердить вход вторым фактором",
    "Verify sign-in using a one time code"
  ],
  [
    "catalog",
    "Фильтры товаров",
    "product facets",
    "Отобрать товары по цвету и цене",
    "Filter products by size and price"
  ],
  [
    "catalog",
    "Карточка товара",
    "product details",
    "Показать описание и фото позиции каталога",
    "Display item images and specifications"
  ],
  [
    "catalog",
    "Остатки склада",
    "inventory availability",
    "Отобразить доступное количество товара",
    "Show stock levels by warehouse"
  ],
  [
    "search",
    "Исправление опечаток",
    "typo tolerance",
    "Найти товар при ошибке в слове",
    "Match misspelled search terms"
  ],
  [
    "search",
    "Подсказки поиска",
    "query autocomplete",
    "Предложить варианты при вводе запроса",
    "Suggest queries while typing"
  ],
  [
    "search",
    "Синонимы запросов",
    "synonym expansion",
    "Расширить запрос похожими словами",
    "Find items using equivalent terms"
  ],
  [
    "orders",
    "Отмена заказа",
    "order cancellation",
    "Отменить ещё не отправленный заказ",
    "Cancel an order before shipment"
  ],
  [
    "orders",
    "Отслеживание доставки",
    "shipment tracking",
    "Показать местоположение посылки",
    "Track parcel delivery progress"
  ],
  [
    "orders",
    "История заказов",
    "order history",
    "Показать прошлые покупки пользователя",
    "List a customer's previous orders"
  ],
  [
    "payments",
    "Возврат оплаты",
    "payment refund",
    "Вернуть деньги за покупку",
    "Return money after a purchase"
  ],
  [
    "payments",
    "Повтор оплаты",
    "payment retry",
    "Повторить платёж после ошибки",
    "Retry a failed payment"
  ],
  [
    "payments",
    "Сверка платежей",
    "payment reconciliation",
    "Сопоставить операции с банковской выпиской",
    "Match transactions against a bank statement"
  ],
  [
    "notifications",
    "Настройка рассылки",
    "notification preferences",
    "Отключить рекламные уведомления",
    "Opt out of marketing messages"
  ],
  [
    "notifications",
    "Уведомление об отправке",
    "shipping notification",
    "Сообщить покупателю об отправке заказа",
    "Notify customer when an order ships"
  ],
  [
    "notifications",
    "Повтор доставки письма",
    "email delivery retry",
    "Повторно отправить недоставленное письмо",
    "Resend a bounced email"
  ],
  [
    "reports",
    "Отчёт о продажах",
    "sales reporting",
    "Рассчитать выручку за период",
    "Calculate revenue by month"
  ],
  [
    "reports",
    "Отчёт по остаткам",
    "stock reporting",
    "Сформировать сводку складских остатков",
    "Summarize warehouse inventory"
  ],
  [
    "reports",
    "Выгрузка отчёта",
    "report download",
    "Скачать отчёт в формате CSV",
    "Download analytics as a CSV file"
  ]
];
const points = [1, 2, 3, 5, 8, 13];
const tasks = [];
const queries = [];
const judgments = {};

for (const [index, [component, ru, en, queryRu, queryEn]] of topics.entries()) {
    const family = String(index + 1).padStart(2, '0');
    const ids = points.map((_, variant) => `SYN-${family}-${variant + 1}`);
    const variants = [
        [ru, `${queryRu}. Основной пользовательский сценарий.`, 'feature'],
        [en, `${queryEn}. Add a straightforward user flow.`, 'feature'],
        [`${ru} — доступность`, `${queryRu}. Поддержать клавиатуру и экранный диктор.`, 'accessibility'],
        [`${en} documentation`, 'Update internal documentation and screenshots.', 'docs'],
        [`${ru} — аудит`, 'Добавить служебные журналы и метрики для диагностики.', 'observability'],
        [`${en} cleanup`, 'Remove unused test fixtures and rename internal helpers.', 'maintenance']
    ];
    for (const [variant, [title, description, tag]] of variants.entries()) {
        tasks.push({
            id: ids[variant], title, description, storyPoints: points[(index + variant) % points.length],
            tags: [tag], component, url: `https://example.com/issue/${ids[variant]}`
        });
    }
    const id = `Q${family}`;
    queries.push({ id, text: index % 2 === 0 ? queryRu : queryEn });
    judgments[id] = { [ids[0]]: 2, [ids[1]]: 2, [ids[2]]: 1 };
}
const invalid = [
    { ...tasks[0] },
    { ...tasks[0], id: 'BAD-TITLE', title: '' },
    { ...tasks[0], id: 'BAD-DESCRIPTION', description: ' ' },
    { ...tasks[0], id: 'BAD-SP', storyPoints: 7 },
    { ...tasks[0], id: 'BAD-URL', url: 'invalid' }
];
for (const [name, data] of Object.entries({ tasks, queries, judgments, invalid }))
    writeFileSync(new URL(`./${name}.json`, import.meta.url), JSON.stringify(data, null, 2) + '\n');
