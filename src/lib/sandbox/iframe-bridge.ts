export interface IframeBridgeEvent {
  source: "hyper-preview" | "hyper-preview-bridge";
  type?: "error" | "console" | "network" | "smoke";
  kind: "error" | "console" | "network" | "smoke";
  level?: "log" | "warn" | "error";
  message?: string;
  stack?: string;
  url?: string;
  method?: string;
  status?: number;
  durationMs?: number;
  blankScreen?: boolean;
  horizontalOverflow?: boolean;
  timestamp: string;
}

export const PREVIEW_IFRAME_SANDBOX =
  "allow-scripts allow-forms allow-modals allow-popups allow-downloads";

export function buildIframeBridgeScript(): string {
  return `<script>
(function() {
  var post = function(payload) {
    try {
      window.parent.postMessage(Object.assign({ source: "hyper-preview", type: payload.kind, timestamp: new Date().toISOString() }, payload), "*");
    } catch (_) {}
  };

  window.addEventListener("error", function(ev) {
    post({ kind: "error", level: "error", message: ev.message || "Runtime error", stack: ev.error && ev.error.stack ? ev.error.stack : (ev.filename + ":" + ev.lineno + ":" + ev.colno) });
  });

  window.addEventListener("unhandledrejection", function(ev) {
    var reason = ev.reason;
    post({ kind: "error", level: "error", message: reason && reason.message ? reason.message : String(reason || "Unhandled promise rejection"), stack: reason && reason.stack ? reason.stack : undefined });
  });

  ["log", "warn", "error"].forEach(function(level) {
    var orig = console[level];
    console[level] = function() {
      try {
        var msg = Array.prototype.slice.call(arguments).map(function(a) {
          return typeof a === "string" ? a : JSON.stringify(a);
        }).join(" ");
        post({ kind: "console", level: level, message: msg });
      } catch (_) {}
      return orig.apply(console, arguments);
    };
  });

  if (typeof window.fetch === "function") {
    var origFetch = window.fetch.bind(window);
    window.fetch = function(input, init) {
      var start = performance.now();
      var url = typeof input === "string" ? input : (input && input.url) || "";
      var method = (init && init.method) || "GET";
      return origFetch(input, init).then(function(res) {
        post({ kind: "network", url: url, method: method, status: res.status, durationMs: Math.round(performance.now() - start) });
        return res;
      }, function(err) {
        post({ kind: "network", url: url, method: method, status: 0, durationMs: Math.round(performance.now() - start), message: String(err) });
        throw err;
      });
    };
  }

  window.addEventListener("load", function() {
    setTimeout(function() {
      var root = document.getElementById("root") || document.body;
      var blank = !root || root.innerHTML.trim() === "";
      var overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      post({ kind: "smoke", blankScreen: blank, horizontalOverflow: overflow });
    }, 350);
  });
})();
</script>`;
}
