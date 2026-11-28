# Scanner Natal Umum 2026 (`natal-checkin`)

Web check-in QR Code & daftar hadir live untuk **Ibadah Natal 2026** pakai Vite + Google Apps Script.

## Struktur Folder

```text
natal-checkin/
├── public/
├── src/
│   ├── main.js
│   └── style.css
├── .env.local          # Isi VITE_SCRIPT_URL (jangan di-push ke GitHub)
├── .gitignore
├── index.html
├── package.json
└── package-lock.json
```

## Jalanin di Lokal

```bash
npm install
npm run dev
```

Pastikan `.env.local` sudah diisi URL Web App Apps Script:

```env
VITE_SCRIPT_URL=https://script.google.com/macros/s/ID_DEPLOYMENT/exec
```

## Catatan Setup

- **Google Sheet:** Tab `Form Responses 1` dengan header sesuai `const H` di Apps Script.
- **Trigger Apps Script:** `sendQRCodeEmail` → *On form submit*.
- **Vercel:** Tambahkan Environment Variable `VITE_SCRIPT_URL` di Settings → Environment Variables sebelum deploy.