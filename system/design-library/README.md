# Библиотека стилей Bridge

- `index.md` — каталог для первого прохода. **Генерируется** `npm run docs:sync` из шапок файлов; руками не править.
- `styles/<id>.md` — полные спецификации; `styles/_common.md` — общие правила для всех стилей.
- `private/` — личные стили из источников, которые нельзя публиковать (например, промпты Refero). Папка в `.gitignore`; у неё свой сгенерированный `private/index.md`. Агент читает оба каталога.
- `fonts.json` — шрифты Google Fonts с проверенной кириллицей и разрешённые наборы иконок.

Проверку формата выполняет `npm test` (`system/test/design-library.test.js`, модуль `system/lib/design-library.js`).

## Шапка файла

```yaml
---
id: void-console              # совпадает с именем файла; по механизму, без бренда
name: Консоль в пустоте
family: dark-tech             # одна из семей в system/lib/design-library.js
status: sourced               # sourced — описан по реальному источнику; experimental — придуман Bridge
source:
  kind: superdesign           # superdesign | refero-private | superdesign-cc0 | bridge | site
  url: https://…
  author: Taus
  site: linear.app
  read: 2026-12-01
axes: {theme: dark, type: grotesk, density: medium, shape: slight, energy: calm}
hero: type                    # type | photo | object | interface | scene | illustration | data | device
carrier: product-ui            # главный носитель изображения
pages: [landing, multipage, blog]   # landing | multipage | blog | article | portfolio | shop | event
needs: "без чего стиль не работает"
neighbors: "ближайший стиль по id — и чем этот отличается"
---
```

## Разделы опытного стиля (`status: sourced`)

`## Суть` · `## Подписи стиля` · `## Токены` (таблицы с колонкой «Основание»; у шрифтов — колонка «Замена с кириллицей») · `## Композиция источника` · `## Компоненты` · `## Графика и эффекты` · `## Движение` · `## Запреты` · `## Продолжение: новые блоки` (3–4 разобранных примера блоков, которых нет в источнике) · `## Медиа: ChatGPT и Claude` · `## Пробелы источника`.

Сразу после заголовка `#` — строка-цитата `> …`: она попадает в каталог как «Механизм».

## Импорт нового стиля

1. **Источник.** Публичная страница с измеренными значениями (Superdesign design-systems, особенно авторы с измерением живого CSS, например Taus), промпт Superdesign CC0 или разбор реального сайта. Промпты Refero — только в `private/`.
2. **Отбор.** Не импортируй четвёртый вариант одного механизма: сравни оси и hero с каталогом. Новый стиль нужен, если он даёт другую семью или отличается от ближайшего соседа минимум по трём осям или по устройству hero.
3. **Перенос.** Значения переносятся точно с меткой «источник»; композиция, компоненты, графика, движение и запреты — подробно своими словами по-русски (не дословная копия чужого текста). Пробелы не заполняются выдуманными «точными» числами: либо «предложение», либо `MISSING` в разделе «Пробелы источника».
4. **Bridge-слой.** Подписи стиля, замена шрифтов на кириллические из `fonts.json`, «Продолжение: новые блоки» (тарифы, статья, FAQ, команда — то, чего нет в источнике), «Медиа: ChatGPT и Claude».
5. **Проверка.** `npm run docs:sync` (перегенерирует каталог) и `npm test`. Ошибки: `STYLE_FIELD_MISSING`, `STYLE_ID_MISMATCH`, `STYLE_FAMILY_UNKNOWN`, `STYLE_ENUM_INVALID`, `STYLE_NEIGHBOR_UNKNOWN`, `STYLE_SECTION_MISSING`, `STYLE_TOKEN_UNTAGGED`, `STYLE_FONT_NO_CYRILLIC`, `STYLE_BOILERPLATE` (одинаковые длинные строки в четырёх и более опытных стилях — признак шаблона вместо описания).

## Очередь импорта

В библиотеке 94 опытных стиля с superdesign.dev, все — с реальных сайтов; выдуманных и Refero-стилей в поставке нет. Ещё не перенесены подходящие системы: `planetscale`, `gilded-longhorn-editorial`, `hand-drawn-hypertenancy`, `blueprint-grotesk`, `corporate-deep-cobalt-editorial`, `periwinkle-console`, `neon-ledger-brutalism`, `deep-current-glass`, `lv-design-grafico`, `lavender-ledger-panels`, `terminal-cyan-ledger`, `terminal-amber-ledger`. Не переносить кабинеты приложений, экраны входа и страницы-загрузки — это не сайты. Пустые семьи каталога (локальный бизнес, документальная история и другие из строки «Семьи без стилей») пополняются в первую очередь: ищи в каталоге Superdesign системы, измеренные с реальных сайтов кафе, клиник, школ, отелей.

Опыт применения: после проекта, где стиль использовали, допиши в его файл, что сработало и что пришлось менять (раздел «Опыт применения»), — так библиотека проверяется в работе.
