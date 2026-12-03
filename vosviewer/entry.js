import React from "react";
import { createRoot } from "react-dom/client";
import { VOSviewerOnline } from "vosviewer-online";

const root = createRoot(document.getElementById("vos-root"));
window.addEventListener("message", event => {
  if (event.origin !== location.origin || event.source !== parent || event.data?.type !== "litreva-vos-network") return;
  root.render(React.createElement(VOSviewerOnline, {
    data: event.data.corpus,
    parameters: { largest_component: false }
  }));
});
