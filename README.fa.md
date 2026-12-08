# پاورق (Pa-Varaq)

[English README](README.md)

پلتفرم آزاد و متن‌باز امانت کتاب کاغذی به‌صورت همتا به همتا برای دوستان، دانشگاه‌ها و جمع‌های محلی، به همراه مدیریت کتابخانه شخصی.

رابط کاربری محصول به‌طور کامل **فارسی (راست‌به‌چپ، فونت Vazirmatn)** است. کدها، کامنت‌ها، مستندات فنی، کامیت‌ها و متن‌های API به **انگلیسی** نوشته شده‌اند.

## پاورق چه کارهایی انجام می‌دهد؟

- **کشف سراسری کتاب‌ها** – همه کتاب‌های آماده امانت برای همه کاربران قابل مشاهده و امانت‌گرفتن هستند. حلقه‌ها (دانشگاه، کافه، جمع دوستان) فقط یک فیلتر اختیاری‌اند.
- **کتابخانه شخصی** – افزودن کتاب با اسکن بارکد ISBN، وارد کردن دستی ISBN یا ثبت اطلاعات به‌صورت دستی.
- **امانت‌های بیرونی** – ثبت کتابی که به فردی خارج از پاورق امانت داده‌اید (نام + تاریخ برگشت) و دریافت لینک یادآوری واتساپ.
- **فرآیند امانت با پین ۴ رقمی** – درخواست ← تایید ← تحویل ← بازگشت، همراه با ثبت وضعیت فیزیکی کتاب در زمان تحویل و برگشت.
- **توکن‌های کارما** – با امانت دادن کتاب توکن می‌گیرید و هنگام امانت گرفتن، یک توکن تا زمان برگشت کتاب قفل می‌شود.
- **گذرنامه کتاب (Book Passport)** – هر نسخه فیزیکی یک خط زمانی دارد و هر امانت‌گیرنده می‌تواند پس از برگرداندن کتاب، یک یادداشت کوتاه به یادگار بگذارد.
- **علاقه‌مندی‌ها (Wishlist)** – نشان کردن کتاب‌ها برای ذخیره ویرایش مورد نظر.
- **احراز هویت** – پیش از افزودن کتاب یا درخواست امانت، ثبت کد ملی و تاریخ تولد الزامی است؛ مرور و جستجوی کتاب‌ها برای همه باز است.

## شروع سریع

پیش‌نیازها: Node 20+، `pnpm`، Docker.

```bash
cp .env.example .env
pnpm install
pnpm infra          # Postgres + Redis in Docker
pnpm db:deploy      # apply migrations
pnpm db:seed        # demo data (idempotent)
pnpm dev            # API :4000 + web :3000, both with hot reload
```

| بخش     | آدرس                       |
| ------- | -------------------------- |
| وب‌اپ   | http://localhost:3000      |
| API     | http://localhost:4000      |
| Swagger | http://localhost:4000/docs |

**ورود آزمایشی:** شماره موبایل `09121110001` تا `09121110005` و کد `123456` (کد ثابت در محیط توسعه؛ متغیر `DEV_FIXED_OTP` را ببینید).
این کاربران از قبل احراز هویت شده‌اند. هر شماره موبایل دیگری وارد فرآیند ثبت‌نام می‌شود.
کدهای دعوت آزمایشی حلقه‌ها: `UTEHRAN1`، `METROCAFE`، `FRIENDS24`.

### اجرای کامل با Docker

```bash
docker compose up --build   # web, api, postgres, redis; migrates and seeds automatically
```

از این روش برای تست کل مجموعه سرویس‌ها استفاده کنید، نه کار روزمره (چون ایمیج‌ها را دوباره می‌سازد). اگر پورتی روی سیستم شما اشغال است، مقادیر `POSTGRES_PORT`، `REDIS_PORT`، `API_HOST_PORT` یا `WEB_HOST_PORT` را در `.env` تغییر دهید. در صورت محدودیت دسترسی به Docker Hub، مقدار `NODE_IMAGE` را روی یک میرور از `node:22-slim` تنظیم کنید.

## دستورها

