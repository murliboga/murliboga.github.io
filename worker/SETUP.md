# Online admin: one-time setup

The admin page lives on the site at `/admin/`. It talks to a small Cloudflare Worker, which signs the artist in and saves pictures and `data.json` into the GitHub repo. GitHub Pages then updates the live site. No secret is ever stored in the repo.

1. **GitHub repo.** Create a public repo for the site, push this folder, turn on Pages (branch `main`, root).
2. **GitHub token.** Settings > Developer settings > Fine-grained tokens. Only this repo, permission *Contents: Read and write*. Copy it once.
3. **Cloudflare.** `npm i -g wrangler`, then `wrangler login`.
4. **Edit `worker/wrangler.toml`:** `GH_REPO` (owner/name) and `ALLOWED_ORIGIN` (`https://OWNER.github.io`).
5. **Secrets** (run inside `worker/`; each asks you to paste a value):
   - `wrangler secret put GITHUB_TOKEN` (the token from step 2)
   - `node make-hash.mjs` then `wrangler secret put ADMIN_HASH` (paste the printed line; this is the login password)
   - `wrangler secret put SESSION_SECRET` (any long random text)
   - **Contact form emails** (free): sign up at resend.com with the artist's own email, create an API key, then `wrangler secret put RESEND_API_KEY` and `wrangler secret put CONTACT_TO` (the artist's email). Without a custom domain, Resend only delivers to the email the account was created with, which is exactly what is needed here.
6. `wrangler deploy`. It prints the Worker address.
7. Put that address in `admin/config.js` (`window.AFH_API = 'https://...workers.dev'`), commit and push.
8. Open `https://OWNER.github.io/REPO/admin/` and log in as `murli`.

Change the password later: run `node make-hash.mjs`, then `wrangler secret put ADMIN_HASH` again.
Stop all access at once: delete the GitHub token or the Worker.
