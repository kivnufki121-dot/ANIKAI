package main

import "strings"

// Stage indicators only: download size is not known here.
func wizardProgress(log string) (int, string) {
	switch {
	case strings.Contains(log, "Verified components saved to "):
		return 95, "Компоненты сохранены. Завершение установки…"
	case strings.Contains(log, "[4/4]"):
		return 80, "Этап 4 из 4: проверка запуска и видео"
	case strings.Contains(log, "[3/4]"):
		return 55, "Этап 3 из 4: видеобиблиотеки"
	case strings.Contains(log, "[2/4]"):
		return 25, "Этап 2 из 4: подготовка Electron"
	case strings.Contains(log, "[1/4]"):
		return 10, "Этап 1 из 4: распаковка приложения"
	default:
		return 0, "Выполняется операция…"
	}
}
