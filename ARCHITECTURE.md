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

Static imports preserve the 120 restaurant IDs and 3,000 dish IDs. Each process indexes dishes by restaurant and ID. D8000–D8011 are simulated chicken and dip specials across six restaurants. The seed map stays unchanged. Selected dated public listing dishes have separate R901+ and D9000+ simulation IDs. They are excluded from broad catalogue search and exposed through an explicit restaurant selection. External demo cart and order schemas carry provenance and a simulation flag. Unknown allergens or Jain suitability reject these items. Price, quantity, ownership and confirmation checks are enforced by the same MCP commerce tools. The restaurant projection discards all descriptions before search. The agent has no channel for interpreting those fields, including the injected text in R007.

Each private account document contains an optional email and salted scrypt password hash, up to five hashed session secrets with expiry, profile, cart lines, a pending preview, conversation context, optional invite and order snapshots. The login lookup key is derived from the normalized email. Guest keys are random. A bearer consists of the lookup key and a random secret. Knowing a key alone gives no access. Orders are located only inside the authenticated account.

A cart line stores just a dish ID and quantity. All pricing, diet, city, restaurant, ETA and allergen data comes from the catalogue. Eligible dishes must satisfy both the stored profile and any narrower filters. Unrecognized profile allergens fail closed. The dataset is a simulation and cannot establish real kitchen cross-contact safety.

Local SQLite uses a primary key and version-checked UPDATE. Production reads uncached private Vercel Blob documents and uses the previous ETag as an ifMatch condition. Concurrent edits conflict instead of silently overwriting each other. Each remote write commits before returning success. A chat turn executes against a request-local copy via the same SDK tool registry and commits once. A failed multi-item reorder restores the original state. The UI treats tool progress as provisional until the done event arrives.

The account holds up to 30 current exchanges and five archived threads. New chat and profile edits archive the previous thread, discard pending actions and preserve explicit taste memory. Reload restores the current text and only unexpired actions. Archive views are read-only. The planner uses a structured taste preference for broad recommendations and recognizes explicit mood and urgency phrases. It never executes archived messages.

## Asking, acting and consent

Genie uses a deterministic language parser and tool planner. It extracts quantities, prices, spice, diet, allergens, cuisine, named dishes, time limits and action words. It consults cart context for pronouns and edits. An ambiguous request gets one targeted question. A browsing request offers selectable matches. An order request ranks filtered results and adds a match. Ranking combines dish and restaurant ratings, ETA, and a meal-time preference. “Fastest” and “cheapest” override that ranking.

A dish swap is one replacement mutation. A requested total is divided across portions after subtracting other cart items. The profile budget is a hard ceiling. A past order can be restored only through fresh eligibility checks. No match leads to a refusal or question. The planner has limited vocabulary and can miss unusual wording or compound orders. For complex requests use one change at a time.

For fried chicken, Genie checks the same restaurant’s menu against remaining budget, dietary, allergen and ETA constraints. An eligible dip gets a five-minute offer bound to the current turn. A price question leaves the offer open. A separate affirmative response adds it. Declining skips it. Both paths preview the final cart. Any cart mutation revokes the offer.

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

Talk opens the non-modal listening orb and requests microphone access. A login guide can route the customer to the right form, stopping capture before credentials. Short English prompts play bundled Kokoro WAVs. For menu recommendations and common previews, [playback.js](web/playback.js) selects recordings using dish names, quantity, total and ETA from the verified result. It fetches and decodes all parts in parallel, removes encoder padding and plays one interruptible Web Audio buffer. Unsupported combinations are dynamically synthesized by [tts.js](public/tts.js) with the same Kokoro af_kore voice and a local phonemizer. A matching prerecorded retry phrase handles synthesis failure. The English voice stays fixed even when the user selects Tamil dishes or speaks Tamil. High-value previews include the second-approval warning. Replaying a reply runs no tools. Voice requests skip simulated word delays after the server saves the turn. A watchdog handles lost completion events. Each transition increments a counter so expired callbacks cannot send a turn.

