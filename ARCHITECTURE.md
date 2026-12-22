# Twiggy Genie architecture

The browser and remote MCP clients share one account, catalogue, and checkout policy per bearer identity. Each deployment runs a single Express application. The web app owns display and voice controls. The server owns order decisions.

```mermaid
flowchart LR
  Browser -->|POST /api/chat, SSE| Genie
  Genie -->|SDK client, memory transport| Tools
  Assistant -->|Bearer POST /mcp| Tools
  Browser -->|profile, cart, orders| API
  Tools --> Commerce
  API --> Commerce
  Commerce --> Catalogue[(Seed JSON)]
  Commerce --> Account[(Private Blob or SQLite)]
  Account -->|order status SSE| Browser
```

## Where to look

| Module | Responsibility |
| --- | --- |
| [src/app.js](src/app.js) | Authentication middleware, HTTP handlers and SSE framing |
| [src/store.js](src/store.js) | Passwords, sessions, account reads and conditional commits |
| [src/commerce.js](src/commerce.js) | Catalogue projection, search, eligibility, cart validation, approvals and status |
| [src/mcp.js](src/mcp.js) | Official SDK server, Streamable HTTP and local client |
| [src/genie.js](src/genie.js) | Intent extraction, conversation state, ranking and tool planning |
| [src/groups.js](src/groups.js) | Time-limited shared menu and add permission |
| [src/discovery.js](src/discovery.js) | Public neighbourhood and menu discovery, separate from order tools |
| [web/voice.js](web/voice.js) | Hands-free turn taking, speech synthesis and microphone lifecycle |
| [public/capture.js](public/capture.js) and [public/transcribe.js](public/transcribe.js) | Web Audio frames and on-device Whisper inference in a worker |
| [src/tanglish.js](src/tanglish.js) and [web/spoken.js](web/spoken.js) | Tamil and Tamil-English food vocabulary, choices, approvals and spoken summaries |
| [web/main.js](web/main.js) | Chat, trace, voice, profiles, cart and tracking UI |

## Data model and isolation

Static imports preserve the 120 restaurant IDs and 3,000 dish IDs. Each process indexes dishes by restaurant and ID. The restaurant projection discards all descriptions before search. The agent has no channel for interpreting those fields, including the injected text in R007.

Each private account document contains an optional email and salted scrypt password hash, up to five hashed session secrets with expiry, profile, cart lines, a pending preview, conversation context, optional invite and order snapshots. The login lookup key is derived from the normalized email. Guest keys are random. A bearer consists of the lookup key and a random secret. Knowing a key alone gives no access. Orders are located only inside the authenticated account.

A cart line stores just a dish ID and quantity. All pricing, diet, city, restaurant, ETA and allergen data comes from the catalogue. Eligible dishes must satisfy both the stored profile and any narrower filters. Unrecognized profile allergens fail closed. The dataset is a simulation and cannot establish real kitchen cross-contact safety.

Local SQLite uses a primary key and version-checked UPDATE. Production reads uncached private Vercel Blob documents and uses the previous ETag as an ifMatch condition. Concurrent edits conflict instead of silently overwriting each other. Each remote write commits before returning success. A chat turn executes against a request-local copy via the same SDK tool registry and commits once. A failed multi-item reorder restores the original state. The UI treats tool progress as provisional until the done event arrives.

## Asking, acting and consent

Genie uses a deterministic language parser and tool planner. It extracts quantities, prices, spice, diet, allergens, cuisine, named dishes, time limits and action words. It consults cart context for pronouns and edits. An ambiguous request gets one targeted question. A browsing request offers selectable matches. An order request ranks filtered results and adds a match. Ranking combines dish and restaurant ratings, ETA, and a meal-time preference. “Fastest” and “cheapest” override that ranking.

A dish swap is one replacement mutation. A requested total is divided across portions after subtracting other cart items. The profile budget is a hard ceiling. A past order can be restored only through fresh eligibility checks. No match leads to a refusal or question. The planner has limited vocabulary and can miss unusual wording or compound orders. For complex requests use one change at a time.

