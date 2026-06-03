# Aevum Aevi Asset Tracker

AI-assisted learning prototype for NFC asset tracking.

Aevum Aevi is a small Express and SQLite web application for tracking shared tools and equipment. It was built as a practical software-learning project around a real operational problem: assets get checked out, moved, delayed, returned, retired, or lost, and teams need a simple way to see what happened.

This is a portfolio prototype, not a production SaaS product. It is included to show my exposure to web-app structure, routing, persistence, workflow design, security basics, and operational reporting.

Live demo: <https://aevum-aevi.com>

## What It Does

- Register assets with generated tag IDs.
- Use NFC stickers or QR-style scan links to open an asset scan page.
- Check assets out, check them in, verify them, or retire them.
- Track activity history by asset, worker, job number, and notes.
- Show dashboard, activity, and reporting views.
- Protect manager actions behind a PIN session.
- Store app data in SQLite.

## Why I Built It

My background is in data-centre and network infrastructure, where equipment, handover, records, and accountability matter. This project explores how a small business or site team could track shared assets without expensive hardware or a complex enterprise platform.

The project also helped me learn how a web application is put together: server routes, database schema, browser pages, sessions, validation, uploads, and reporting.

## Tech Stack

- Node.js
- Express
- SQLite with `better-sqlite3`
- HTML, CSS, JavaScript
- Express sessions
- Helmet, compression, rate limiting
- Multer for image uploads

## Run Locally

Requirements:

- Node.js 20 or later

Install dependencies:

```bash
npm install
```

Start the app:

```bash
npm start
```

Open:

```text
http://localhost:3000/dashboard
```

Default manager PIN for local/demo use:

```text
1234
```

Change the PIN from the manager area before using the app for anything real.

## Environment

Copy `.env.example` to `.env` if you want to run with custom settings.

```text
SESSION_SECRET=replace-with-a-long-random-string-min-32-chars
PORT=3000
NODE_ENV=development
```

In production mode, the app refuses to start without `SESSION_SECRET`.

## Tests

Run the static project check:

```bash
npm test
```

The test checks that the expected app files and package metadata are present.

## Public Portfolio Note

This repository is a cleaned public version of a private learning project. It intentionally excludes:

- private agent/workflow folders
- deployment notes and server scripts
- local databases
- uploaded user files
- long internal review notes

## Limitations

- No full automated test suite yet.
- The hosted demo is for portfolio review only; do not enter real asset, client, or personal data.
- The app uses a local SQLite database.
- It is a learning prototype and should not be treated as production-ready without further security and QA work.

## What I Would Improve Next

- Add a fuller test suite for routes and database operations.
- Add CSRF protection for mutating browser actions.
- Add a clearer demo data reset flow.
- Improve mobile QA across devices.
- Add screenshots and a short demo video.
