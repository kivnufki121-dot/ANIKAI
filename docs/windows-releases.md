# Установка ANIKAI для Windows x64

Для обычной установки выберите **[ANIKAI 8.5.6 • Автономный EXE](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.6/ANIKAI-8.5.6-Offline-Setup-x64.exe)**. Все компоненты плеера уже внутри. Node.js, Go и архив с исходниками для запуска не нужны.

1. Если в ANIKAI уже есть раздел **Настройки → Обновления**, воспользуйтесь [встроенной проверкой](guide.md#как-обновить-anikai-в-windows). Для первой установки скачайте EXE выше. Публичный выпуск доступен без входа в GitHub.
2. Если ANIKAI уже установлена, сохраните резервную копию медиатеки и полностью закройте приложение, включая значок в трее.
3. Скачайте EXE. Чтобы проверить файл, выполните в PowerShell в папке загрузки команду ниже. Сравните результат с SHA256SUMS.txt из релиза 8.5.6. Сборка не имеет цифровой подписи.
4. Запустите EXE, выберите папку и нажмите «Установить». В мастере можно создать ярлыки. Если нужно восстановить установленные файлы, повторно запустите тот же EXE и выберите восстановление.

```powershell
Get-FileHash -Algorithm SHA256 .\ANIKAI-8.5.6-Offline-Setup-x64.exe
```

Для совместного просмотра из разных городов установщик нужен только ведущему. Гость откроет ссылку из комнаты в браузере. [Как создать комнату и пригласить друга](guide.md#смотреть-вместе-через-интернет).

Для просмотра вдвоём можно [обменяться кодами](guide.md#как-смотреть-вдвоём-по-коду) и передать другу гостевой плеер прямо из программы.

## Архив выпусков

В каждой строке есть ссылка на автономный установщик и отчёт о запуске на Windows. Отчёт проверяет интерфейс, SQLite и воспроизведение WebM, HLS и DASH на встроенных образцах. Сетевые каталоги и работа на конкретной конфигурации ПК проверяются отдельно.

| Версия | Загрузка | Проверка Windows |
|---|---|---|
| [8.5.6](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.5.6) | [EXE для Windows x64](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.6/ANIKAI-8.5.6-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.6/Windows-smoke.json) |
| [8.5.5](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.5.5) | [EXE для Windows x64](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.5/ANIKAI-8.5.5-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.5/Windows-smoke.json) |
| [8.5.4](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.5.4) | [EXE для Windows x64](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.4/ANIKAI-8.5.4-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.4/Windows-smoke.json) |
| [8.5.3](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.5.3) | [EXE для Windows x64](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.3/ANIKAI-8.5.3-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.3/Windows-smoke.json) |
| [8.5.2](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.5.2) | [EXE для Windows x64](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.2/ANIKAI-8.5.2-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.2/Windows-smoke.json) |
| [8.5.1](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.5.1) | [EXE для Windows x64](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.1/ANIKAI-8.5.1-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.1/Windows-smoke.json) |
| [8.5.0](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.5.0) | [EXE • 220.9 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.0/ANIKAI-8.5.0-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.5.0/Windows-smoke.json) |
| [8.4.0](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.4.0) | [EXE • 220.8 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.4.0/ANIKAI-8.4.0-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.4.0/Windows-smoke.json) |
| [8.3.0](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.3.0) | [EXE • 220.8 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.3.0/ANIKAI-8.3.0-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.3.0/Windows-smoke.json) |
| [8.2.0](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.2.0) | [EXE • 220.8 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.2.0/ANIKAI-8.2.0-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.2.0/Windows-smoke.json) |
| [8.1.1](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.1.1) | [EXE • 220.8 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.1.1/ANIKAI-8.1.1-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.1.1/Windows-smoke.json) |
| [8.1.0](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.1.0) | [EXE • 220.8 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.1.0/ANIKAI-8.1.0-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.1.0/Windows-smoke.json) |
| [8.0.0](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v8.0.0) | [EXE • 200.9 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.0.0/ANIKAI-8.0.0-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v8.0.0/Windows-smoke.json) |
| [7.0.0](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v7.0.0) | [EXE • 200.9 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0/ANIKAI-7.0.0-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0/Windows-smoke.json) |
| [7.0.0-rc.1](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v7.0.0-rc.1) | [EXE • 200.9 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-rc.1/ANIKAI-7.0.0-rc.1-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-rc.1/Windows-smoke.json) |
| [7.0.0-beta.7](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v7.0.0-beta.7) | [EXE • 200.9 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.7/ANIKAI-7.0.0-beta.7-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.7/Windows-smoke.json) |
| [7.0.0-beta.6](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v7.0.0-beta.6) | [EXE • 200.9 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.6/ANIKAI-7.0.0-beta.6-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.6/Windows-smoke.json) |
| [7.0.0-beta.5](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v7.0.0-beta.5) | [EXE • 200.9 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.5/ANIKAI-7.0.0-beta.5-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.5/Windows-smoke.json) |
| [7.0.0-beta.4](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v7.0.0-beta.4) | [EXE • 200.9 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.4/ANIKAI-7.0.0-beta.4-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.4/Windows-smoke.json) |
| [7.0.0-beta.3](https://github.com/kivnufki121-dot/ANIKAI/releases/tag/v7.0.0-beta.3) | [EXE • 200.9 МБ](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.3/ANIKAI-7.0.0-beta.3-Offline-Setup-x64.exe) | [Отчёт](https://github.com/kivnufki121-dot/ANIKAI/releases/download/v7.0.0-beta.3/Windows-smoke.json) |

## Контрольные суммы SHA-256

```text
7bff9c1228e60e233aaa64688e7300bf6d14207850d1aeb7dd0fd6f4dcae7a52  ANIKAI-8.5.0-Offline-Setup-x64.exe
712507aab9b66ee8ddef8036b25352e77831a4dc537928d3a0a8dd6eb795a672  ANIKAI-8.4.0-Offline-Setup-x64.exe
8e612b57cbd81e5a2e038bc9e732992345fd5b6fcbfb71bc9ef83dfa02903f0d  ANIKAI-8.3.0-Offline-Setup-x64.exe
3b599660a93bc4ef3ea5a69d8f1d3eafe97baf3950d6dbed4eff748148eac0d0  ANIKAI-8.2.0-Offline-Setup-x64.exe
3cc49b119f3bf817897cb70f396d2735edcdf0cc1cfb732802419af8025ef73b  ANIKAI-8.1.1-Offline-Setup-x64.exe
5d20e02d1c55264ca033eb82bbe3b6845f1b331cfedee684a8b6cb14aac2d1c9  ANIKAI-8.1.0-Offline-Setup-x64.exe
8bf10a5688489eb4acc5557db931391164c7627f1c9d37d138c6f60bf19659fe  ANIKAI-8.0.0-Offline-Setup-x64.exe
cea51c0c128ef53bf098d1010676186a9e58330471b871bbb7cde7439752ee29  ANIKAI-7.0.0-Offline-Setup-x64.exe
d6c4ee644625b5e01755cdc245d74e7ac7a8ae15830be2d3464618da05b296b2  ANIKAI-7.0.0-rc.1-Offline-Setup-x64.exe
da2b1e66a6a93d224d2ecb6f1f6bd4383a4f780929f6cd0e5db5bdc6418ffb5a  ANIKAI-7.0.0-beta.7-Offline-Setup-x64.exe
78fbff163d19ae0b85453309390b4786cb12418259ec7973571ad069c7d3d24d  ANIKAI-7.0.0-beta.6-Offline-Setup-x64.exe
bef95837b1da97ed211ee4ae0354f4b8cea91a6c1c392d246cc0db5185da7f81  ANIKAI-7.0.0-beta.5-Offline-Setup-x64.exe
4649ba3c415d96523857992713102e68e8ee516d3ef49dd50de37f0ce88eb736  ANIKAI-7.0.0-beta.4-Offline-Setup-x64.exe
b202e9183de649aa82eb2dca30807d42fd9b061b2cd4ca61d3024f03f048e5f4  ANIKAI-7.0.0-beta.3-Offline-Setup-x64.exe
```

[Изменения по версиям](CHANGELOG.md) · [Инструкция для ПК и телефона](guide.md)
