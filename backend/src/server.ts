import { app } from "./app.js";
import { env } from "./config/env.js";

// #region agent log
fetch("http://127.0.0.1:7812/ingest/0dc9fe19-f7fc-4c41-a85f-c7843619970e", {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "23da0f" },
  body: JSON.stringify({
    sessionId: "23da0f",
    runId: "pre-fix",
    hypothesisId: "A",
    location: "server.ts:boot",
    message: "backend boot reached listen",
    data: { port: env.port, hasDbUrl: Boolean(env.databaseUrl) },
    timestamp: Date.now(),
  }),
}).catch(() => {});
// #endregion

// Express 5 invokes this callback on listen errors too, so check `error`.
app.listen(env.port, "0.0.0.0", (error?: Error) => {
  if (error) {
    // #region agent log
    fetch("http://127.0.0.1:7812/ingest/0dc9fe19-f7fc-4c41-a85f-c7843619970e", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "23da0f" },
      body: JSON.stringify({
        sessionId: "23da0f",
        runId: "pre-fix",
        hypothesisId: "A",
        location: "server.ts:listen-error",
        message: "backend listen failed",
        data: { port: env.port, error: String(error.message || error) },
        timestamp: Date.now(),
      }),
    }).catch(() => {});
    // #endregion
    console.error(`Backend failed to listen on port ${env.port}:`, error);
    process.exit(1);
  }
  // #region agent log
  fetch("http://127.0.0.1:7812/ingest/0dc9fe19-f7fc-4c41-a85f-c7843619970e", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "23da0f" },
    body: JSON.stringify({
      sessionId: "23da0f",
      runId: "pre-fix",
      hypothesisId: "A",
      location: "server.ts:listening",
      message: "backend listening",
      data: { port: env.port },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
  console.log(`Backend listening on http://127.0.0.1:${env.port}`);
});