| دستور                               | کاربرد                                                         |
| ----------------------------------- | -------------------------------------------------------------- |
| `pnpm dev`                          | اجرای Postgres/Redis و سپس API (`tsx watch`) و وب (`next dev`) |
| `pnpm infra`                        | اجرای فقط Postgres و Redis                                     |
| `pnpm db:deploy`                    | اعمال مایگریشن‌های موجود                                       |
| `pnpm db:migrate`                   | ساخت مایگریشن جدید از روی `schema.prisma` (محیط توسعه)         |
| `pnpm db:seed`                      | بارگذاری داده‌های آزمایشی                                      |
| `pnpm db:generate`                  | تولید مجدد کلاینت Prisma                                       |
| `pnpm test` / `pnpm typecheck`      | اجرای تست‌های واحد / بررسی TypeScript در همه پکیج‌ها           |
| `pnpm format` / `pnpm format:check` | فرمت کردن کدها / بررسی فرمت با Prettier                        |

## ساختار مخزن

```
apps/
  api/                       Fastify + Prisma + PostgreSQL + Redis
    prisma/
      schema.prisma          مدل داده‌ها
      migrations/            مایگریشن‌های SQL (برخی دست‌نویس هستند؛ پایین‌تر را ببینید)
      seed.ts                داده‌های آزمایشی
    src/
      app.ts                 ریشه ترکیب ماژول‌ها (wires modules together)
      discover.routes.ts     اندپوینت‌های فقط-خواندنی صفحه خانه
      config.ts              خواندن و اعتبارسنجی env با zod
      lib/                   کمک‌تابع‌های db، redis، errors و hash
      plugins/auth.ts        JWT و هوک `authenticate`
      modules/
        auth/                ورود و ثبت‌نام با OTP پیامکی
        users/               پروفایل، آواتار، کارما، امتیاز اعتماد و هویت
        catalog/             ویرایش‌ها، نسخه‌ها، جستجو، فید و علاقه‌مندی‌ها
        circulation/         امانت‌ها، ماشین وضعیت، پین تحویل/برگشت و امانت بیرونی
        passport/            خط زمانی گذرنامه کتاب
        circles/             حلقه‌ها و فیلتر اختیاری
  web/                       Next.js (App Router), Tailwind, Radix, framer-motion
    app/
      login/                 ورود با موبایل ← OTP ← ثبت‌نام
      (app)/                 بخش کاربران واردشده (پوسته و صفحات)
        page.tsx             کشف کتاب (خانه)
        library/ loans/ circles/ profile/ wishlist/ verify/ books/[id]/
      manifest.ts, pwa-icon/ مانیفست PWA و آیکون‌های تولیدشده
    components/              بلوک‌های رابط کاربری
    lib/                     کلاینت api، احراز هویت، علاقه‌مندی‌ها، متن‌های فارسی (`labels.ts`) و فرمت‌کننده
packages/
  shared/                    اسکیماهای Zod، ثابت‌ها و اعتبارسنج‌ها (کد ملی، موبایل، ISBN، تاریخ جلالی)
```

## برای تغییر هر بخش کجا را ببینم؟

| می‌خواهم تغییر دهم…                       | به این مسیر نگاه کنید                                                              |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| یک برچسب یا پیام خطای فارسی               | `apps/web/lib/labels.ts` (تبدیل کد خطا به فارسی) یا خود صفحه/کامپوننت              |
| مقادیر ورودی مجاز API (اعتبارسنجی)        | `packages/shared/src/schemas.ts` (مشترک بین API **و** وب)                          |
| قواعد امانت (دسترسی‌ها و توکن‌ها)         | `apps/api/src/modules/circulation/loan-state-machine.ts` (خالص و دارای تست واحد)   |
| اثرات جانبی امانت (دیتابیس، PIN، توکن‌ها) | `apps/api/src/modules/circulation/circulation.service.ts`                          |
| فید، فیلترها و جستجو                      | `catalog.service.ts` + `catalog.repository.ts` (جستجو با SQL خام و `pg_trgm`)      |
| سطح دسترسی فیلدهای کاربر                  | `apps/api/src/modules/users/user.service.ts` (`toPublicUser` / `toPrivateUser`)    |
| دروازه احراز هویت (افزودن کتاب / امانت)   | سرویس `users`: توابع `assertVerified` / `assertCanBorrow`                          |
| جدول‌های دیتابیس                          | `schema.prisma` و سپس `pnpm db:migrate`                                            |
| رنگ‌ها و تم                               | متغیرهای CSS در `apps/web/app/globals.css` و نگاشت آن در `tailwind.config.ts`      |
| منو و ناوبری (سایدبار / داک موبایل)       | `apps/web/components/app-shell.tsx`                                                |
| اعلان‌ها (Toast)                          | `apps/web/lib/notify.tsx` (از `toast` همین‌جا استفاده کنید، نه مستقیم از `sonner`) |
| اسکن بارکد                                | `apps/web/components/scanner.tsx` و `add-book-sheet.tsx`                           |
| داده‌های آزمایشی                          | `apps/api/prisma/seed.ts`                                                          |

