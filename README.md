# ANIKAI Desktop 8.0.0

**[Скачать установщик ANIKAI 8.0.0 для Windows 10 и 11 x64](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.0.0/ANIKAI-8.0.0-Offline-Setup-x64.exe)** · [Все файлы](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.0.0)

8.0 добавляет совместный просмотр по Wi-Fi, подключение по QR-коду, чат, мобильный веб-плеер и перенос профилей через зашифрованный файл в синхронизируемой папке. Включены все изменения 7.0. Откройте «Ещё → Устройства и облако». [Инструкция для ПК и телефона](https://github.com/kivnufki121-dot/ANIKAI/blob/v8.0.0/docs/guide.md).

Перед обновлением сохраните копию медиатеки и закройте приложение, включая трей. Скачайте EXE, выберите папку и нажмите «Установить». В автономную сборку входят Electron, HLS.js и DASH. Интернет нужен для сетевых функций. Цифровая подпись Windows отсутствует.

Выпуск проходит автоматическую установку и проверку интерфейса, SQLite, WebM, HLS и DASH на Windows. Для проверки файла прилагается SHA256SUMS.txt. В разделе Source code находятся исходники.

[Установка и все версии EXE](docs/windows-releases.md) · [Все изменения](docs/CHANGELOG.md) · [Инструкция](docs/guide.md) · [Архив материалов Beta 2](docs/README-beta2.md)

Для скачивания войдите в GitHub под своей учётной записью с доступом к репозиторию. В разделе Releases раскройте Assets и выберите файл с окончанием `Offline-Setup-x64.exe`. Ссылка ведёт к готовому установщику. Папка с `package.json` и `BUILD-WINDOWS` содержит исходники.

![Главная страница ANIKAI Desktop 8.0](docs/screens/desktop-8.png)

## Разработка

Для запуска из исходников нужны Node.js 24 LTS и npm. Выполните в корне проекта

```sh
npm ci
npm run build
npm test
npm start
```

Команда `npm run build:react` отдельно проверяет TypeScript и альтернативный интерфейс Vite. После правок в src, electron и public выполните `npm run build`, затем в bootstrap выполните `go generate .` и `go test ./...`. Каталог direct-app и bootstrap/project.zip обновятся. Сценарий GitHub Actions Windows installer and release запускается вручную из main. Для следующего выпуска требуется новый номер версии.

Для проверок интерфейса в Linux установите Python 3, Playwright для Python и Chromium по пути `/usr/bin/chromium`. После сборки выполните `python3 scripts/test-ui.py`. Для выборочного запуска перечислите имена сценариев без расширений, например `python3 scripts/test-ui.py mobile-ui connect-ui`. Часть сценариев использует тестовые ответы каталогов. Мобильный тест запускает комнату на адресе 127.0.0.1 и открывает её в Chromium.

Постеры и обложки принадлежат правообладателям. [Источники изображений](public/art/CREDITS.txt) и [лицензия шрифта](public/fonts/Manrope-OFL.txt).