1. Preview validates the entire cart and stores a random 256-bit ID with the full summary for five minutes.
2. Genie shows the summary. Only a separate affirmative turn can spend the pending ID. The browser also returns the displayed turn identifier to prevent an old tab approving a different preview.
3. Placement checks ownership, expiry, the rebuilt summary, and the pending ID. Edits, new previews and profile changes supersede previous approvals.
4. Above ₹2,000 the first approval rotates the ID. No order exists until a second affirmative turn uses the new ID within the original window.
5. Order creation, cart clearing and ID consumption commit together. Two simultaneous requests using the same ID cannot both commit.

The server can enforce the preview, expiry and second call even when a remote model misbehaves. External MCP clients are responsible for showing the preview and obtaining human approval before invoking placement. Possession of an ID cannot prove what a third-party interface displayed.

## Simulation and group orders

Status is a function of elapsed time from the stored placement timestamp. Each 15-second interval moves one stage from PLACED to ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED. Cancellation before PREPARING overrides that function. The simulator survives cold starts and needs no resident worker. An authenticated event stream checks status every four seconds and reconnects after a bounded response.

The owner creates an invite after picking a restaurant. Its secret travels in the URL fragment and then a POST body. A guest uses a separate bearer. The group endpoint projects only a compatible menu, checks both profiles, validates the host cart and allows additions only. It never returns the host address, sessions, orders or confirmation. Host updates poll every eight seconds while sharing. Checkout, switching restaurants, clearing the cart, profile changes, explicit revocation or 30 minutes end the invitation.

## Limits and production trade-offs

This is a demonstration with simulated orders and no payments. A private per-user document keeps concurrency and deployment simple. Long histories increase read and write size. A higher-volume service should paginate orders in a transactional database, use shared rate limits and expire unused guest records. Current throttling is per server instance. Browser sessions use local storage and a same-origin content security policy. Use test details only. Voice recognition availability and audio processing depend on the browser.

## Spoken conversation and nearby advice

Talk opens a dedicated voice dialog and requests the microphone on the user gesture. The first turn begins with listening. It disables the input track during playback and while Genie processes a message. A playback watchdog and the Listen now control recover from missed speech completion events. Each transition increments a turn counter so late callbacks cannot send audio after a stop or restart.

During listening, an AudioWorklet supplies short frames for a responsive orb, waveform, meter and pause detection. It uses an adaptive threshold to detect quieter speech. A turn allows 22 seconds to begin speaking and 25 seconds of active speech. The default path accepts final browser transcripts only. If recognition fails or stalls, Genie resamples buffered speech to 16 kHz and transcribes it in a dedicated WebAssembly worker with quantized multilingual Whisper Base. Choosing on-device speech bypasses the browser recognition service. The worker prepares the model while the user speaks, downloads same-origin assets in resumable chunks and shares one model per session. The chat API receives text. Both paths use the same cart and confirmation rules. Tamil and Tanglish share the Tamil recognizer and a vocabulary of Tamil-script and Romanized food requests. The voice dialog shows the transcript and order preview, with explicit approval and refusal controls.

Checkout, cancellation, repeated silence, a stop command, a hidden tab or manual stop ends the session, releases the microphone and terminates the worker. The [browser test](tests/voice-browser.js) checks turn taking with simulated speech interfaces. The [audio test](tests/microphone.js) drives Chrome’s virtual microphone with a WAV through real capture, local inference and the chat API. Neither measures physical microphone or speaker quality.

For a nearby search, Genie asks for a neighbourhood and uses the saved city. The public [magicpin directory](https://magicpin.in/india/Bangalore/Koramangala/Restaurant/) receives the locality and optional food category. The app does not send saved addresses, account data or profile allergens. Only structured listing and menu fields are considered. The server restricts links to that directory, rejects redirects, and limits response size and time. It ranks local listings by stated restaurant rating, checks up to two menus and prioritizes popular items within budget. It never infers a dish-specific star rating. Unknown availability or diet details can limit results. For Jain or allergy restrictions it avoids recommending external dishes. Directory data has no order IDs, never enters the MCP commerce catalogue and cannot trigger cart updates. Recent successful reads can be reused for 15 minutes per instance.