## قواعد معماری

بک‌اند به‌صورت **مونولیت ماژولار (modular monolith)** طراحی شده است. هر ماژول در `apps/api/src/modules/<name>/` شامل این فایل‌هاست:

- `*.repository.ts` – فقط دسترسی به Prisma
- `*.service.ts` – منطق کسب‌وکار؛ تایپ خروجی آن **رابط عمومی (public interface)** ماژول است
- `*.routes.ts` – مسیرهای HTTP و اسکیماهای Zod (مستندات OpenAPI هم از همین‌جا ساخته می‌شود)
- `index.ts` – خروجی گرفتن از factory، مسیرها و تایپ‌ها

ماژول‌ها هیچ‌وقت ریپازیتوری یکدیگر را import نمی‌کنند؛ بلکه فقط از طریق سرویس‌ها که در `src/app.ts` به هم متصل می‌شوند با هم کار می‌کنند. جهت وابستگی‌ها یک‌طرفه است: `users, circles → catalog → circulation → passport`. عملیات‌هایی که باید بین چند ماژول به‌صورت اتمیک انجام شوند، یک پارامتر اختیاری `tx` (تراکنش Prisma) می‌گیرند.

خطاها با ساختار `{ "error": { "code", "message" } }` و کدهای پایدار انگلیسی (`HttpError`) برگردانده می‌شوند و فرانت‌اند در `lib/labels.ts` آن‌ها را به فارسی ترجمه می‌کند.

## قواعد مهم محصول

- **کشف سراسری است.** `GET /feed` همه کتاب‌های آماده امانت (به‌جز کتاب‌های خودتان) را برمی‌گرداند. پارامترهای `circleId`، `nearby`، `genre`، `condition` و `q` فقط فیلتر اختیاری هستند.
- **حریم خصوصی.** سایر کاربران فقط نام کوچک، `@username`، آواتار، امتیاز اعتماد و توکن‌های کارمای شما را می‌بینند. نام خانوادگی، کد ملی، شماره تلفن و تاریخ تولد فقط به خود صاحب حساب برگردانده می‌شود. DTOهای عمومی فیلدبه‌فیلد ساخته می‌شوند و تست واحد از نشت اطلاعات جلوگیری می‌کند.
- **الزام احراز هویت.** تا زمانی که کد ملی و تاریخ تولد ثبت نشود، API برای افزودن کتاب و درخواست امانت کد خطای `IDENTITY_REQUIRED` برمی‌گرداند.
- **تحویل با پین (PIN handshake).** کسی که کتاب را _تحویل می‌دهد_ کد را نمایش می‌دهد و کسی که _تحویل می‌گیرد_ آن را وارد می‌کند. هنگام شروع امانت: امانت‌دهنده نشان می‌دهد و امانت‌گیرنده وارد می‌کند. هنگام برگشت: امانت‌گیرنده نشان می‌دهد و امانت‌دهنده وارد می‌کند. پنج بار وارد کردن پین اشتباه، امانت را قفل می‌کند.
- **توکن‌ها.** موجودی قابل خرج `karma_tokens` از ۱ شروع می‌شود. تایید امانت ۱ توکن از امانت‌گیرنده قفل می‌کند؛ با برگشت کتاب این توکن آزاد می‌شود و امانت‌دهنده `+1` توکن پاداش می‌گیرد. ثبت ۲ کتاب آماده امانت یا بیشتر، یک توکن هدیه یک‌باره می‌دهد.
- **دیرکرد.** هنگام بالا آمدن سرور و به‌صورت ساعتی، امانت‌های `ACTIVE` که سررسیدشان گذشته به `OVERDUE` تغییر وضعیت می‌دهند (`-5` امتیاز اعتماد).
- **موقعیت مکانی دقیق ذخیره نمی‌شود.** حلقه‌ها فقط نام شهر و یک geohash اختیاریِ کوتاه‌شده به ۵ کاراکتر را نگه می‌دارند.

