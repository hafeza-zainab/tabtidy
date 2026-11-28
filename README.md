# TabTidy

**Plain, privacy-conscious bookkeeping for tiny and home businesses around the world.**

Live demo: https://tabtidy-m8kd.onrender.com

The free Render service may sleep when idle, so the first visit after a quiet period can take a while to wake up. Open the site and wait for it to load before recording or judging.

## Judge quick start

1. Open the app in desktop Chrome 139 or newer. The on-device model needs the Prompt API flag (`chrome://flags/#prompt-api-for-gemini-nano-multimodal-input`) enabled and Chrome restarted; the first model download can take several minutes. Without a ready model, note parsing uses the cloud only after the privacy preview is approved. Private mode requires the on-device model.
2. On a fresh app, choose **Watch the demo** or **Load sample data** in the empty Recent entries area. The demo uses prepared results and restores the data you had before it started.
3. Type a note on Log, choose **Parse note**, review the confirmation card, and save it. Cloud parsing can require Firebase setup and App Check; the preview appears before the request.

## How the app handles AI and data

The ledger, customer records, settings, reports, validation, and currency arithmetic run in the browser. Note parsing first requests on-device inference through Firebase AI Logic with `ONLY_ON_DEVICE`, so it cannot silently fall back to cloud. When local parsing is unavailable or its result needs a cloud retry, TabTidy masks names and identifying numbers, then shows **What leaves your device**. The retry proceeds only after approval. **Private mode** keeps AI requests on-device and disables cloud actions. If the local model is unavailable while Private mode is on, AI parsing is unavailable until it is prepared.

Firebase AI Logic is initialized in [`src/firebase.js`](src/firebase.js) and called by [`src/ai/hybrid.js`](src/ai/hybrid.js). Note validation and redacted retry preparation live in [`src/ai/parseNote.js`](src/ai/parseNote.js); Reports builds its aggregate-only preview in [`src/views/reports.js`](src/views/reports.js). Records are stored in this browser's local storage. The AI session log in [`src/ai/sessionLog.js`](src/ai/sessionLog.js) is in-memory for the current page session.

## Local setup

1. Install Node.js and dependencies with `npm install`.
2. Copy `.env.example` to `.env`, then fill in the Firebase Web app configuration and `VITE_RECAPTCHA_SITE_KEY` for the production reCAPTCHA Enterprise provider. `.env` is ignored by Git. Restart Vite after editing it.
3. In Firebase Console, enable Firebase AI Logic with the Gemini Developer API. Configure App Check for the Web app. Development uses the App Check debug token; register the generated browser debug token in Firebase Console. Production uses the reCAPTCHA Enterprise provider and site key.
4. Run `npm run dev` and open the local URL in desktop Chrome 139+. Enable the Prompt API flag above and use Settings → **Prepare on-device model** to download it.

```sh
npm run dev
npm test
npm run build
```

Firebase Hosting serves the Vite `dist` output with a single-page fallback. After configuring CLI access and selecting the correct project, deploy with:

```sh
npx firebase-tools login
npx firebase-tools use --add
npm run build
npx firebase-tools deploy --only hosting
```

## Disclosures

An AI coding assistant helped build TabTidy. The guided demo-tour approach is reused from the author's earlier CampusSync project and was rewritten for TabTidy.

The narration was generated with **Cartesia text-to-speech** from the script in [`src/demo/narration.js`](src/demo/narration.js); it was not recorded by the author. Cartesia's current Terms limit use to personal, non-commercial purposes unless the subscription tier expressly permits commercial use. Its pricing page lists a commercial-use license on Pro. Cartesia's terms do not specifically classify public competition entries, and the tier used to generate this narration is not recorded here, so confirm the applicable tier and the competition's rules before submission.

TabTidy is distributed under the [Apache License 2.0](LICENSE).

## What was built during the submission period (from Nov 11, 2026)

- A note log with a review-and-confirm flow, validation, and a prepared local sample-result path.
- On-device-first note parsing, local redaction, the **What leaves your device** approval preview, and a Private mode that blocks cloud AI.
- A local ledger with currency-aware filters, entry details, edit history, voiding, customer balances, payment recording, and customer merging.
- Reports for weekly and monthly totals and ranked balances/items, with amounts kept separate by currency.
- An optional cloud-written Reports summary using aggregate data after an approval preview.
- Firebase AI Logic and App Check setup for development and production.
- Settings for JSON/CSV export, JSON import, fictional USD and EUR sample data, and confirmed local data clearing.
- A guided tour with prepared results, narrated captions/audio, and backup-and-restore behavior.
