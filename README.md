# TabTidy

TabTidy is a lightweight bookkeeping app for tiny and home businesses around the world. It helps owners turn short notes into reviewable sales, payments, and expenses, then keep customer balances and reports in one place.

## How AI and privacy work

TabTidy uses Firebase AI Logic with the Gemini Developer API. When available, note parsing first uses Chrome's on-device Prompt API with `ONLY_ON_DEVICE`; it cannot silently fall back to the cloud. If the local model is unavailable or its result needs correction, TabTidy prepares a locally redacted request and shows the **What leaves your device** preview. The cloud retry runs only after the user approves that preview. Customer names, phone-like values, account-like numbers, and email addresses are masked before that request.

Private mode forces AI requests to `ONLY_ON_DEVICE` and blocks cloud actions. If the local model is unavailable or parsing needs a retry, the app explains that no cloud request was sent. The Reports **Write summary** action also requires the preview and sends aggregate amounts and currency codes only; it excludes customer names, item names, and notes.

Ledger entries, customers, settings, and edit history are stored in this browser's local storage. The AI session panel keeps request counts and timings in memory for the current page session; it does not store prompts.

## Setup

### 1. Prepare Chrome for on-device inference

Use desktop Chrome 139 or newer. Open `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`, enable the Prompt API flag, and restart Chrome. In Settings, choose **Prepare on-device model** and wait for the download to finish. The first download can take several minutes. Other browsers or devices can still use the cloud path after the user approves the privacy preview.

### 2. Configure Firebase

1. Create or select a Firebase project and register a Web app.
2. In Firebase Console, open **AI Services → AI Logic**, finish setup, and select the Gemini Developer API.
3. In Firebase Console, configure App Check for the Web app. During local development, use the debug provider. On first load, copy the generated debug token from Chrome DevTools Console and register it at **Security → App Check → Apps → Manage debug tokens**. Keep the token out of source control.
4. For a production site, register reCAPTCHA Enterprise for the Web app and use its site key as `VITE_RECAPTCHA_SITE_KEY`. Production initializes App Check with this reCAPTCHA provider; debug mode is development-only.

### 3. Configure local environment

Copy `.env.example` to `.env` and fill in the Firebase Web app configuration and reCAPTCHA Enterprise site key:

```powershell
Copy-Item .env.example .env
```

The variable names are `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID`, and `VITE_RECAPTCHA_SITE_KEY`. Do not commit `.env` or App Check debug tokens. Restart Vite after changing environment values.

## Run and validate

```sh
npm install
npm run dev
npm test
npm run build
```

Open the local URL printed by Vite. The first-run note explains the Chrome requirement. If the on-device model is not ready, the status chip says **Cloud only**; note parsing remains usable through its preview-gated cloud retry when App Check and Firebase AI Logic are configured.

Use **Settings → Load sample data** to add clearly labeled fictional USD and EUR records. **Clear all data** asks for confirmation before removing local records and settings.

## Firebase AI Logic at runtime

- [`src/firebase.js`](src/firebase.js) initializes Firebase, App Check, and the Gemini Developer API backend. It sets the debug token flag only in development and requests a debug token immediately in dev mode.
- [`src/ai/hybrid.js`](src/ai/hybrid.js) creates the Firebase AI Logic model, prepares the on-device model, routes inference, enforces Private mode, and records request timing.
- [`src/ai/parseNote.js`](src/ai/parseNote.js) validates structured note results, prepares redacted cloud retry text, and waits for the privacy preview before cloud parsing.
- [`src/ai/sessionLog.js`](src/ai/sessionLog.js) holds the in-memory session counts and recent request metadata.
- [`src/views/reports.js`](src/views/reports.js) shows the aggregate-only preview and requests an optional cloud-written summary only after approval.

## Hosting

`firebase.json` publishes Vite's `dist` directory and rewrites app routes to `index.html` for single-page navigation. Configure Firebase CLI access and select the intended project, then build and deploy Hosting with:

```sh
npx firebase-tools login
npx firebase-tools use --add
npm run build
npx firebase-tools deploy --only hosting
```

The deploy command is listed for release preparation; it has not been run as part of this setup.

## AI assistance disclosure

An AI coding assistant helped build TabTidy. The project owner remains responsible for reviewing the implementation, configuration, and release. The demo narration audio is an original recording by the author.

## What was built during the submission period (from Nov 11, 2026)

- A note log with a review-and-confirm flow, validation, and a local sample-result path.
- On-device-first note parsing, local redaction, the **What leaves your device** approval preview, and a Private mode that blocks cloud AI.
- A local ledger with currency-aware filters, entry details, edit history, voiding, customer balances, payment recording, and customer merging.
- Reports for weekly and monthly totals, customer balances, and top selling items, with values kept separate by currency.
- An optional cloud-written Reports summary that previews aggregate data and excludes names and notes.
- Firebase AI Logic and App Check setup for development and production.
- Settings for JSON/CSV export, JSON import, fake two-currency sample data, and confirmed local data clearing.
