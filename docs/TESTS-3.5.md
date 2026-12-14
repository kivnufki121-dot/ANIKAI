# Проверки 3.5

Выполнено в Linux:
- node --test tests/*.test.cjs: 20/20.
- go test ./... (bootstrap): 7/7.
- GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build: успешно, PE32+ x86-64.
- python tests/direct-ui.py: локальное WebM воспроизводится в Chromium с ремаппингом URL.
- python tests/cache-ui.py: предупреждение о кэше, диагностический код и очистка кэша, имитация IPC.
- Реальные запросы electron/network.cjs: Shikimori DNS; AniLiberty DNS. Успешного сетевого запроса не было.

Не выполнено: установка и запуск на Windows, Electron IPC в Windows, HLS онлайн, реальные серии аниме, авторизация YummyAnime. EXE не подписан. Новые видеопровайдеры не добавлены. Кэш содержит только метаданные ранее загруженных страниц, не видео. Необходимо проверять разрешение на использование видеопотоков.
