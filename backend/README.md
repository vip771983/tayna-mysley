# Veda Diary backend

Текущий backend на гейтвее: Python ThreadingHTTPServer на 127.0.0.1:8790, nginx проксирует /diary/ на /.

## Запуск

python3 backend/server.py

В сервисе используется /opt/veda-backend/server.py и systemd-юнит veda-backend.service.
Публичный адрес: https://nipiromukef.beget.app/diary/.

## Гостевой режим

APK ожидает от GET /api/auth/mode ответ {"noauth": true} и затем вызывает
GET /api/auth/me без токена. Сейчас backend отдаёт это всегда; локальный PIN,
биометрия и шифрование дневника остаются на стороне приложения.

## Текущие заглушки

/api/auth/*, /api/ai/quota, /api/ai/chat, /api/ai/action, /api/pro/redeem
сейчас возвращают минимальные ответы для проверки входа и запуска APK.
