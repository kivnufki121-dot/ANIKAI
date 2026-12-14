# Проверки 3.3

- Linux Node 22.16.0: 16/16 модульных тестов `npm test`.
- Chromium: 5/5 сценариев (ui-smoke, libria-ui, recovery, playback, multi-ui), с имитацией API/HLS; локальный синтетический WebM декодирован реально.
- Go: 3 теста bootstrap (проверка путей архива, SHA256, распаковка встроенного проекта).
- Кросс-компиляция GOOS=windows GOARCH=amd64 CGO_ENABLED=0 завершена, формат PE32+ x86-64.
- `npm ping`: EAI_AGAIN. Установка npm-зависимостей, Vite, Electron, EXE-плеер и запуск загрузчика Windows не проверены. CI не запускался. Live API и видео не проверены. Smoke-тест Windows подготовлен, но не выполнен.
