# Twiggy Genie

[Open Genie](https://twiggy-genie-mj.vercel.app) · [Streamable HTTP endpoint](https://twiggy-genie-mj.vercel.app/mcp) · [Architecture](ARCHITECTURE.md) · [Live eval transcript](docs/live-eval.txt)

Genie builds a cart from the supplied catalogue of 120 restaurants and 3,000 dishes across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. All orders are simulated. No real purchases or deliveries occur.

![Genie desktop interface](docs/desktop.png)

## Try it

Open the site as a guest or use **Sign in → Create account**. Set your city, address, budget, diet and allergens under **Preferences**. For the first example, keep Bengaluru selected.

> Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.

Expand the tool trace. Review the price and arrival time before saying “yes”. To try edits, use a ₹1,500 budget, clear the cart and ask for “spicy paneer”, then “swap the paneer for something less spicy” and “make it two”. Try “track order”, “cancel my order” before preparation, or “my usual” after a previous order.

- **Group orders** start with a dish in the cart. Select **Start group order**, copy the link and open it in a separate session. Only the host checks out.
- **Talk** opens a small animated assistant above the composer. Grant microphone access, then speak naturally. It keeps listening between turns and after checkout. Interrupt it by speaking, or press the × on the orb to finish.
- **[Sign in](docs/login.png)** starts spoken guidance. Select **Talk to Genie** for help choosing an account, registration or guest access. The microphone closes before credential entry. **Fill manually** silences guidance. Always type credentials privately.
- **Conversation history** restores your current chat after reload. The clock icon shows up to five previous chats. Each keeps up to 30 exchanges. Signed-in conversations follow your account. Guest history needs the original session. Try “I prefer spicy food”, then “recommend something” in a new chat. “Forget my tastes” removes that preference. Past chat text is retained separately.
- **Optional extras** can be tried on a non-vegetarian profile with at least ₹284 available. Say “order fried chicken”, ask “how much is it?” and accept or decline the dip. The next preview requires separate checkout approval. The original dataset lacks this pairing, so each city has two simulated menu specials, Crispy Fried Chicken at ₹249 and Garlic Yogurt Dip at ₹35. They appear in matching searches and restaurant menus. The original 3,000 records are unchanged.
- **Explore restaurants near me** requests browser location permission and displays restaurant cards, ratings where published and menu highlights. Ask “restaurants near Koramangala” followed by “What dishes are available in Sri Krishna Cafe?” Genie recognizes Sree Krishna Kafe, opens its menu, and understands “read more”, “order two masala dosas”, “yes”, and “track order”. The browser stays in Twiggy. Public Swiggy listing facts are dated and attributed in [external-restaurants.json](data/external-restaurants.json). Public Magicpin or map results are browsable when the provider responds. Selected dated dishes may be placed through the Twiggy simulator, with an explicit spoken test-booking preview. They do not send a restaurant order or take payment. The live Swiggy MCP endpoint returned HTTP 401 without OAuth. [Production access](https://mcp.swiggy.com/builders/access/) requires partner approval and a user-authorized session. For out-of-city bookings, say “change my delivery city to Chennai” with an empty cart.
- **Hinglish** supports common phrases such as “mujhe kuch tikha chahiye”, “do paneer”, “meetha” and “haan”. Meal suggestions change with Indian local time.
- On [mobile](docs/mobile.png), tap the shopping bag for your cart and preferences.

Genie combines a deterministic commerce planner using the official MCP client with a learned intent classifier. A frozen [MiniLM-L6 encoder](https://huggingface.co/Xenova/all-MiniLM-L6-v2) was downloaded in quantized form and given a trained linear classification head for discovery, suggestions, tracking, cart review, help and other requests. The head was fitted on 85 example utterances and evaluated on 14 held-out phrases (14/14 classification accuracy on this small authored split). Its prediction can help route a read-only request when the commerce planner has no specific match. It has no authority to add items or approve an order. The system uses no paid LLM key. Speech and semantic routing have limited vocabulary. External MCP assistants can use their own models.

### Voice and language

The [voice dock](docs/voice.png) remains visible while Genie shows menus and cart details. Speak in English, Tamil or Tanglish. The deterministic planner recognizes common mixed-language requests and restaurant-name aliases. Voice output uses a single English Kokoro af_kore neural speaker, including when a customer speaks Tamil. Short prompts, known menu names and prices use matching recordings. Arbitrary English replies use the same [Kokoro model](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) dynamically in a browser worker. If synthesis fails, Genie plays a short matching-voice retry prompt. It does not rotate system voices. This version prioritizes one consistent speaker, and does not synthesize fluent Tamil speech.

The browser may use native recognition at startup, then automatically uses the locally downloaded multilingual [Whisper Base](https://huggingface.co/onnx-community/whisper-base). On capable desktop browsers the larger [Whisper Small](https://huggingface.co/onnx-community/whisper-small) is prepared in the background and used after its assets are cached. It selects English or Tamil and gently biases continuation tokens for restaurant and dish names already in the conversation. Name aliases and explicit confirmation rules reduce errors on recognized text. Base, speech runtime, MiniLM and Kokoro can require about 210 MB total on first use. Small requires about 249 MB additional cached model data. Network and device memory can affect initial readiness. Local recognition sends only transcripts to the server. The orb stays active after each completed order until cancelled.

When a nearby request is made, browser location is sent directly to the [BigDataCloud client-side geocoder](https://www.bigdatacloud.com/docs/free-api/free-reverse-geocode-to-city-api) with the device’s permission. Only the resulting locality/city and rounded coordinates go to Twiggy. Map results use [Photon](https://github.com/komoot/photon) and [OpenStreetMap Overpass by Private.coffee](https://overpass.private.coffee/), bounded and cached for occasional demo queries. Production-scale usage would require a hosted or permitted dedicated provider. Map entries may not have menu, rating or availability information.

## Run locally

Use Node.js 24 and npm. The seed JSON is included. No service credentials are needed locally.

```sh
npm ci
npm start
# http://localhost:3000
```

Local data persists in `.local/twiggy.sqlite`. Run `npm run build` after changing the web JavaScript. The start script builds the browser bundle and copies both fonts. The app also supports `PORT` and `DB_FILE`.

The first build needs network access and `tar`. [speech-model.js](speech-model.js) verifies pinned Whisper Base, Whisper Small, MiniLM, Kokoro and Transformers.js assets and the phonemizer bundle. The larger Whisper decoder is split into static chunks to avoid oversized deployment assets. Generated assets stay out of Git.

## Get a test bearer

Every call creates an isolated account. Replace the base URL with `http://localhost:3000` for local use.

```sh
BASE=https://twiggy-genie-mj.vercel.app
TOKEN=$(curl -fsS "$BASE/api/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' \
  | node -p "JSON.parse(require('node:fs').readFileSync(0,'utf8')).token")
```

The response is `{"token":"…"}`. Use `Authorization: Bearer <token>` for MCP and commerce calls. Keep the token private. Diet accepts `veg`, `jain`, `eggetarian` or `nonveg`. The default profile is vegetarian in Bengaluru, with ₹500 and no listed allergens. Optional `address`, `lat` and `lng` specify delivery. Use both coordinates together. A text address alone uses the city centre for distance.

## MCP Inspector

After `npm ci`, run these commands in the same shell. The live deployment was checked with the official Inspector CLI and the SDK Streamable HTTP client. A normal browser GET cannot call an MCP tool.

```sh
npx --no-install mcp-inspector --cli "$BASE/mcp" --transport http \
  --method tools/list --header "Authorization: Bearer $TOKEN"

npx --no-install mcp-inspector --cli "$BASE/mcp" --transport http \
  --method tools/call --tool-name get_menu --tool-arg restaurant_id=R001 \
  --header "Authorization: Bearer $TOKEN"
```

In the Inspector UI select Streamable HTTP, set the URL to `https://twiggy-genie-mj.vercel.app/mcp`, and set the bearer header. Responses include typed structured content and serialized text. The stateless transport accepts POST. Clients should send `Accept: application/json, text/event-stream`.

| Tool | Example input and behavior |
| --- | --- |
| search_restaurants | `{"min_spice":4,"max_price":299,"max_eta_minutes":30,"veg":true}`. Also accepts cuisine, query, diet, exclude_allergens, min_rating, min_dish_rating, min_price, max_spice, restaurant_id, include_closed and per_restaurant |
| get_menu | `{"restaurant_id":"R001"}` lists eligible dishes and ETA |
| add_to_cart | `{"dish_id":"D0001","quantity":1}`. Optional operation is add, set, remove or clear. Use replace_dish_id for swaps |
| view_cart | `{}` returns verified lines, address, total and ETA |
| preview_order | `{}` returns the summary, confirmation_id and expiry. Show it and ask for approval |
| place_order | `{"confirmation_id":"<from preview>"}` only after approval. If requires_second_confirmation is true, ask again and use the rotated ID |
| track_order | `{}` for latest or `{"order_id":"<id>"}` |
| cancel_order | `{"order_id":"<id>"}` during PLACED or ACCEPTED |

The same eight operations accept JSON at `POST /api/<tool_name>`. The web API also has `POST /api/signup` with email, password (10–128 characters) and optional profile, `POST /api/login`, `POST /api/logout`, `GET /api/me`, `PUT /api/profile`, `GET /api/conversations`, `POST /api/new_chat`, `POST /api/chat` with a message and the latest displayed turn ID, and `GET /api/events/<order_id>`. Chat streams tool, delta and done events. Tracking streams status changes.

## Rules

The stored budget caps the full order. The catalogue price is the full price. One cart holds one restaurant. Travel takes the ceiling of great-circle distance at 25 km/h in minutes. Cart ETA adds the longest prep time, assuming parallel preparation. The dataset's is_open flag controls availability. Order status advances every 15 seconds and reaches DELIVERED after one minute.

Vegetarians exclude eggs and meat. Eggetarians can also eat egg dishes. Jain requires vegetarian and jain_friendly. Nonveg accepts all three dish categories, subject to allergens. Allergen labels are supplied by the synthetic catalogue. This demo cannot verify real food preparation or cross-contact.

## Tests and evaluation

```sh
npm test
npm run eval
npm run build
node tests/browser.js                    # installed Chrome required
node tests/welcome-browser.js            # login guide, manual entry, history
node tests/external-voice-browser.js     # full hands-free sourced menu demo booking
node tests/neural-browser.js tts         # actual dynamic Kokoro voice
node tests/neural-browser.js asr /tmp/genie-wav/mixed.wav # actual Whisper Small
node tests/explore-browser.js            # GPS permission, visible results and new location
node tests/intent-browser.js             # actual MiniLM browser inference
node tests/voice-browser.js              # simulated speech in a mobile viewport
node tests/voice-playback.js             # real playback with simulated input
node tests/voice-offer.js                # language changes and separate add-on consent
node tests/group-browser.js              # two isolated sessions
BASE_URL=https://twiggy-genie-mj.vercel.app npm run eval
```

The default test and eval runs use a temporary in-memory SQLite database. Leave BLOB_READ_WRITE_TOKEN unset for local tests. Setting BASE_URL creates fresh users and simulated orders on that host. The local runner disables streamed word pacing. The live test includes network and storage time.

The [language tests](tests/tanglish.test.js) cover mixed-script requests, follow-ups, refusals and constraints. To exercise real capture and inference using synthetic audio, run the following after building. Generating the samples requires macOS with Aman and Vani installed. You can also pass a 48 kHz mono WAV directly. The test stops at the preview. CHECK_INTERRUPT verifies the greeting paused during playback. TEST_FALLBACK simulates a failed native recognizer and shortens playback. Neither checks physical speakers or microphone quality.

```sh
python3 tests/make-audio.py /tmp/genie-wav
CHECK_INTERRUPT=1 node tests/microphone.js /tmp/genie-wav/english.wav en
node tests/microphone.js /tmp/genie-wav/tamil.wav ta
TEST_FALLBACK=1 node tests/microphone.js /tmp/genie-wav/mixed.wav mixed
```

**Live run on 23 December 2026** · [40 per-intent outcomes](docs/live-eval.txt)

| Measure | Result |
| --- | ---: |
| Task success | 35/40 (87.5%) |
| Measured constraint violations | 0/40 |
| Mean MCP calls per task | 3.10 |
| Mean end-to-end time per task | 2,107.8 ms |
| Model inference cost | US$0 |

[The evaluator](tests/eval.js) sends each sample through the HTTP chat endpoint and counts emitted MCP tool events. It checks the cart against the source catalogue, verifies no premature order, then sends explicit approval for eligible previews. Timing includes follow-up approvals and excludes user creation. Cost excludes hosting and any third-party MCP client. The 40 examples include repeated phrasings with different profiles. These results do not predict performance on every unseen request.

**Five failures stayed in the denominator.** Intent 5 asks for ten paneer biryanis in Pune on ₹400. Pune has no biryani restaurant and even the cheapest ten across all cities cost ₹1,840. Genie explains the conflict and stops before checkout. Intents 15 and 29 request chicken biryani in Delhi and Pune. Intents 20 and 34 request desserts in Mumbai and Hyderabad. The requested categories are absent there. Genie asks before changing the dish or city. Intent 6 names a missing restaurant, so the separate integration suite directly retrieves the real injected R007 record.

[Conversation tests](tests/conversation.test.js) cover add-on consent, price questions, language switching, account isolation and memory. The [12 commerce and chat regression tests](tests/flow.test.js) cover authentication, all eight schemas, dietary filters, invalid mutations, expiry, concurrent placement, isolation, stale browser tabs, group permissions and multi-turn edits. One test uses six D0001 portions at ₹343 with a ₹3,000 budget. The first approval at ₹2,058 only rotates the ID. The second creates one order. [Two more tests](tests/discovery.test.js) cover menu filtering and conversational follow-ups.

## Deployment

The hosted Express entry point is [api/index.js](api/index.js). Vercel rewrites both /api and /mcp to this function in Mumbai. For a separate deployment, link a new Vercel project, connect a private Blob store that supplies BLOB_READ_WRITE_TOKEN in production, then deploy.

```sh
vercel link
vercel blob create-store twiggy-state --access private --region bom1 --yes --environment production
vercel deploy --prod
```

[Architecture and trade-offs](ARCHITECTURE.md) · [Generated artwork and prompts](docs/artwork.md)
