// Vite selects this entry only for an explicitly enabled, unconnected preview.
// No application session or authenticated route tree is created for sample chats.
if (/^\/creator(?:\/login|\/chats)?\/?$/.test(location.pathname)) {
  void import("./router").then(({ mountReview }) => mountReview());
} else {
  void import("../main");
}
