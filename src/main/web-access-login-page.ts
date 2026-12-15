import { applicationBrand } from "@asterism-app/runtime/shared/application.ts";
import { webAuthPaths, webServerPasswordMaxLength } from "@asterism-app/runtime/shared/web-server.ts";

function prefersChinese(acceptLanguage: string | undefined): boolean {
  if (!acceptLanguage) return false;
  const first = acceptLanguage.split(",")[0]?.trim().toLowerCase() ?? "";
  return first.startsWith("zh");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&#39;");
}

/** Renders a minimal, zero-dependency sign-in document served before exposing main bundle or plugin metadata. */
export function renderWebAccessLoginPage(options: { readonly nonce: string; readonly acceptLanguage?: string }): {
  readonly html: string;
  readonly csp: string;
} {
  const zh = prefersChinese(options.acceptLanguage);
  const appName = zh ? applicationBrand.zh : applicationBrand.en;
  const copy = zh
    ? {
      lang: "zh-Hans",
      title: `登录 — ${appName}`,
      heading: `访问 ${appName}`,
      subtitle: "输入此桌面端设置的访问密码以继续。",
      label: "访问密码",
      placeholder: "输入访问密码",
      submit: "登录",
      submitting: "正在验证…",
      empty: "请输入访问密码。",
      invalid: "密码不正确。",
      rateLimited: "尝试次数过多，请稍后再试。",
      failed: "无法完成验证，请确认桌面端正在运行。",
    }
    : {
      lang: "en",
      title: `Sign in — ${appName}`,
      heading: `Sign in to ${appName}`,
      subtitle: "Enter the access password configured on this desktop instance.",
      label: "Access password",
      placeholder: "Enter access password",
      submit: "Sign in",
      submitting: "Signing in…",
      empty: "Enter the access password.",
      invalid: "Incorrect password.",
      rateLimited: "Too many attempts. Try again shortly.",
      failed: "Could not verify password. Check that the desktop app is running.",
    };

  const nonce = escapeHtml(options.nonce);
  const metaCsp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src 'none'; base-uri 'none'; form-action 'self'`;
  const csp = `${metaCsp}; frame-ancestors 'none'`;
  const clientMessages = JSON.stringify({
    submit: copy.submit,
    submitting: copy.submitting,
    empty: copy.empty,
    invalid: copy.invalid,
    rateLimited: copy.rateLimited,
    failed: copy.failed,
    loginPath: webAuthPaths.login,
  }).replaceAll("</", "<\\/");

  const html = `<!doctype html>
<html lang="${copy.lang}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="Content-Security-Policy" content="${metaCsp}" />
  <title>${escapeHtml(copy.title)}</title>
  <style nonce="${nonce}">
    :root {
      color-scheme: light dark;
      --bg: #f5f5f4;
      --card: #ffffff;
      --border: rgba(0, 0, 0, 0.1);
      --fg: #18181b;
      --muted: #52525b;
      --input-bg: #ffffff;
      --primary: #18181b;
      --primary-fg: #fafafa;
      --error: #dc2626;
      --ring: rgba(24, 24, 27, 0.25);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #111113;
        --card: #1a1a1e;
        --border: rgba(255, 255, 255, 0.12);
        --fg: #f4f4f5;
        --muted: #a1a1aa;
        --input-bg: #141417;
        --primary: #f4f4f5;
        --primary-fg: #18181b;
        --error: #f87171;
        --ring: rgba(244, 244, 245, 0.25);
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: var(--bg);
      color: var(--fg);
      font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
    }
    main {
      width: 100%;
      max-width: 380px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 28px;
      box-shadow: 0 8px 30px rgba(0, 0, 0, 0.08);
    }
    .brand {
      font-size: 24px;
      line-height: 1;
      margin-bottom: 12px;
    }
    h1 {
      margin: 0 0 6px;
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    p.subtitle {
      margin: 0 0 20px;
      color: var(--muted);
      font-size: 13px;
    }
    label {
      display: block;
      font-size: 13px;
      font-weight: 500;
      margin-bottom: 6px;
    }
    input[type="password"] {
      width: 100%;
      height: 38px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--input-bg);
      color: var(--fg);
      font: inherit;
      outline: none;
    }
    input[type="password"]:focus {
      border-color: var(--primary);
      box-shadow: 0 0 0 3px var(--ring);
    }
    .error {
      margin: 10px 0 0;
      min-height: 18px;
      font-size: 12.5px;
      color: var(--error);
    }
    button {
      margin-top: 14px;
      width: 100%;
      height: 38px;
      border: 0;
      border-radius: 8px;
      background: var(--primary);
      color: var(--primary-fg);
      font: inherit;
      font-weight: 500;
      cursor: pointer;
    }
    button:disabled {
      opacity: 0.6;
      cursor: default;
    }
  </style>
</head>
<body>
  <main>
    <div class="brand" aria-hidden="true">⁂</div>
    <h1>${escapeHtml(copy.heading)}</h1>
    <p class="subtitle">${escapeHtml(copy.subtitle)}</p>
    <form id="login-form" method="post" action="${webAuthPaths.login}">
      <label for="password">${escapeHtml(copy.label)}</label>
      <input id="password" name="password" type="password" autocomplete="current-password" maxlength="${webServerPasswordMaxLength}" placeholder="${escapeHtml(copy.placeholder)}" autofocus required />
      <p id="error" class="error" role="alert" aria-live="polite"></p>
      <button id="submit" type="submit">${escapeHtml(copy.submit)}</button>
    </form>
  </main>
  <script nonce="${nonce}">
    const cfg = ${clientMessages};
    const form = document.getElementById("login-form");
    const input = document.getElementById("password");
    const errorEl = document.getElementById("error");
    const button = document.getElementById("submit");
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const password = input.value;
      if (!password) {
        errorEl.textContent = cfg.empty;
        input.focus();
        return;
      }
      errorEl.textContent = "";
      button.disabled = true;
      button.textContent = cfg.submitting;
      try {
        const res = await fetch(cfg.loginPath, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ password }),
        });
        if (res.ok) {
          window.location.replace("/");
          return;
        }
        if (res.status === 429) {
          errorEl.textContent = cfg.rateLimited;
        } else if (res.status === 401) {
          errorEl.textContent = cfg.invalid;
          input.select();
          input.focus();
        } else {
          errorEl.textContent = cfg.failed;
        }
      } catch {
        errorEl.textContent = cfg.failed;
      } finally {
        button.disabled = false;
        button.textContent = cfg.submit;
      }
    });
  </script>
</body>
</html>`;

  return { html, csp };
}
