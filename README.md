# Defrost

The phone app for ICE (Idleon Caretaker Enhanced), and the small relay that connects it to ICE on a PC.
It runs on Cloudflare's free plan: one Worker, one Durable Object per PC, and the web app's files.

Messages are encrypted between the PC and the phone. The relay only passes them on; it can't read them, and there
are no keys or settings to fill in.

## Put it online

**From a browser (a phone works too):** in the Cloudflare dashboard, open Workers & Pages, choose Create, then import
this repository. Leave the settings as they are and deploy.

**From a PC:**
From this folder, with Node.js installed:

    npm install
    npx wrangler login
    npx wrangler deploy

The last line prints an address like `https://defrost.yourname.workers.dev`. Enter it in ICE under General -> Defrost.

## Files

- `src/worker.js`: the relay
- `src/push.js`: notifications (Web Push)
- `public/`: the web app
