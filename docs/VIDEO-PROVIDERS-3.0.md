# Источники и архитектура 3.0

- `electron/catalog.cjs`: Shikimori, метаданные.
- `electron/libria.cjs`: AniLiberty public API v1. `GET /anime/catalog/releases`, `GET /anime/releases/{id}`, `GET /app/status`. Фильтры и пагинация по спецификации. Отдельный namespace ID `libria-`. Поля `hls_480`, `hls_720`, `hls_1080` сохраняют исходные HTTPS URL, отсутствующие поля не отображаются. Опубликованные серии используют ordinal. Потоки не записываются в SQLite автоматически; они запрашиваются при открытии тайтла, с кратким кешем в памяти.
- `electron/yummy.cjs`: изолированное окно YummyAnime, без извлечения потоков и без чужих токенов.
- `src/controller.js`: список провайдеров, ручные источники, HLS.js, отдельные качества, управление плеером, медиатека.
- `electron/preload.cjs`: ограниченный IPC; запросы API выполняются в main. Внешние страницы не получают bridge. Не отключается webSecurity.
- Для новых видеопровайдеров: реализовать адаптер каталога и метод details, возвращающий `anime` и `episodes: [{ordinal,name,sources:[{id,name,type,url,variants:[{height,url}],managed:true}]}]`. Добавить проверку IPC, пространство ID и явный выбор провайдера. Подключать только разрешённые источники.

Документация API: https://api.anilibria.app/api/docs/v1/ и https://anipy.ru/ru/docs/py-aniliberty/api-notes/ (наблюдения стороннего SDK, не гарантия доступности). YummyAnime: https://api.yani.tv/swagger.
