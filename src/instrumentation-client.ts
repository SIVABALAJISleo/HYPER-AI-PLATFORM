import { initBotId } from "botid/client/core";

initBotId({
  protect: [
    { path: "/api/auth/sign-in/email", method: "POST" },
    { path: "/api/auth/sign-up/email", method: "POST" },
    { path: "/api/auth/send-verification-email", method: "POST" },
    { path: "/api/vcaas/*", method: "POST" },
    { path: "/api/vcaas/*", method: "PUT" },
    { path: "/api/vcaas/*", method: "PATCH" },
    { path: "/api/vcaas/*", method: "DELETE" },
    { path: "/api/visual-edit/*/apply", method: "POST" },
    { path: "/api/admin/credits", method: "POST" },
  ],
});
