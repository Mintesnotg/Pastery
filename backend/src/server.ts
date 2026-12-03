import { app } from "./app.js";
import { env } from "./config/env.js";

// Express 5 invokes this callback on listen errors too, so check `error`.
app.listen(env.port, "0.0.0.0", (error?: Error) => {
  if (error) {
    console.error(`Backend failed to listen on port ${env.port}:`, error);
    process.exit(1);
  }
  console.log(`Backend listening on http://127.0.0.1:${env.port}`);
});
