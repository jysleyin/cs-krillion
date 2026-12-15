# API routes

Server-only route handlers: `today`, `start`, `guess`, `final`, `finalize`. They read the database with the service role key; the public key can't read anything. Answer lists are read only here, never sent to the browser, and question text goes out one prompt at a time through `start`.
