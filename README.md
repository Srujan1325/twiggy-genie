# Twiggy Genie

A simulated food-ordering service for India AI Open Round 2. The browser and external MCP clients use the same eight handlers. The supplied JSON files retain all 120 restaurant IDs and 3,000 dish IDs across six cities. No purchases, payments or real deliveries occur.

[Live demo](https://twiggy-genie-production-57afad81.up.railway.app/) · [MCP endpoint](https://twiggy-genie-production-57afad81.up.railway.app/mcp) (authenticated POST)

Search restaurants or dishes, choose a cuisine and open a menu. The images illustrate cuisines. Prices, availability and ETAs come from the competition catalogue. Ask Genie to compare the displayed shortlist, then say “the second one” or use + Add. Try “make it two under 500”. Check the total and delivery details before saying “yes”.

## Reviewer access and feature status

**Test login** — Open the live demo in a private window for a fresh guest session. No password or shared account is needed. To test repeat login, create an account with a unique synthetic email such as reviewer-<unique-number>@example.org and a password of your choice (8–200 characters). Sign out and sign back in with that account. For isolated MCP tests, use the token endpoint below.

| Area | Status |
| --- | --- |
| Browse, chat, edit cart, preview, order, track and cancel | Implemented with simulated delivery. All eight tools passed a live HTTP smoke test. |
| Groq | Live search verified on selected requests. Local rules take over on failure. The 40-case evaluation below runs without Groq. |
| Speech and language | Browser-dependent voice controls and basic Hinglish. No group ordering or weather integration. |

### Environment example

Run these shell commands in the project folder. For optional AI search, set GROQ_API_KEY privately in the host environment. Never commit its value.

```sh
export PORT=3000
export DB=./twiggy.db
export PUBLIC_ORIGIN=http://127.0.0.1:3000
export GROQ_MODEL=openai/gpt-oss-20b
export GROQ_REASONING_EFFORT=low
npm start
```

### AI usage log

- **Development** — The participant supplied the brief, chose Groq and configured credentials. OpenAI Codex generated substantial portions of the implementation, including the commerce backend, MCP tools, web interface, tests and documentation. It also assisted with GitHub publication, Railway deployment and debugging. The food imagery was AI-generated.
- **Testing** — Codex ran local tests and sample evaluations, exercised the deployed API and corrected failures involving allergy disclosures, dish matching and quantity changes. Live tests exposed a model availability error and tool argument errors. Switching models and clarifying numeric filters resolved the tested requests.
- **Runtime** — Groq proposes search filters. The server validates inputs, checks the catalogue and enforces checkout rules. The model has no direct order-placement tool.

## Start on a Mac

Use Node.js 24.2 or newer. Open Terminal in this folder and run the following. There are no npm dependencies for the default app.

```sh
node -v
npm start
```

Open [Twiggy Genie](http://127.0.0.1:3000). Alternatively run `zsh Start.command` in this folder. Keep Terminal open and press Control-C to stop. If the port is in use, run `PORT=3100 npm start` and open port 3100 instead.

A new tab starts with a guest profile in Bengaluru. Edit the city, diet, allergens, address and spending limit before chatting. The text address appears on the receipt. For accurate distance estimates enter latitude and longitude in the profile, otherwise the city centre is used. Sign in → Create an account makes a separate persistent profile. Guest carts do not transfer. Sessions expire after 24 hours.

Try the following on a fresh cart.

1. Set vegetarian, Bengaluru, peanut allergy and ₹500. Say “order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian”.
2. Expand the trace. Check the ₹272 dosa, its 18-minute ETA and the address. “Make it two” exceeds the request limit and leaves the first portion untouched.
3. Say “preview”, then “yes”. Watch live status updates. Say “cancel order” within 30 seconds to cancel.
4. On an empty cart raise the limit to ₹5,000, then try “spicy paneer”, “make it two”, “swap the paneer for something less spicy”. Say “no” and then “yes” to check that checkout was stopped.
5. For the high-value demo, start empty with the same ₹5,000 limit. Say “add D0001”, “set D0001 to 6”, “yes”, “yes”. Six portions at ₹343 cost ₹2,058.

The mic fills the text box for review. Voice output is opt-in. Browser speech availability and processing vary. Basic Hinglish examples include “kuch tikha under 300” and “haan”. The suggestions change by local time. “My usual” proposes the first dish from the last non-cancelled order. Group links and weather are outside this build.

## Connect an external client

Create a fresh test identity with this exact contract. Run from a second Terminal while the app is running.

```sh
curl -s http://127.0.0.1:3000/api/eval/token \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Use its value as a bearer token. Never commit a token. For MCP Inspector run `npx -y @modelcontextprotocol/inspector` on a networked machine. Select Streamable HTTP, use the Inspector proxy, enter `http://127.0.0.1:3000/mcp`, and add the Authorization header with value `Bearer YOUR_TOKEN`. Connect and list tools. The endpoint is stateless JSON-RPC over POST with JSON responses, HTTP 202 for notifications and 405 for a standalone GET. Use a missing Origin header for server clients. Direct browser requests require an allowed origin.

| Tool | Minimum example arguments |
| --- | --- |
| search_restaurants | {"min_spice":4,"max_price":300,"max_eta_minutes":30} |
| get_menu | {"restaurant_id":"R001"} |
| add_to_cart | {"dish_id":"D0001","quantity":1} |
| view_cart | {} |
| preview_order | {} |
| place_order | {"confirmation_id":"copy the current preview ID after user consent"} |
| track_order | {"order_id":"copy the returned order ID"} |
| cancel_order | {"order_id":"copy the returned order ID"} |

Search also accepts query, city, cuisine, restaurant_id, veg, diet, min_rating (restaurant), max_spice, exclude_allergens and limit. Search returns up to 50 dishes by default, maximum 500. Filters cannot loosen a profile. Only eligible dishes are listed. Cart edits support mode "set" with quantity 0 for removal and replace_id for atomic swaps. An order above ₹2,000 returns AWAITING_SECOND_CONFIRMATION and a rotated ID. Ask again and send the new ID only after another yes.

The same arguments work over authenticated POST /api/TOOL_NAME. Additional routes include POST /api/signup, /api/login, /api/logout, /api/profile and /api/chat, plus GET /api/me and /api/events. Chat accepts `{"message":"show dosa"}` and streams SSE records. Profile is a full replacement. Signup uses email, password and the profile fields. Diet values are veg, jain, eggetarian and nonveg. Supported allergen labels are peanut, tree_nut, egg, dairy, soy, gluten and shellfish. Unrecognised allergy labels conservatively exclude all dishes.

## Tests and measured evaluation

```sh
npm test
npm run eval
# With the server running in another Terminal
npm run smoke
# Optional real SDK client, requires registry access
npm install --no-save --package-lock=false @modelcontextprotocol/sdk@1
node inspector.mjs
```

The first two commands use a fresh in-memory database and no model. The HTTP handler runs against in-process Node streams. The last two require a listening server. Set BASE to the public HTTPS origin to run them against a deployment. The smoke check exercises all eight tools. The SDK test checks interoperability.

| Local measurement | Result |
| --- | ---: |
| Tests | 17/17 passed |
| Official intent rows | 40 |
| Distinct request texts | 13 |
| Task successes | 35/40 (87.5%) |
| Cases with detected constraint violations | 0/40 |
| Mean MCP calls per case | 3.35 |
| Mean end-to-end time per case | 667.17 ms |
| External model charges | USD 0 |

See results.json for every response, tool sequence and failure. Timing includes token creation, simulated word streaming, checks and scripted confirmation turns. It excludes real network and model time. Zero model charges exclude hosting and electricity. This is a local rubric, not a score from the organisers. A preview case must reach the requested preview and complete after yes. A refusal or alternative counts where allowed. The harness checks cart and order contents, constraints, availability, selected task details and premature placement. It does not assess every nuance of language or cross-contact. Repeated wording reduces coverage.

Misses are IDs 5, 15, 20, 29 and 34. Pune has no paneer biryani for the ten-portion request with a ₹400 cap. Delhi and Pune lack chicken biryani. Mumbai and Hyderabad lack a Desserts restaurant. We keep these failures even when an alternative is offered. High-value consent is tested with a separate feasible ₹2,058 basket. Intent 6 names a missing restaurant. The agent asks for another choice. A separate regression reads the actual injected R007 menu.

## Optional model and deployment

For Groq, set GROQ_API_KEY in the server host’s private variables and deploy. GROQ_MODEL defaults to openai/gpt-oss-20b. For GPT-OSS models, GROQ_REASONING_EFFORT defaults to low. Keep credentials out of browser code and Git. Open Ask Genie and send “show spicy vegetarian dishes under 300”. Expand the trace to check for “Groq · search” or “Local fallback”. The provider label alone indicates configuration only.

The default agent uses deterministic parsing and a state machine. For an optional OpenAI-compatible chat completions endpoint accepting function tools, set MODEL_URL to the complete endpoint, MODEL_NAME to the deployed model and MODEL_KEY privately in the server environment. Restart. The provider receives the current request text, which can contain personal details. Use synthetic data. The provider can propose search filters only. A failed model call falls back to local rules. Provider responses are mocked in tests. The evaluation excludes provider calls. No model training or fine-tuning was done.

```sh
docker build -t twiggy .
docker run --rm -p 3000:3000 -v twiggy-state:/state twiggy
```

For a remote instance deploy the Dockerfile on a container host with one replica, a writable persistent volume at /state, HTTPS and streaming enabled. Set PUBLIC_ORIGIN to the exact HTTPS origin without a trailing slash. Use /api/config as the health check. Verify the browser, /api/eval/token, /mcp and both network checks before submitting. For a public demo apply proxy-level rate limits, limit resource usage and use synthetic profiles. The public eval endpoint is intentionally open to create isolated users. Purge old guest data before long-running use. Hosting and public repository publication are separate from this local build. Follow the competition’s dataset redistribution terms and keep secrets, databases and personal data out of Git.

See ARCHITECTURE.md for enforcement and tradeoffs. The interview notes are provided separately.