ماشین وضعیت امانت:

```
REQUESTED ─APPROVE→ APPROVED ─HANDOVER→ ACTIVE ─RETURN→ RETURNED
    └────CANCEL────────┴→ CANCELLED       └─MARK_OVERDUE→ OVERDUE ─RETURN→ RETURNED
```

## نمای کلی API

مرجع کامل و همیشه به‌روز در مسیر Swagger یعنی `/docs` در دسترس است. همه مسیرها به‌جز `/auth/*`، `/avatars` و `/health` نیاز به هدر `Authorization: Bearer <jwt>` دارند.

| بخش      | اندپوینت‌ها                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------ |
| Auth     | `POST /auth/otp/request`, `POST /auth/otp/verify` (برای شماره‌های جدید `registrationRequired` برمی‌گرداند)   |
| Users    | `GET/PATCH /users/me`, `PATCH /users/me/identity`, `GET /users/:id`, `GET /avatars`                          |
| Discover | `GET /feed`, `GET /feed/random`, `GET /discover/overview`                                                    |
| Catalog  | `GET /books/isbn/:isbn`, `POST /copies`, `GET /copies/mine`, `GET/PATCH/DELETE /copies/:id`                  |
| Wishlist | `GET /wishlist`, `GET /wishlist/ids`, `PUT/DELETE /wishlist/:editionId`                                      |
| Loans    | `GET/POST /loans`, `GET /loans/:id`, `POST /loans/:id/approve\|handover\|return\|cancel`                     |
| External | `POST /external-loans`, `POST /external-loans/:id/return`                                                    |
| Passport | `GET/POST /copies/:id/passport`, `GET /passport/pending`                                                     |
| Circles  | `GET /circles`, `GET /circles/mine`, `POST /circles`, `POST /circles/join`, `DELETE /circles/:id/membership` |

## مدل داده

جدول‌های اصلی عبارت‌اند از: `users`، `circles`، `user_circles`، `book_editions`، `book_copies`، `loans`، `book_passport_entries`، `wishlist_items` (فایل `schema.prisma` را ببینید). نکات مهم:

- جدول `users` فیلدهای خصوصی هویت (`first_name`، `last_name`، `national_id`، `phone_number`، `birth_date`) و `contact_hash` (HMAC شماره موبایل برای جستجو) را نگه می‌دارد.
- ستون `book_editions.search_text` یک متن نرمال‌سازی‌شده (سازگار با فارسی) است که با `pg_trgm` و ستون تولیدی `tsvector` ایندکس شده است. هنگام ساخت ویرایش جدید، برنامه باید آن را با `buildSearchText` در `packages/shared` پر کند.
- یک ایندکس یکتای جزئی (`loans_one_open_per_copy`) تضمین می‌کند هر نسخه در لحظه حداکثر یک امانت تاییدشده یا فعال دارد.

**مایگریشن‌ها تا حدی دست‌نویس هستند.** افزونه، ایندکس‌های trigram/FTS، ستون تولیدی، ایندکس جزئی و قیدهای `CHECK` در فایل‌های SQL قرار دارند و در `schema.prisma` بیان نشده‌اند. هنگام ساخت مایگریشن جدید، آن‌ها را حفظ کنید.

## متغیرهای محیطی

فایل `.env.example` را در مسیر `.env` کپی کنید (این فایل git-ignored است).

