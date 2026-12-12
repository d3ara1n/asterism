// Installed once in a document widget. Each request owns its reply port.
(() => {
  const id = new URLSearchParams(location.search).get("id");
  const root = document.getElementById("asterism-sandbox-root");

  // SVG serialization reads markup, not live form properties. Only change the export copy.
  function copyFormState(clone) {
    const selector = 'input[type="checkbox"], input[type="radio"], option, textarea';
    const controls = root.querySelectorAll(selector);
    clone.querySelectorAll(selector).forEach((copy, index) => {
      const control = controls[index];
      if (control instanceof HTMLTextAreaElement) copy.textContent = control.value;
      else if (control instanceof HTMLOptionElement) copy.toggleAttribute("selected", control.selected);
      else copy.toggleAttribute("checked", control.checked);
    });
  }

  async function capture(scale) {
    await document.fonts.ready;
    await Promise.all([...root.querySelectorAll("img")].map(image => image.decode()));
    const height = Math.ceil(Math.max(root.scrollHeight, root.getBoundingClientRect().height));
    if (!height) throw new Error("The widget has no visible height.");
    const context = await modernScreenshot.createContext(root, {
      height, width: root.clientWidth, scale, autoDestruct: true,
      features: { restoreScrollPosition: true },
      onCloneNode: copyFormState,
    });
    // An opaque origin cannot read a nested frame's default styles. A detached
    // sandbox has no contentWindow, so the library retains all computed styles.
    context.sandbox = document.createElement("iframe");
    return modernScreenshot.domToPng(context);
  }

  addEventListener("message", async event => {
    if (event.source !== parent || event.data?.id !== id || event.data.type !== "widget:capture") return;
    const [port] = event.ports;
    try {
      port.postMessage({ url: await capture(event.data.scale) });
    } catch (error) {
      port.postMessage({ error: String(error) });
    } finally {
      port.close();
    }
  });
})();
