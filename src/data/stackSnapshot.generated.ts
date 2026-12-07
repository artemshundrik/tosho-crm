// ЗГЕНЕРОВАНО. Руками не правити — перезапише scripts/build-stack-snapshot.mjs.
//
// Знімок стеку на момент коміта: встановлені версії, шари, коли пакет востаннє
// рухали, сторожа перед пушем. Нові версії й дірки безпеки лежать окремо в
// tosho.stack_versions — їх щодня питає крон, бо з браузера в npm ми не ходимо.
//
// Оновити: npm run stack:snapshot

import type { StackSnapshot } from "../lib/stack";

export const STACK_SNAPSHOT: StackSnapshot = {
  "generatedAt": "2026-12-07T20:11:26.823Z",
  "packages": [
    {
      "name": "@babel/core",
      "version": "8.1.5",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Двигун обох розборів вище.",
      "homepage": "https://babel.dev/docs/en/next/babel-core",
      "usedIn": 0,
      "peerRequired": true,
      "iconUrl": "https://www.google.com/s2/favicons?domain=babel.dev&sz=128"
    },
    {
      "name": "@babel/eslint-parser",
      "version": "8.1.5",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Дає тій одній перевірці читати TypeScript. Стоїть замість typescript-eslint, який тримав нас на шостій версії TypeScript.",
      "homepage": "https://babel.dev/",
      "usedIn": 1,
      "iconUrl": "https://www.google.com/s2/favicons?domain=babel.dev&sz=128"
    },
    {
      "name": "@babel/parser",
      "version": "8.1.5",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Читає наш власний код як дерево, а не як текст. Потрібен перевірці, що звіряє кожен виклик до бази з тим, що в базі справді є: регулярки на цьому спотикались об згадку виклику в коментарі.",
      "homepage": "https://babel.dev/docs/en/next/babel-parser",
      "usedIn": 3,
      "iconUrl": "https://www.google.com/s2/favicons?domain=babel.dev&sz=128"
    },
    {
      "name": "@babel/preset-react",
      "version": "8.1.5",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Розбір JSX для парсера вище. Без нього перевірка бачить одну знахідку з п'ятнадцяти.",
      "homepage": "https://babel.dev/docs/en/next/babel-preset-react",
      "usedIn": 1,
      "iconUrl": "https://www.google.com/s2/favicons?domain=babel.dev&sz=128"
    },
    {
      "name": "@babel/preset-typescript",
      "version": "8.1.5",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Розбір TypeScript для парсера вище.",
      "homepage": "https://babel.dev/docs/en/next/babel-preset-typescript",
      "usedIn": 1,
      "iconUrl": "https://www.google.com/s2/favicons?domain=babel.dev&sz=128"
    },
    {
      "name": "@fontsource-variable/inter",
      "version": "5.3.1",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Шрифт Inter, покладений у наш бандл, щоб не тягнути його з чужого сервера.",
      "homepage": "https://fontsource.org/fonts/inter",
      "usedIn": 1,
      "iconUrl": "https://www.google.com/s2/favicons?domain=fontsource.org&sz=128"
    },
    {
      "name": "@fontsource-variable/onest",
      "version": "5.3.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-12-07T20:54:23+02:00",
      "bumpCommit": {
        "sha": "bf4d91e",
        "subject": "Сайт знову викочується: повернуто шрифт для сторінки файлів замовника (#21)"
      },
      "description": "Шрифт сторінки файлів для замовника.",
      "homepage": "https://fontsource.org/fonts/onest",
      "usedIn": 0,
      "iconUrl": "https://www.google.com/s2/favicons?domain=fontsource.org&sz=128"
    },
    {
      "name": "@number-flow/react",
      "version": "0.6.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Крутить великі підсумки розряд за розрядом, коли сума міняється: «Витрати», картки «Огляду», сума прорахунку, лічильники «Релізів».",
      "homepage": "https://number-flow.barvian.me",
      "usedIn": 3,
      "iconUrl": "https://www.google.com/s2/favicons?domain=number-flow.barvian.me&sz=128"
    },
    {
      "name": "@phosphor-icons/react",
      "version": "2.1.10",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Набір іконок Phosphor. Майже кожна іконка в CRM — звідси (через components/icons/appIcons).",
      "homepage": "https://phosphoricons.com",
      "usedIn": 3,
      "iconUrl": "https://www.google.com/s2/favicons?domain=phosphoricons.com&sz=128"
    },
    {
      "name": "@playwright/test",
      "version": "1.65.2",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Ганяє зібраний застосунок у справжньому браузері й клацає по ньому, як людина: відкриває дошки, закриває вікна, шукає. Ловить те, чого не бачить жоден тест коду, — наприклад блимання сторінки при закритті вікна.",
      "homepage": "https://playwright.dev",
      "usedIn": 1,
      "iconUrl": "https://www.google.com/s2/favicons?domain=playwright.dev&sz=128"
    },
    {
      "name": "@radix-ui/react-alert-dialog",
      "version": "1.2.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Вікна підтвердження — «Точно видалити?».",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-avatar",
      "version": "1.3.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Аватарка з відкотом на монограму, коли фото не завантажилось.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-checkbox",
      "version": "1.4.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Галочки у формах і списках.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-dialog",
      "version": "1.3.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Модальні вікна: діалог замовника, форма прорахунку, палітра команд.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 4,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-dropdown-menu",
      "version": "2.2.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Випадні меню: три крапки на картках і в рядках таблиць.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-label",
      "version": "2.1.19",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Підписи до полів, привʼязані до самого поля.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-popover",
      "version": "1.3.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Спливні картки біля елемента — як пояснення пакета на цій сторінці.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-select",
      "version": "2.4.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Випадні списки вибору у формах.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-separator",
      "version": "1.2.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Лінії-роздільники між блоками.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-slot",
      "version": "1.5.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Дозволяє кнопці прикинутись посиланням, не дублюючи стилі.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@radix-ui/react-tabs",
      "version": "1.2.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Вкладки — як «За шарами» / «За терміновістю» вгорі.",
      "homepage": "https://radix-ui.com/primitives",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=radix-ui.com&sz=128"
    },
    {
      "name": "@react-pdf/renderer",
      "version": "4.9.2",
      "layer": "platform",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Збирає PDF-документи — рахунки, специфікації, договори.",
      "homepage": null,
      "usedIn": 6,
      "iconUrl": "https://github.com/diegomura.png?size=64"
    },
    {
      "name": "@supabase/supabase-js",
      "version": "2.120.0",
      "layer": "data",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Через нього CRM говорить із базою: читає прорахунки, зберігає замовників, перевіряє права.",
      "homepage": null,
      "usedIn": 125,
      "iconUrl": "https://github.com/supabase.png?size=64"
    },
    {
      "name": "@tailwindcss/vite",
      "version": "4.3.5",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Підключає Tailwind до складальника: збирає CSS під час збірки.",
      "homepage": "https://tailwindcss.com",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=tailwindcss.com&sz=128"
    },
    {
      "name": "@tanstack/react-query",
      "version": "5.108.6",
      "layer": "data",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Памʼятає, що вже завантажено, і не питає базу двічі. Через нього ходять майже всі запити.",
      "homepage": "https://tanstack.com/query",
      "usedIn": 34,
      "iconUrl": "https://www.google.com/s2/favicons?domain=tanstack.com&sz=128"
    },
    {
      "name": "@tanstack/react-virtual",
      "version": "3.14.32",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Малює лише видимі рядки довгих списків. Без нього дошка з сотнями карток гальмувала б.",
      "homepage": "https://tanstack.com/virtual",
      "usedIn": 3,
      "iconUrl": "https://www.google.com/s2/favicons?domain=tanstack.com&sz=128"
    },
    {
      "name": "@testing-library/jest-dom",
      "version": "8.0.0",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-12-07T14:51:32+02:00",
      "bumpCommit": {
        "sha": "2bbf05e",
        "subject": "Панелі виїжджають з краю, пуші на web-push 4, Excel більше не залежить від чужого CDN (#14)"
      },
      "description": "Додає до тестів зрозумілі перевірки про розмітку: «видно на екрані», «поле має таке значення».",
      "homepage": null,
      "usedIn": 1,
      "iconUrl": "https://github.com/testing-library.png?size=64"
    },
    {
      "name": "@testing-library/react",
      "version": "16.3.3",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Дає тестам справді намалювати компонент, а не лише порахувати його логіку: без цього не перевіриш, чи закрилось вікно й чи не спитало зайвого.",
      "homepage": null,
      "usedIn": 68,
      "iconUrl": "https://github.com/testing-library.png?size=64"
    },
    {
      "name": "@testing-library/user-event",
      "version": "14.6.14",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Клікає й друкує в тестах так, як це робить людина, — з наведенням, фокусом і клавіатурою, а не одним синтетичним кліком.",
      "homepage": null,
      "usedIn": 20,
      "iconUrl": "https://github.com/testing-library.png?size=64"
    },
    {
      "name": "@tiptap/extension-link",
      "version": "3.35.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Посилання в редакторі ТЗ.",
      "homepage": "https://tiptap.dev",
      "usedIn": 3,
      "iconUrl": "https://www.google.com/s2/favicons?domain=tiptap.dev&sz=128"
    },
    {
      "name": "@tiptap/extension-underline",
      "version": "3.35.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Підкреслення в редакторі ТЗ.",
      "homepage": "https://tiptap.dev",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=tiptap.dev&sz=128"
    },
    {
      "name": "@tiptap/pm",
      "version": "3.35.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Рушій ProseMirror, на якому побудований редактор ТЗ. У коді не викликається — його вимагають самі розширення tiptap.",
      "homepage": "https://tiptap.dev",
      "usedIn": 3,
      "peerRequired": true,
      "iconUrl": "https://www.google.com/s2/favicons?domain=tiptap.dev&sz=128"
    },
    {
      "name": "@tiptap/react",
      "version": "3.35.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Редактор технічного завдання: жирний, списки, посилання.",
      "homepage": "https://tiptap.dev",
      "usedIn": 6,
      "iconUrl": "https://www.google.com/s2/favicons?domain=tiptap.dev&sz=128"
    },
    {
      "name": "@tiptap/starter-kit",
      "version": "3.35.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Базовий набір можливостей редактора ТЗ.",
      "homepage": "https://tiptap.dev",
      "usedIn": 5,
      "iconUrl": "https://www.google.com/s2/favicons?domain=tiptap.dev&sz=128"
    },
    {
      "name": "@types/node",
      "version": "24.19.4",
      "layer": "platform",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Опис типів Node для коду, що працює на сервері.",
      "homepage": null,
      "usedIn": 2,
      "peerRequired": true,
      "iconUrl": "https://github.com/DefinitelyTyped.png?size=64",
      "pinned": {
        "to": "node",
        "why": "мажор має збігатися з Node, інакше типи описують API, якого в рантаймі немає"
      }
    },
    {
      "name": "@types/opentype.js",
      "version": "1.3.10",
      "layer": "platform",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Опис типів бібліотеки контурів шрифту.",
      "homepage": null,
      "usedIn": 0,
      "iconUrl": "https://github.com/DefinitelyTyped.png?size=64"
    },
    {
      "name": "@types/react",
      "version": "19.3.3",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Опис типів React для перевірки типів.",
      "homepage": null,
      "usedIn": 1,
      "peerRequired": true,
      "iconUrl": "https://github.com/DefinitelyTyped.png?size=64"
    },
    {
      "name": "@types/react-dom",
      "version": "19.3.0",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Опис типів react-dom.",
      "homepage": null,
      "usedIn": 0,
      "peerRequired": true,
      "iconUrl": "https://github.com/DefinitelyTyped.png?size=64"
    },
    {
      "name": "@types/web-push",
      "version": "3.6.4",
      "layer": "platform",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Опис типів бібліотеки пуш-сповіщень.",
      "homepage": null,
      "usedIn": 0,
      "iconUrl": "https://github.com/DefinitelyTyped.png?size=64"
    },
    {
      "name": "@vitejs/plugin-react",
      "version": "6.3.1",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Навчає складальник розуміти React.",
      "homepage": null,
      "usedIn": 1,
      "iconUrl": "https://github.com/vitejs.png?size=64"
    },
    {
      "name": "babel-plugin-react-compiler",
      "version": "1.0.0",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "React Compiler: сам розставляє оптимізації, які раніше писали руками.",
      "homepage": null,
      "usedIn": 0,
      "peerRequired": true,
      "iconUrl": "https://github.com/facebook.png?size=64"
    },
    {
      "name": "class-variance-authority",
      "version": "0.7.1",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Описує варіанти вигляду компонента (розмір, тон) без каші з умов у класах.",
      "homepage": null,
      "usedIn": 5,
      "iconUrl": "https://github.com/joe-bell.png?size=64"
    },
    {
      "name": "clsx",
      "version": "2.1.1",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Крихітний помічник: склеює класи, пропускаючи порожні й вимкнені.",
      "homepage": null,
      "usedIn": 1,
      "iconUrl": "https://github.com/lukeed.png?size=64"
    },
    {
      "name": "cmdk",
      "version": "1.1.1",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Рушій палітри команд — того вікна, що відкривається на Cmd+K.",
      "homepage": null,
      "usedIn": 2,
      "iconUrl": "https://github.com/pacocoursey.png?size=64"
    },
    {
      "name": "date-fns",
      "version": "4.4.0",
      "layer": "data",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Робота з датами: дедлайни, періоди, «3 дні тому».",
      "homepage": null,
      "usedIn": 13,
      "iconUrl": "https://github.com/date-fns.png?size=64"
    },
    {
      "name": "dompurify",
      "version": "3.5.1",
      "layer": "data",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Чистить HTML від чужого коду перед показом — захист від підстановки скриптів.",
      "homepage": null,
      "usedIn": 2,
      "iconUrl": "https://github.com/cure53.png?size=64"
    },
    {
      "name": "eslint",
      "version": "10.16.0",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Лишився заради однієї перевірки — боргу перед React Compiler. Ті п'ять правил oxlint поки не тягне, тож вони ганяються окремо в CI.",
      "homepage": "https://eslint.org",
      "usedIn": 2,
      "peerRequired": true,
      "iconUrl": "https://www.google.com/s2/favicons?domain=eslint.org&sz=128"
    },
    {
      "name": "eslint-plugin-react-hooks",
      "version": "7.1.1",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Правила про React-хуки — саме він знайшов порожній Пульс. Заради нього ESLint і лишили.",
      "homepage": "https://react.dev/",
      "usedIn": 1,
      "iconUrl": "https://www.google.com/s2/favicons?domain=react.dev&sz=128"
    },
    {
      "name": "fflate",
      "version": "0.8.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Розпаковує DOCX і ODT у браузері: з договору у Word дістаємо текст, щоб CRM розпізнала номер і дату.",
      "homepage": "https://101arrowz.github.io/fflate",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=101arrowz.github.io&sz=128"
    },
    {
      "name": "heic-to",
      "version": "1.6.6",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Перетворює фото з айфона (HEIC) на JPG, коли браузер сам не вміє; вантажиться лише в мить вибору такого файлу.",
      "homepage": null,
      "usedIn": 1,
      "iconUrl": "https://github.com/hoppergee.png?size=64"
    },
    {
      "name": "jsdom",
      "version": "31.0.1",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-12-07T14:51:32+02:00",
      "bumpCommit": {
        "sha": "2bbf05e",
        "subject": "Панелі виїжджають з краю, пуші на web-push 4, Excel більше не залежить від чужого CDN (#14)"
      },
      "description": "Підроблений браузер для тестів, які працюють із розміткою.",
      "homepage": null,
      "usedIn": 1,
      "peerRequired": true,
      "iconUrl": "https://github.com/jsdom.png?size=64"
    },
    {
      "name": "netlify-cli",
      "version": "27.23.1",
      "layer": "platform",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Інструмент Netlify: піднімає функції локально, щоб перевіряти їх до викочування.",
      "homepage": null,
      "usedIn": 0,
      "iconUrl": "https://github.com/netlify.png?size=64"
    },
    {
      "name": "opentype.js",
      "version": "1.3.4",
      "layer": "platform",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Перетворює текст на контури, щоб кирилиця на картках Telegram малювалась без системних шрифтів.",
      "homepage": null,
      "usedIn": 2,
      "iconUrl": "https://github.com/opentypejs.png?size=64"
    },
    {
      "name": "oxlint",
      "version": "1.97.0",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Лінт: шукає підозрілі місця в коді за правилами. Написаний на Rust — увесь проєкт за 2 с замість 98,6 в ESLint.",
      "homepage": "https://oxc.rs/docs/guide/usage/linter",
      "usedIn": 0,
      "iconUrl": "https://www.google.com/s2/favicons?domain=oxc.rs&sz=128"
    },
    {
      "name": "pdfjs-dist",
      "version": "6.5.438",
      "layer": "platform",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Малює прев'ю PDF-вкладень прямо в браузері.",
      "homepage": "https://mozilla.github.io/pdf.js/",
      "usedIn": 4,
      "iconUrl": "https://www.google.com/s2/favicons?domain=mozilla.github.io&sz=128"
    },
    {
      "name": "react",
      "version": "19.3.1",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Основа всього інтерфейсу: перетворює дані на те, що видно на екрані, і сам вирішує, що перемалювати.",
      "homepage": "https://react.dev/",
      "usedIn": 450,
      "peerRequired": true,
      "iconUrl": "https://www.google.com/s2/favicons?domain=react.dev&sz=128"
    },
    {
      "name": "react-day-picker",
      "version": "10.0.2",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Календар вибору дати — той, що випадає в полях дедлайнів.",
      "homepage": "https://daypicker.dev",
      "usedIn": 3,
      "iconUrl": "https://www.google.com/s2/favicons?domain=daypicker.dev&sz=128"
    },
    {
      "name": "react-dom",
      "version": "19.3.1",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Частина React, яка власне малює в браузері.",
      "homepage": "https://react.dev/",
      "usedIn": 13,
      "peerRequired": true,
      "iconUrl": "https://www.google.com/s2/favicons?domain=react.dev&sz=128"
    },
    {
      "name": "react-easy-crop",
      "version": "6.2.5",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Обрізання картинки при завантаженні аватарки чи лого.",
      "homepage": "https://ValentinH.github.io/react-easy-crop/",
      "usedIn": 4,
      "iconUrl": "https://www.google.com/s2/favicons?domain=valentinh.github.io&sz=128"
    },
    {
      "name": "react-router-dom",
      "version": "7.18.7",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Адреси сторінок: що показати на /orders/estimates і як переходити між розділами без перезавантаження.",
      "homepage": null,
      "usedIn": 86,
      "iconUrl": "https://github.com/remix-run.png?size=64"
    },
    {
      "name": "recharts",
      "version": "3.11.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Графіки: стовпчики й площі на сторінках аналітики.",
      "homepage": null,
      "usedIn": 2,
      "iconUrl": "https://github.com/recharts.png?size=64"
    },
    {
      "name": "rollup-plugin-visualizer",
      "version": "7.3.0",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Малює карту бандла: що саме займає місце. Вмикається тільки вручну.",
      "homepage": null,
      "usedIn": 1,
      "iconUrl": "https://github.com/btd.png?size=64"
    },
    {
      "name": "sharp",
      "version": "0.35.6",
      "layer": "platform",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Обробка зображень на сервері: стискає й переганяє у webp картинки каталогу.",
      "homepage": "https://sharp.pixelplumbing.com",
      "usedIn": 25,
      "iconUrl": "https://www.google.com/s2/favicons?domain=sharp.pixelplumbing.com&sz=128"
    },
    {
      "name": "sonner",
      "version": "2.0.8",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Спливні повідомлення в кутку: «Збережено», «Не вийшло».",
      "homepage": "https://sonner.emilkowal.ski/",
      "usedIn": 115,
      "iconUrl": "https://www.google.com/s2/favicons?domain=sonner.emilkowal.ski&sz=128"
    },
    {
      "name": "tailwind-merge",
      "version": "3.7.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Розв'язує суперечки між класами Tailwind, коли їх складають із кількох джерел.",
      "homepage": null,
      "usedIn": 1,
      "iconUrl": "https://github.com/dcastil.png?size=64"
    },
    {
      "name": "tailwindcss",
      "version": "4.3.5",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Спосіб писати стилі короткими класами прямо в розмітці. Уся зовнішність CRM тримається на ньому.",
      "homepage": "https://tailwindcss.com",
      "usedIn": 2,
      "iconUrl": "https://www.google.com/s2/favicons?domain=tailwindcss.com&sz=128"
    },
    {
      "name": "tw-animate-css",
      "version": "1.4.0",
      "layer": "screen",
      "dev": true,
      "bumpedAt": "2026-12-07T14:51:32+02:00",
      "bumpCommit": {
        "sha": "2bbf05e",
        "subject": "Панелі виїжджають з краю, пуші на web-push 4, Excel більше не залежить від чужого CDN (#14)"
      },
      "description": "Готові анімації для Tailwind: появи, зникнення, плавні переходи панелей і вікон.",
      "homepage": null,
      "usedIn": 1,
      "iconUrl": "https://github.com/Wombosvideo.png?size=64"
    },
    {
      "name": "typescript",
      "version": "7.0.2",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Перевіряє типи: ловить помилки до запуску, а не в проді. Версія 7 — перевірка за 2,6 с замість 16.",
      "homepage": "https://www.typescriptlang.org/",
      "usedIn": 4,
      "iconUrl": "https://www.google.com/s2/favicons?domain=www.typescriptlang.org&sz=128"
    },
    {
      "name": "vite",
      "version": "8.4.1",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Складальник: перетворює сотні файлів коду на кілька, які розуміє браузер. Він же тримає локальний сервер для перевірок.",
      "homepage": "https://vite.dev",
      "usedIn": 7,
      "peerRequired": true,
      "iconUrl": "https://www.google.com/s2/favicons?domain=vite.dev&sz=128"
    },
    {
      "name": "vitest",
      "version": "5.1.2",
      "layer": "build",
      "dev": true,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Тести. Ті самі, що ганяються перед кожним пушем.",
      "homepage": "https://vitest.dev",
      "usedIn": 329,
      "peerRequired": true,
      "iconUrl": "https://www.google.com/s2/favicons?domain=vitest.dev&sz=128"
    },
    {
      "name": "web-push",
      "version": "4.0.0",
      "layer": "platform",
      "dev": false,
      "bumpedAt": "2026-12-07T14:51:32+02:00",
      "bumpCommit": {
        "sha": "2bbf05e",
        "subject": "Панелі виїжджають з краю, пуші на web-push 4, Excel більше не залежить від чужого CDN (#14)"
      },
      "description": "Надсилає пуш-сповіщення в браузер.",
      "homepage": null,
      "usedIn": 3,
      "iconUrl": "https://github.com/web-push-libs.png?size=64"
    },
    {
      "name": "web-vitals",
      "version": "6.2.3",
      "layer": "platform",
      "dev": false,
      "bumpedAt": null,
      "bumpCommit": null,
      "description": "Стандартні заміри швидкості від Google (відкриття, відгук, стрибки) — з браузерів працівників у вкладку «Швидкість» на сторінці «Здоровʼя».",
      "homepage": null,
      "usedIn": 1,
      "iconUrl": "https://github.com/GoogleChrome.png?size=64"
    },
    {
      "name": "xlsx",
      "version": "0.20.3",
      "layer": "screen",
      "dev": false,
      "bumpedAt": "2026-12-07T14:51:32+02:00",
      "bumpCommit": {
        "sha": "2bbf05e",
        "subject": "Панелі виїжджають з краю, пуші на web-push 4, Excel більше не залежить від чужого CDN (#14)"
      },
      "description": "Читає ексельки клієнтів прямо в браузері: з них імпортуються позиції прорахунку. Береться з офіційного CDN SheetJS, а не з npm, — у npm лишилась версія 2022 року з дірками розбору, а розбираємо ми саме чужі файли.",
      "homepage": "https://sheetjs.com/",
      "usedIn": 12,
      "iconUrl": "https://www.google.com/s2/favicons?domain=sheetjs.com&sz=128"
    },
    {
      "name": "zod",
      "version": "4.6.7",
      "layer": "platform",
      "dev": false,
      "bumpedAt": "2026-11-11T11:18:25+02:00",
      "bumpCommit": {
        "sha": "45e4e5f",
        "subject": "Сповіщення бота в Telegram: нейтральні кольори замість сіро-синіх, у «Команді» видно всіх, довгі списки гортаються сторінками"
      },
      "description": "Перевіряє, що дані, які прийшли ззовні, справді такі, як ми чекаємо: серверні функції звіряють із нею тіло запиту.",
      "homepage": "https://zod.dev",
      "usedIn": 33,
      "iconUrl": "https://www.google.com/s2/favicons?domain=zod.dev&sz=128"
    }
  ],
  "runtimes": [
    {
      "name": "node",
      "label": "Node.js",
      "version": "24",
      "layer": "platform",
      "iconUrl": "https://www.google.com/s2/favicons?domain=nodejs.org&sz=128",
      "note": "рантайм збірки й усіх функцій · з netlify.toml"
    }
  ],
  "guards": [],
  "tests": 3895,
  "testFiles": 327,
  "lintStubs": 28,
  "node": "24",
  "netlifyFunctions": 55,
  "sourceLines": 362500,
  "automation": {
    "workflows": [
      {
        "file": "ci.yml",
        "name": "Перевірки",
        "cron": null,
        "trigger": "на пуш, на PR"
      },
      {
        "file": "db-migrations.yml",
        "name": "Схема бази після злиття",
        "cron": null,
        "trigger": "на пуш"
      },
      {
        "file": "e2e-local.yml",
        "name": "Перевірки на тестовій базі",
        "cron": "40 3 * * *",
        "trigger": "на PR, за розкладом 40 3 * * *"
      },
      {
        "file": "e2e.yml",
        "name": "Наскрізні перевірки",
        "cron": "20 4 * * *",
        "trigger": "за розкладом 20 4 * * *"
      },
      {
        "file": "supplier-feeds.yml",
        "name": "supplier-feeds",
        "cron": "0 7 * * *",
        "trigger": "за розкладом 0 7 * * *"
      },
      {
        "file": "watchdog.yml",
        "name": "watchdog",
        "cron": "*/5 * * * *",
        "trigger": "за розкладом */5 * * * *"
      }
    ],
    "hooks": [
      "commit-msg",
      "post-commit",
      "pre-push"
    ],
    "plugins": [
      "/plugins/record-release"
    ]
  }
};
