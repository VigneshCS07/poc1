/*
 * Entra External ID custom HTML/JS spike probe
 *
 * PART A (supported): listens to the documented sisuBox events and shows step guidance.
 * PART B (EXPERIMENTAL, NOT SUPPORTED BY MICROSOFT): checks whether script on the custom
 *   page can see the IdP options inside the sign-in box and, if HIDE_PICKER is true,
 *   tries to hide them. Microsoft's docs say scripts must not read, restyle or change
 *   Microsoft-owned controls, so Part B is for evidence in the test tenant only.
 *
 * Privacy: this script never reads input values, credentials or codes, and logs only
 * whether hint parameters are present, never their values.
 */
(function () {
  "use strict";

  // ---- Settings -------------------------------------------------------------
  var HIDE_PICKER = true;            // set false to observe only
  // Display names of IdPs configured in the test tenant (as shown on the buttons).
  var IDP_LABELS = ["PingOne", "Okta", "Zitadel", "Wisemen", "Google", "Entra"];
  // Generic phrases used by the picker / "Sign-in options" entry point.
  var PICKER_PHRASES = ["sign-in options", "sign in options", "sign in with", "other ways to sign in"];

  // ---- Evidence log ---------------------------------------------------------
  var evidence = { startedAt: new Date().toISOString(), userAgent: navigator.userAgent, events: [] };
  function $(id) { return document.getElementById(id); }
  function set(id, v) { var el = $(id); if (el) el.textContent = String(v); }
  function log(type, data) {
    var entry = { t: new Date().toISOString(), type: type, data: data };
    evidence.events.push(entry);
    var box = $("spikeLog");
    if (box) box.textContent += entry.t.substr(11, 8) + "  " + type + "  " + JSON.stringify(data) + "\n";
  }

  set("s-loaded", "yes");
  log("script-loaded", { href: location.origin + location.pathname });

  // Hint parameters: presence only.
  var qs = new URLSearchParams(location.search);
  var hints = { domain_hint: qs.has("domain_hint"), login_hint: qs.has("login_hint") };
  set("s-hints", "domain_hint=" + hints.domain_hint + ", login_hint=" + hints.login_hint);
  log("url-hints", hints);

  // ---- PART A: documented events -------------------------------------------
  var guidance = new Map([
    ["discover", "Enter your work email address to continue."],
    ["select", "Review the available options before continuing."],
    ["challenge", "Choose from the available authentication methods."],
    ["verify", "Complete the security check. Never share a verification code."],
    ["disambiguate", "Choose the account you intended to use."],
    ["collectAttributes", "Provide the required profile information to continue."],
    ["consent", "Review the request before making your selection."]
  ]);

  var box = $("sisuBox");
  if (!box) { log("error", "sisuBox not found"); return; }

  function onScenario(detail) {
    if (!detail || detail.schemaVersion !== 1) return;
    set("s-action", detail.activeAction);
    $("guidance").textContent = guidance.get(detail.activeAction) || "";
    log("scenariochange", { activeAction: detail.activeAction, hasElements: !!detail.elements });
    probe("scenariochange:" + detail.activeAction);
  }
  function onProcessing(detail) {
    if (!detail || detail.schemaVersion !== 1) return;
    log("actionprocessing", { actionProcessing: detail.actionProcessing });
  }

  // Subscribe first, then read current state so no event is missed.
  box.addEventListener("sisuBox:scenariochange", function (e) { onScenario(e.detail); });
  box.addEventListener("sisuBox:actionprocessing", function (e) { onProcessing(e.detail); });
  if (box.sisuBoxScenarioChange) onScenario(box.sisuBoxScenarioChange);
  if (box.sisuBoxActionProcessing) onProcessing(box.sisuBoxActionProcessing);

  // ---- PART B: EXPERIMENTAL picker probe -----------------------------------
  function textOf(el) { return (el.innerText || el.textContent || "").trim().toLowerCase(); }
  function isIdpOption(el) {
    var t = textOf(el);
    if (!t) return false;
    for (var i = 0; i < IDP_LABELS.length; i++) if (t.indexOf(IDP_LABELS[i].toLowerCase()) !== -1) return true;
    for (var j = 0; j < PICKER_PHRASES.length; j++) if (t.indexOf(PICKER_PHRASES[j]) !== -1) return true;
    return false;
  }

  var lastSummary = "";
  function probe(reason) {
    var root = box.shadowRoot || box;              // closed shadow roots return null
    var reachable = root.querySelectorAll("*").length;
    var candidates = root.querySelectorAll("button, a, [role='button'], [role='link'], li");
    var found = [], hidden = 0;
    candidates.forEach(function (el) {
      if (!isIdpOption(el)) return;
      found.push(textOf(el).slice(0, 60));
      if (HIDE_PICKER && el.style.display !== "none") { el.style.display = "none"; hidden++; }
      else if (el.style.display === "none") hidden++;
    });

    var summary = JSON.stringify({ reachable: reachable, shadow: !!box.shadowRoot, found: found.length, hidden: hidden });
    set("s-dom", reachable > 0 ? "yes (" + reachable + " nodes)" : "no / empty");
    set("s-shadow", box.shadowRoot ? "open" : "none or closed");
    set("s-idps", found.length ? found.length + " – " + found.join(" | ") : "0");
    set("s-hidden", HIDE_PICKER ? hidden : "observe only");
    if (summary !== lastSummary) { log("probe(" + reason + ")", JSON.parse(summary)); lastSummary = summary; }
  }

  // The picker may render without a documented event, so also watch DOM changes.
  var pending = false;
  new MutationObserver(function () {
    if (pending) return;
    pending = true;
    setTimeout(function () { pending = false; probe("mutation"); }, 150);
  }).observe(box, { childList: true, subtree: true });
  if (box.shadowRoot) {
    new MutationObserver(function () { probe("shadow-mutation"); })
      .observe(box.shadowRoot, { childList: true, subtree: true });
  }
  probe("initial");

  // ---- Evidence export ------------------------------------------------------
  $("spikeCopy").addEventListener("click", function () {
    var json = JSON.stringify(evidence, null, 2);
    if (navigator.clipboard) navigator.clipboard.writeText(json).then(function () { log("copied", "ok"); });
    else log("copy-failed", "clipboard API unavailable");
  });
})();
