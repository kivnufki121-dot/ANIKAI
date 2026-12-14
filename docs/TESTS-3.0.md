# Тесты 3.0

- `npm test`: 10/10 модульных тестов (SQLite, параметры каталога, изоляция окна YummyAnime, адаптер AniLiberty, обработка отсутствующих качеств, пагинация и HTTP-ошибки; сетевые ответы адаптера синтетические).
- `python tests/ui-smoke.py`: PASS (offline, поиск, медиатека, настройки, ручной источник; без видеопросмотра).
- `python tests/libria-ui.py`: PASS (синтетический API и HLS-объект, выбор серии 2.5, переключение URL качества, диагностика, ошибки и отсутствие видео).
- `python tests/playback.py`: PASS — проверка синтетического WebM через data URI в Chromium, не через production custom protocol.
- `node --input-type=module --check < src/controller.js`, `node --check electron/main.cjs`, `node --check electron/libria.cjs`: синтаксис.

Не тестировались: production Electron, сборка Vite/npm, EXE, Windows, live API, реальный HLS, доступность CDN, локальный медиапротокол. Тестовые изображения `tests/interface.png` и `tests/multisource.png` — Chromium и тестовые данные, не скриншоты реального Windows-релиза.
