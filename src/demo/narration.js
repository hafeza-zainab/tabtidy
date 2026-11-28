export const narration = [
  {
    id: 'step-01', audio: '/demo-audio/step-01.mp3', covers: ['a'], cues: [{ at: 0, action: 'a' }],
    caption: "If you sell from home, your books probably live in chat messages and your memory. Maria owes you thirty-six dollars, until nobody remembers. Accounting apps want accounts, subscriptions, and your customers' details in someone else's cloud. TabTidy is different. You just type what happened, and it stays yours.",
  },
  {
    id: 'step-02', audio: '/demo-audio/step-02.mp3', covers: ['b'], cues: [{ at: 0, action: 'b' }, { at: 0.34, action: 'review-card' }, { at: 0.84, action: 'save-sale' }],
    caption: "Type a quick note: sold three candles to Maria, thirty-six dollars, she'll pay Friday. TabTidy turns it into a clean entry and asks you to confirm before saving. This tour uses a prepared result so it runs instantly and offline.",
  },
  {
    id: 'step-03', audio: '/demo-audio/step-03.mp3', covers: ['c'], cues: [{ at: 0, action: 'c' }],
    caption: 'Log a payment, or a sale in euros. Each amount is stored exactly, in its own currency, and currencies are never mixed. The maths is plain code, never the AI.',
  },
  {
    id: 'step-04', audio: '/demo-audio/step-04.mp3', covers: ['d'], cues: [{ at: 0, action: 'd' }, { at: 0.48, action: 'show-preview' }, { at: 0.68, action: 'focus-name' }, { at: 0.82, action: 'focus-number' }, { at: 0.94, action: 'cancel-preview' }],
    caption: 'Here is the hybrid idea. The first pass runs on your device, using Gemini Nano through Firebase AI Logic, so it works offline and your customer list stays put. If a note is too tricky, TabTidy can ask the cloud for a second opinion. But first it masks names and numbers, and shows you exactly what would be sent. Cancel, and nothing leaves your device.',
  },
  {
    id: 'step-05', audio: '/demo-audio/step-05.mp3', covers: ['e', 'f'], cues: [{ at: 0, action: 'e' }, { at: 0.62, action: 'f' }],
    caption: 'Every entry can be edited, with a visible history. Void a mistake and it is kept, never silently erased. People shows who owes you, per currency, and records a payment in one tap.',
  },
  {
    id: 'step-06', audio: '/demo-audio/step-06.mp3', covers: ['g'], cues: [{ at: 0, action: 'g' }],
    caption: 'Reports give weekly and monthly totals. For a plain-English summary, only anonymous totals go to the cloud, and only after you approve.',
  },
  {
    id: 'step-07', audio: '/demo-audio/step-07.mp3', covers: ['h'], cues: [{ at: 0, action: 'h' }, { at: 0.9, action: 'private-mode-off' }],
    caption: 'Want no cloud at all? Private mode keeps everything on-device and switches cloud features off.',
  },
  {
    id: 'step-08', audio: '/demo-audio/step-08.mp3', covers: ['i'], cues: [{ at: 0, action: 'i' }, { at: 0.92, action: 'close-session-panel' }],
    caption: 'And the How-this-ran panel is the proof: every request, whether it ran on-device or in the cloud, how long it took, and how many cloud calls were avoided.',
  },
  {
    id: 'step-09', audio: '/demo-audio/step-09.mp3', covers: ['j'], cues: [{ at: 0, action: 'j' }],
    caption: 'Export your data any time. TabTidy is for anyone running a tiny business who wants simple books without giving up their customers\' privacy. Hybrid isn\'t a gimmick here. It is the reason this works: private by default, powerful when you choose. TabTidy. Type it. Tidy it. Yours.',
  },
]

export default narration