The audio worklet feeds the orb, waveform and energy detector. During playback an echo-cancelled track keeps about 550 ms of rolling audio. About 160 ms of sustained voice energy pauses the speaker and passes those frames to local recognition. Speaker leakage and background noise can still cause false starts. During listening, a pause of about one second ends the turn. After 22 seconds of quiet the listener rearms automatically. An utterance is limited to 25 seconds of speech. Capture is muted during processing.

The browser can supply final transcripts while the quantized Whisper Base worker prepares its cached files. The recognizer automatically switches when browser recognition fails or the detected language benefits from Whisper. Failed recognition, interruptions and uncertain results use buffered audio resampled to 16 kHz. The decoder chooses the stronger Tamil or English language token and softly biases continuation tokens for current restaurant and dish names. On desktops with suitable resources a background job downloads and caches Whisper Small weights. The next recognition promotes to the larger checkpoint once the assets are ready, with Base as the initial model. Small decoder chunks are integrity-checked at build and reassembled in browser cache. Tamil and common Latin spellings normalize requests. Only text reaches the commerce planner. Spoken and typed messages use identical tool and approval rules.

Checkout and order cancellation return to listening. A spoken stop command or the dock’s close control releases the microphone and terminates the worker. Switching tabs pauses capture. The [browser test](tests/voice-browser.js) checks turn taking with simulated speech interfaces. The [audio test](tests/microphone.js) drives Chrome’s virtual microphone with a WAV through real capture, local inference and the chat API. Neither measures physical microphone or speaker quality.

For nearby discovery, the browser requests geolocation and resolves the current city/locality through BigDataCloud’s free client-side endpoint. It passes a rounded position and locality to the server. [locations.js](src/locations.js) resolves explicit destinations independently of the current device or delivery profile. A location-aware result changes the visible exploration location. Delivery preferences stay explicit to preserve saved addresses and existing carts. [explore.js](src/explore.js) uses attributed, dated Swiggy listing records, then the public magicpin menu directory or nearby OpenStreetMap map features through bounded Photon and Overpass requests. It sends no saved street addresses or account credentials to those sources. The public data lacks verified allergens and live availability, so restricted profiles receive no external dish suggestions. Restaurant cards preserve source attribution while letting the customer explore menus in place. Named selection resolves before geography, including Sri/Sree and Cafe/Kafe variants. Selected public listings with sourced prices have simulated commerce IDs; other external results stay advisory. The agent never represents those simulated bookings as provider fulfillment. Discovery responses are cached, with occasional-use provider limits.


## Rebuilding English audio

The checked-in WAV and AAC assets work without an inference service. The [offline generator](scripts/render-voice.mjs) and [external menu generator](scripts/render-external-voice.mjs) uses kokoro-js 1.2.1, the local quantized Kokoro-82M v1.0 ONNX checkpoint, its tokenizer files and the af_kore voice. Set `VOICE_TOOLS` to a directory containing node_modules with kokoro-js installed and `KOKORO_MODEL` to the local model directory. Run `node scripts/render-voice.mjs`, `node scripts/render-external-voice.mjs` and then `node scripts/encode-voice.mjs` on macOS with afconvert. Intermediate menu WAVs stay out of Git and deployment. Run `npm test` to check phrase coverage. `SAVE_SAMPLE=docs/genie-sample.wav node tests/voice-playback.js` captures the greeting and actual checkout audio buffer without recording system output.


## Trained intent classifier

The browser downloads a pinned quantized MiniLM-L6 encoder and the learned linear head. [train-intent.mjs](scripts/train-intent.mjs) fits the head using normalized mean-pooled embeddings on 85 examples and evaluates 14 held-out queries. With the model warmed, the browser worker sends a high-confidence intent hint with the original input. The server uses only bounded discovery, suggestion, review, tracking and help actions when the deterministic parser has no explicit selection or confirmation context. Cart changes and purchases require the existing commerce policies and explicit input. The trained head can be regenerated with `VOICE_TOOLS=/path/to/node_modules_parent node scripts/train-intent.mjs` after `npm run build` and installing Transformers.js 3.8.1 in that directory.
