// Loaded as a script in a single-use offline sandbox, after the widget and its runtimes.
(() => {
  const id = new URLSearchParams(location.search).get("id");
  const root = document.getElementById("asterism-sandbox-root");
  const capture = async event => {
    if (event.source !== parent || event.data?.id !== id || event.data.type !== "widget:capture") return;
    removeEventListener("message", capture);
    await document.fonts.ready;
    await Promise.all([...root.querySelectorAll("img")].map(image => image.decode()));
    for (const animation of root.getAnimations({ subtree: true })) {
      if (Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
      else animation.pause();
    }
    for (const input of root.querySelectorAll('input[type="checkbox"], input[type="radio"]')) {
      input.toggleAttribute("checked", input.checked);
    }
    for (const option of root.querySelectorAll("option")) option.toggleAttribute("selected", option.selected);
    for (const textarea of root.querySelectorAll("textarea")) textarea.defaultValue = textarea.value;
    const height = Math.ceil(Math.max(root.scrollHeight, root.getBoundingClientRect().height));
    if (!height) throw new Error("The widget has no visible height.");
    const context = await modernScreenshot.createContext(root, {
      height, width: root.clientWidth, scale: 2, autoDestruct: true,
      filter: node => node.nodeName !== "SCRIPT",
    });
    // An opaque origin cannot read a nested frame's default styles. A detached
    // sandbox has no contentWindow, so the library retains all computed styles.
    context.sandbox = document.createElement("iframe");
    const url = await modernScreenshot.domToPng(context);
    parent.postMessage({ type: "widget:snapshot", id, url }, "*");
  };
  addEventListener("message", capture);
  parent.postMessage({ type: "widget:snapshot-installed", id }, "*");
})();
