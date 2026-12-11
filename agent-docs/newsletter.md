# Newsletter signup (ActiveTrail)

Moved out of the root `CLAUDE.md` (2026-10-28) so it loads only when a task needs it. The root file keeps the rules; this is the detail behind them.

## Newsletter signup (ActiveTrail)

Permanent, like the accessibility layer and global search (`agent-docs/accessibility.md`, `agent-docs/global-search.md`): the signup on `forum-newsletter.html` is real, not a placeholder.

- `mockup/pages/newsletter.js` owns the behaviour and injects its own CSS; the form markup lives in the page. Deferred, and standalone rather than part of `store.js`, which this page does not load: `store.js` fetches every content collection the moment it runs and this page renders nothing from D1. The API base is therefore repeated in both files.
- `POST /api/newsletter/subscribe` on the content API forwards to ActiveTrail. **The browser never calls ActiveTrail directly**, and no future page should: their API authenticates with one account-wide token that can read, edit and delete the entire contact list, so in a page script it is published to every visitor.
- **The token is a Worker secret, never a file.** `npx wrangler secret put ACTIVETRAIL_TOKEN` from `content-api/`. `ACTIVETRAIL_GROUP_ID` and `ACTIVETRAIL_DOUBLE_OPTIN` are identifiers rather than credentials and sit in `wrangler.toml`. With the token or the group id unset the endpoint answers 503 and the form says the signup is not available yet, which is the state a fresh clone is in.
- Double opt-in is on by default: ActiveTrail sends the confirmation mail and only subscribes an address once the link is clicked. That is what makes the list defensible under חוק התקשורת סעיף 30א, and it also means a typo or a signup with someone else's address never becomes a subscription.
- Abuse controls, in order: a honeypot field (clipped, `aria-hidden`, `tabindex="-1"`) that answers exactly as a success does, then server-side address validation, then a per-IP throttle of 5 an hour from the `rate_limits` table (migration 0005). The table is keyed `(bucket, ip)` so the contact form can reuse it.
- Upstream failures return a generic 502 and log the real reply, which can name the account. Never pass ActiveTrail's error body to the browser.

Verified against the live ActiveTrail API with a deliberately invalid token: their 401 says specifically "invalid API Key", which confirms the path and the bare `Authorization` header (no `Bearer` prefix) are right. Also verified 405/400/429/503, the honeypot, and axe-core at the four WCAG tags at 375px, 600px and 1792px, in the default state and with an error showing: **0 violations**.

## Double opt-in does not happen (found 2026-11-09/10)

ActiveTrail accepts the signup but sends **no confirmation mail**: `POST /api/groups/{id}/members` with `status: "None"` and a `double_optin` object answers 200 with the contact in `"state": "Subscribed"` and `"is_optined": false`. So every signup is subscribed at once, unconfirmed.

- `status: "Pending"` is refused: HTTP 500, `Cannot set state from 'Active'('None') to 'Pending' by source 'User'`. Do not ship it: while it was live, every signup failed.
- The API documentation (`https://webapi.mymarketing.co.il/api/docs`) lists the `double_optin` fields (subject, message, confirmation link text) and the states (`Subscribed`, `Unsubscribed`, `Bounced`, `Blocked`, `Not_Opt_In`) but never says what triggers the mail. The open question went to ActiveTrail support; it is likely an account setting.
- Test contacts made while finding this (`orenknaan+test@`, `+test2@`, `+test3@gmail.com`) were created in the forum's account; the first two were deleted on 2026-11-09.
- Until it is solved the page must not promise a mail (it did, and a real signup on 2026-11-10 waited for one). The Worker now reports `doubleOptin: true` only when ActiveTrail's reply is not already `Subscribed`, so the form says "נרשמתם לאיגרת. תודה!". When confirmation starts working, check which `state` ActiveTrail returns for a pending contact; if it is still `Subscribed`, that check needs another signal.

## The איגרת archive (issues on the site, since 2026-12-11)

The five old issues (`nl-p*.html`, copied from the old site) are gone; their old addresses redirect to `forum-newsletter.html` (`migration/url-map.csv`, `site/post-ids.json`). Issues are now the `newsletters` collection (migration 0020), listed on `forum-newsletter.html` and shown one at a time on `newsletter-issue.html?id=<id>` (`renderNewsletters`, `renderNewsletterIssue` in `dynamic.js`).

- **Two ways in.** The admin's ניוזלטר tab (panel "גיליונות האיגרת": title, date, summary, a PDF or image, plain text), or mail to `newsletter@waldorf.co.il`. An Email Routing rule (created 2026-12-11 with the API token, id `494fca7a6ad14f3bac21d1912d74712f`) sends that address to `waldorf-content-api`, whose `email()` handler parses the mail with `postal-mime` (`content-api/package.json`, bundled by wrangler) and files it.
- **Who publishes by mail.** `NEWSLETTER_SENDERS` in `content-api/wrangler.toml`. A mail from one of them is published at once unless its Authentication-Results say it failed; anything else is stored as `pending` (the admin shows a count on the ניוזלטר link and an approve button) and forwarded to `FORMS_TO`. For issues to arrive with no one forwarding them, subscribe the inbox to the list in ActiveTrail and add the campaigns' From address to `NEWSLETTER_SENDERS`.
- **Cleaning.** `cleanNewsletterHtml` drops scripts, frames, forms, event handlers, `javascript:` links, 1x1 tracking images and **unsubscribe links**: the inbox is a subscriber, so its copy's link would unsubscribe it for anyone clicking it on the site. Inline `cid:` images and the first PDF go to R2 under `files/newsletters/<id>/`, which the quarterly file cleanup keeps because the row links them.
- **Display.** Mailed HTML is shown in an `<iframe sandbox>` without `allow-scripts` (`WDyn.issueFrame`), on top of the cleaning, and its own styles stay inside it. `body_html` is not a collection field; one issue's comes from `GET /api/content/newsletters/:id/page` (published only, or any status for the admin).
- **Test locally** with `wrangler dev` and `curl -X POST 'http://localhost:<port>/cdn-cgi/handler/email?from=a%40b.c&to=newsletter%40waldorf.co.il' --data-binary @mail.eml`.