| متغیر                                                                         | کاربرد                                                                             |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `DATABASE_URL`, `REDIS_URL`                                                   | رشته‌های اتصال به Postgres و Redis                                                 |
| `JWT_SECRET`                                                                  | کلید امضای JWT (حداقل ۱۶ کاراکتر)                                                  |
| `CONTACT_HASH_PEPPER`                                                         | فلفل HMAC برای هش شماره موبایل                                                     |
| `CORS_ORIGIN`                                                                 | دامنه(های) مجاز فرانت‌اند (با کاما جدا شده)                                        |
| `DEV_FIXED_OTP`                                                               | فقط محیط توسعه: کد ورود ثابت که در پاسخ API هم برمی‌گردد. در پروداکشن خالی بگذارید |
| `REQUIRE_INVITE`                                                              | مقدار `true` یعنی ثبت‌نام نیازمند کد دعوت معتبر حلقه است                           |
| `RATE_LIMIT_WINDOW_MS`                                                        | بازه زمانی محدودیت سراسری درخواست بر حسب میلی‌ثانیه (پیش‌فرض `60000`)              |
| `RATE_LIMIT_MAX`                                                              | حداکثر درخواست خواندنی برای هر IP در هر بازه (پیش‌فرض `100`)                       |
| `RATE_LIMIT_WRITE_MAX`                                                        | حداکثر درخواست نوشتاری (`POST`/`PUT`/`PATCH`/`DELETE`) برای هر IP (پیش‌فرض `30`)   |
| `API_PORT`                                                                    | پورت سرویس API (پیش‌فرض `4000`)                                                    |
| `NEXT_PUBLIC_API_URL`                                                         | آدرس API برای مرورگر (در زمان بیلد وب استفاده می‌شود)                              |
| `POSTGRES_PORT`, `REDIS_PORT`, `API_HOST_PORT`, `WEB_HOST_PORT`, `NODE_IMAGE` | تنظیمات جایگزین برای Docker (بالاتر توضیح داده شده)                                |

## تست و CI

- تست‌های واحد با Vitest در `packages/shared` و `apps/api` اجرا می‌شوند و ماشین وضعیت امانت، قوانین سرویس امانت، محدودیت درخواست و حریم خصوصی DTOهای عمومی را پوشش می‌دهند.
- `.github/workflows/ci.yml` – بررسی فرمت، typecheck و تست‌ها؛ بیلد وب؛ اجرای مایگریشن‌ها و seed (دو بار پیاپی) روی Postgres واقعی.
- `.github/workflows/docker.yml` – بیلد و انتشار ایمیج‌های `api` و `web` در GHCR روی شاخه `main` و تگ‌های `v*`.

## نکات مهم

- هنگام اجرا بودن `pnpm dev` دستور `pnpm build` را نزنید؛ هر دو از `apps/web/.next` استفاده می‌کنند. اگر سرور توسعه خطای `"Cannot find module './NNN.js'"` داد، آن را متوقف کنید، `rm -rf apps/web/.next` را اجرا کرده و دوباره راه‌اندازی کنید.
- اسکن دوربین فقط روی `localhost` یا `HTTPS` کار می‌کند.
- ارسال واقعی پیامک پیاده‌سازی نشده است؛ `OtpSender` در `modules/auth` نقطه توسعه آن است (نسخه پیش‌فرض در کنسول چاپ می‌کند).
- API دارای محدودیت نرخ سراسری مبتنی بر Redis است (`RATE_LIMIT_MAX` / `RATE_LIMIT_WRITE_MAX` به‌جز `/health`) و اندپوینت‌های درخواست/تایید OTP هم محدودیت جداگانه بر اساس شماره تلفن در Redis دارند. اگر حین تست قفل شدید، روی Redis محلی دستور `redis-cli flushall` را اجرا کنید.

## موارد ناتمام شناخته‌شده

ارسال پیامک، نوتیفیکیشن پوش، ESLint، تست‌های یکپارچه API، تست‌های وب/E2E و انتخابگر تاریخ جلالی (تاریخ‌ها فعلاً به صورت `YYYY/MM/DD` تایپ می‌شوند).

## مشارکت

از مشارکت‌ها استقبال می‌کنیم. ابتدا [CONTRIBUTING.md](CONTRIBUTING.md) و [ROADMAP.md](ROADMAP.md) را بخوانید و سپس در [بورد ایشوها](https://github.com/mahanmntz/pa-varaq/issues) دنبال برچسب [`good first issue`](https://github.com/mahanmntz/pa-varaq/labels/good%20first%20issue) بگردید. فقط ایشوهایی که برچسب `status:ready` دارند قابل برداشتن هستند و نگهداری‌کننده پروژه همه تغییرات را بررسی و تایید می‌کند. گزارش‌های امنیتی باید از مسیر [SECURITY.md](SECURITY.md) ارسال شوند.

## مجوز

[MIT](LICENSE)
