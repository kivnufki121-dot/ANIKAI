# ANIKAI Desktop 7.0.0

**[Скачать установщик ANIKAI 7.0.0 для Windows 10 и 11 x64](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0/ANIKAI-7.0.0-Offline-Setup-x64.exe)** · [Все файлы](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v7.0.0)

ANIKAI 7.0 объединяет новую главную страницу, поиск по нескольким языкам, настройки плеера, профили и очередь загрузок. Отдельно отслеживается появление русской озвучки и повышение качества у связанных тайтлов AniLiberty. Уведомления включаются в настройках.

Перед обновлением сохраните копию медиатеки и закройте приложение, включая трей. Скачайте EXE, выберите папку и нажмите «Установить». В автономную сборку входят Electron, HLS.js и DASH. Интернет нужен для сетевых функций. Цифровая подпись Windows отсутствует.

Выпуск проходит автоматическую установку и проверку интерфейса, SQLite, WebM, HLS и DASH на Windows. Для проверки файла прилагается SHA256SUMS.txt. В разделе Source code находятся исходники.

[Все изменения](docs/CHANGELOG.md) · [Инструкция](docs/guide.md) · [Архив материалов Beta 2](docs/README-beta2.md)

## Разработка

Для запуска из исходников нужны Node.js 24 LTS и npm. Выполните в корне проекта

```sh
npm ci
npm run build
npm test
npm start
```

Команда `npm run build:react` отдельно проверяет TypeScript и альтернативный интерфейс Vite. После правок в src, electron и public выполните `npm run build`, затем в bootstrap выполните `go generate .` и `go test ./...`. Каталог direct-app и bootstrap/project.zip обновятся. Сценарий GitHub Actions Windows installer and release запускается вручную из main. Для следующего выпуска требуется новый номер версии.

Постеры и обложки принадлежат правообладателям. [Источники изображений](public/art/CREDITS.txt) и [лицензия шрифта](public/fonts/Manrope-OFL.txt).
