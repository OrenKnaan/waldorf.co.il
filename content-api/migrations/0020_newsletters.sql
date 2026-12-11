-- The איגרת (the forum's periodic newsletter), as a collection the site lists
-- and the admin manages. It replaces the five archive pages (nl-p*.html) the
-- old site's issues were copied into, which are gone.
--
-- An issue arrives one of two ways:
--   source 'admin'  written in the admin: a title, a date, a summary, a file
--                   (`file`, an uploaded PDF or image) and/or plain `text`.
--   source 'email'  mailed to the newsletter address (NEWSLETTER_INBOX), which
--                   Cloudflare Email Routing hands to this Worker's email()
--                   handler. The mail's HTML, cleaned, is `body_html`; its
--                   inline images and first PDF attachment go to R2 under
--                   files/newsletters/<id>/.
--
-- body_html is heavy and is never part of a list read: the site and the admin
-- ask for one issue's at a time (GET /api/content/newsletters/:id/page), like
-- library.page_html.
--
-- `status`: published issues are on the site; an emailed issue from a sender
-- outside NEWSLETTER_SENDERS waits as 'pending' until someone approves it in the
-- admin; frozen and deleted as everywhere else.
--
-- message_id keeps a mail delivered twice from becoming two issues.
CREATE TABLE IF NOT EXISTS newsletters (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  date        TEXT,
  summary     TEXT,
  text        TEXT,
  file        TEXT,
  body_html   TEXT,
  source      TEXT NOT NULL DEFAULT 'admin',
  sender      TEXT,
  message_id  TEXT,
  status      TEXT NOT NULL DEFAULT 'published',
  demo        INTEGER NOT NULL DEFAULT 0,
  position    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS newsletters_message_id ON newsletters (message_id) WHERE message_id IS NOT NULL;
