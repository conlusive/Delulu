# ProjectX API

FastAPI + PostgreSQL бекенд сайту. Зараз: схема БД, міграції, seed демо-подій, `/health`, публічне читання подій, вхід і керування подіями для адміна.

## Публічний API
- `GET /events`: опубліковані події за часом початку.
- `GET /events/{slug}`: одна подія; чернетка, скасована чи відсутня дає 404.

Формат у camelCase збігається з типом `PartyEvent` у `web/src/lib/events.ts`.

## Адмін API
Усе під `/admin`, окрім входу, потребує `Authorization: Bearer <token>`; права перевіряються на сервері з БД на кожен запит.
- `POST /admin/login` `{email, password}` → `{token, expiresAt}` (сесія 7 днів; у БД лише sha256 токена). `POST /admin/logout` (204), `GET /admin/me`.
- `GET /admin/venues`, `GET /admin/events`, `GET /admin/events/{id}`, `POST /admin/events` (201), `PUT /admin/events/{id}` (повністю замінює лайнап і квитки). Конфлікти slug або номера маршруту дають 409, невідомий майданчик 422.
- Захист входу: 5 невдач для email за 15 хвилин дають 429 з `Retry-After`, глобальний ліміт 50; для невідомого email хеш перевіряється так само (без розрізнення за часом).
- Перший адмін: `ADMIN_PASSWORD=... uv run python -m app.create_admin EMAIL` (без змінної пароль запитають у терміналі).

## API гостьового акаунта
Вхід без пароля кодом з пошти; сесії акаунта окремі від адмінських (токени не взаємозамінні).
- `POST /account/request-code` `{email}` → завжди 204 (не видає, чи є такий акаунт); 429 з `Retry-After`: 3 коди на email за 10 хвилин, 200 загалом за годину. Лист іде після коміту; збій пошти дає 503.
- `POST /account/verify` `{email, code}` → `{token, expiresAt}` (сесія 30 днів; у БД лише sha256 токена). Код з 6 цифр діє 10 хвилин, 5 спроб, одноразовий, діє лише найновіший. Акаунт створюється при першому успішному вході. Помилка дає 401.
- `POST /account/logout` (204), `GET /account/me` → `{email}` (Bearer-токен).
- Пошта: `RESEND_API_KEY` і `MAIL_FROM` (домен має бути підтверджений у Resend; до того Resend відповідає 403). Без ключа й з локальною БД код друкується в лог; з віддаленою БД без ключа API відповідає 503.

## Запуск
```bash
cd api
cp .env.example .env          # локальні значення
docker compose up -d db       # Postgres 17 на 127.0.0.1:5432 (+ база projectx_test)
./scripts/db-migrate.sh       # єдиний підтримуваний спосіб мігрувати реальну БД
uv run python -m app.seed     # демо-події (ідемпотентно, лише локальний хост)
uv run uvicorn app.main:app --reload
```

## Перевірки
```bash
uv run ruff check . && uv run ruff format --check .
uv run pytest                 # потрібна TEST_DATABASE_URL; ім'я БД має починатися з `test_` або закінчуватися на `_test`, хост локальний
```

Якщо том Docker уже існував до появи тестової БД, створіть її вручну (`CREATE DATABASE projectx_test`) або перестворіть том (`docker compose down -v`): init-скрипт виконується лише на порожньому томі.

Тести перестворюють схему на `TEST_DATABASE_URL` і відмовляються працювати на іншій чи віддаленій БД. `TEST_DATABASE_URL` береться зі змінної середовища або з `.env`.
Правила цілісності (унікальні slug і номер, тривалість до 24 год, `https` у посиланні на квитки) живуть у БД як check-обмеження.
