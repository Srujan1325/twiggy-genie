# How Twiggy works

## System diagram

```mermaid
flowchart TD
    Web[Genie web app] -->|Authenticated chat| Agent[Node.js agent]
    Agent <-->|Search filters only| Groq[Groq]
    Agent -->|In-process JSON-RPC| Tools[MCP dispatcher]
    Client[External MCP client] -->|Bearer token POST /mcp| Tools
    Web -->|Catalogue API| Tools
    Tools --> Rules[Commerce and checkout checks]
    Rules --> Menu[JSON catalogue]
    Rules --> DB[(SQLite users and sessions)]
    DB -->|Order state| Server[Status simulator and SSE]
    Server --> Web
```

## Request path

1. server.js authenticates each protected request using a bearer token. The browser starts as a separate guest. A registered user can log in again to retrieve their cart and orders.
2. agent.js interprets a turn. When enabled, model.js sends the current search message to Groq with a single read-only search tool. It validates the returned filters and gives local parsing priority. After a seven-second timeout, invalid response or the process limit of 20 calls per minute, Genie uses local rules. Restaurant comparisons use catalogue values from the shortlist. Recognised chat allergy exclusions persist in the profile and invalidate any previous approval. Local code handles selection, edits, clarification, refusal and consent. It stores the active choices, filters, spend cap and pending preview per user.
3. mcp.js defines eight input and output schemas. External clients use /mcp. The browser agent makes in-process tools/call JSON-RPC requests through the same dispatcher. It avoids a loopback HTTP request. The commerce REST routes call the same validator and operation.
4. commerce.js applies policy and updates state inside a synchronous SQLite transaction. catalog.js exposes only selected restaurant fields. Descriptions never enter the model, traces or API. The official dish metadata is read from disk at startup.
5. server.js streams trace events, word chunks and the final state. An authenticated SSE connection checks for state changes every two seconds. public/app.js renders user and menu strings via textContent. The order simulator derives status from the stored timestamp, so process restarts do not reset progress.

## Storage and trust

store.js keeps an indexed session table and a single JSON state per user. The email is unique, passwords use random salts and scrypt, sessions use random 256-bit secrets and only their SHA-256 digests are stored. Tokens stay in tab session storage and expire after 24 hours. A same-origin script compromise could read them. Use short-lived scoped tokens, stronger browser session controls and separate eval quotas for production. Never trust a user ID or price from an assistant.

Each edit takes a write transaction, validates the new state and output, then commits. If any check fails the entire edit rolls back. A single process and one row per user simplify atomic changes, at the cost of serialised writes and growing history. At scale use relational orders, order lines, carts and confirmations in PostgreSQL with row locks, expiry cleanup, rate limiting and indexed catalogue queries.

## Eligibility and ranking

For a candidate, require the profile city, is_open, diet compatibility, absence of listed allergens and requested filters. Nonveg permits all foods, eggetarian permits vegetarian and egg, Jain requires vegetarian plus jain_friendly. Selected obvious names add conservative allergen flags. Real ingredients and cross-contact cannot be inferred reliably. Treat this as a simulator. The dataset's is_open snapshot is authoritative.

Travel minutes are ceil(60 × Haversine distance in km / 25). Add prep_minutes. One order uses one restaurant, assumes parallel preparation and takes the maximum dish ETA. No delivery fee, tax or live traffic. Rank by dish rating descending, then price and ETA ascending. Meal requests prefer suitable dish categories. “Light” means low spice for this demonstration, as calories are unavailable. Profile budget is a hard order cap. The agent also divides remaining spend by quantity before searching. Search scans 3,000 records and sorts matches, O(n + k log k) for k matches.

## Why checkout has two stages

The server issues a random five-minute ID bound to the current user's state and cart revision. Any edit or profile change invalidates it. A new preview replaces the old ID. Placement checks the ID, expiry and revision, then recalculates eligibility and price. Above ₹2,000 the first attempt rotates the ID and creates no order. The second requires the new ID before the original expiry. Successful placement consumes the preview, writes an order and clears the cart in one transaction.

Genie additionally waits for a short affirmative reply to its own pending preview. A different turn stops the pending checkout. The MCP server can verify possession of a valid ID. It cannot prove a third-party assistant actually showed a human the summary. A production extension would require a separate user-authenticated approval page tied to the exact basket.

Order stages advance every 15 seconds from PLACED to ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED. Cancellation is accepted only before preparation. Simulator time is compressed independently of the displayed food ETA.

## Boundaries

This is a small stateless Streamable HTTP JSON transport implemented in Node, with no standalone MCP event stream or OAuth discovery. The chat SSE endpoints are separate. Natural language coverage is finite, especially for several dishes in one sentence, negation, unfamiliar phrasing and ingredients missing from the dataset. Always review the actual basket. The browser shows a preview before every chat placement. No payment or dispatch integration exists.
