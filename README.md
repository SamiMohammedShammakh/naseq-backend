# TaskFlow API (Node.js + Express)
`npm install && npm start` → http://localhost:3000
| Metot | Yol | Açıklama |
|---|---|---|
| GET | /api/tasks?status=&priority=&q= | Listele / filtrele |
| GET | /api/tasks/:id | Detay |
| POST | /api/tasks | Oluştur: `{"title":"Yeni görev","priority":"high"}` |
| PUT | /api/tasks/:id | Güncelle |
| DELETE | /api/tasks/:id | Sil |
| GET | /api/reports/summary | Özet rapor |

Veriler bellekte tutulur; sunucu yeniden başlayınca sıfırlanır.
