# Reward update

- One devotion point for each cumulative whole euro logged as tribute.
- Lifetime earned coins = floor(total logged euros / 5 + current nonnegative devotion points / 50). Available coins = max(0, earned - all previously used coins). Coin prizes add to points and can contribute toward additional coins.
- Existing tribute entries are credited once on startup. Existing coin usage is reconstructed from recorded positive-prize drops and the last daily counter; historical zero-point drops were not always recorded and cannot be reconstructed exactly.
- Removing a tribute reverses its credit. An internal negative accounting balance, if necessary, prevents repeated deletion from erasing the debit; displayed points never go below zero.
- Payment verification: tribute history is self-reported, including entries logged before a Throne checkout finishes. This update does not verify payments or automatically credit webhook receipts. Do not treat the reward balance as proof of payment. For a public competitive rewards system, confirmed-payment-only credit is recommended.

## Installation
Stop the old server. Back up your existing `.env` and `data` folder. Extract the archive, copy your `.env` into it, and run `npm ci` and `npm start` with Node.js 22.13 or newer. If upgrading a live installation, retain its current database, configuration, uploads, and environment rather than replacing them with an older snapshot. The database is upgraded automatically.

## Validation
JavaScript syntax checks, local server startup, and HTTP API tests for signup/login, tribute credit/removal, fractional euros, coin consumption and opt-in updates. Browser automation was blocked by the test environment; live OAuth and Throne were not tested.
