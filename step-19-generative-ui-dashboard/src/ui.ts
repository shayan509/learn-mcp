const SECURITY_HEADERS: Record<string, string> = {
  "Content-Type": "text/html; charset=utf-8",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Cache-Control": "no-store",
  "Content-Security-Policy": [
    "default-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "script-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "base-uri 'self'",
  ].join("; "),
};

function htmlResponse(html: string): Response {
  return new Response(html, { headers: SECURITY_HEADERS });
}

const FONT_LINKS = `<link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet" />`;

const MCP_SERVER_SVG = `<svg viewBox="0 0 260 220" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" class="mcp-illustration">
  <circle cx="130" cy="110" r="88" fill="#0f172a" stroke="#334155" stroke-width="1.5" stroke-dasharray="5 5"/>
  <circle cx="130" cy="110" r="58" fill="#172554" fill-opacity="0.45" stroke="#2563eb" stroke-opacity="0.45" stroke-width="1.5"/>
  <line x1="130" y1="74" x2="130" y2="38" stroke="#3b82f6" stroke-width="2" stroke-linecap="round"/>
  <line x1="94" y1="128" x2="54" y2="152" stroke="#3b82f6" stroke-width="2" stroke-linecap="round"/>
  <line x1="166" y1="128" x2="206" y2="152" stroke="#3b82f6" stroke-width="2" stroke-linecap="round"/>
  <rect x="92" y="76" width="76" height="68" rx="14" fill="#1e293b" stroke="#3b82f6" stroke-width="2"/>
  <rect x="104" y="90" width="52" height="12" rx="4" fill="#0f172a" stroke="#475569" stroke-width="1.2"/>
  <circle cx="112" cy="96" r="2.5" fill="#22c55e"/>
  <line x1="120" y1="96" x2="148" y2="96" stroke="#64748b" stroke-width="2" stroke-linecap="round"/>
  <rect x="104" y="108" width="52" height="12" rx="4" fill="#0f172a" stroke="#475569" stroke-width="1.2"/>
  <circle cx="112" cy="114" r="2.5" fill="#3b82f6"/>
  <line x1="120" y1="114" x2="148" y2="114" stroke="#64748b" stroke-width="2" stroke-linecap="round"/>
  <text x="130" y="135" text-anchor="middle" fill="#93c5fd" font-family="Space Grotesk, sans-serif" font-size="10" font-weight="700" letter-spacing="1.2">MCP HUB</text>
  <rect x="102" y="14" width="56" height="24" rx="12" fill="#0f172a" stroke="#334155" stroke-width="1.5"/>
  <text x="130" y="30" text-anchor="middle" fill="#e2e8f0" font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="600">OAuth 2.1</text>
  <rect x="20" y="146" width="60" height="24" rx="12" fill="#0f172a" stroke="#334155" stroke-width="1.5"/>
  <text x="50" y="162" text-anchor="middle" fill="#e2e8f0" font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="600">Tools</text>
  <rect x="180" y="146" width="60" height="24" rx="12" fill="#0f172a" stroke="#334155" stroke-width="1.5"/>
  <text x="210" y="162" text-anchor="middle" fill="#e2e8f0" font-family="Plus Jakarta Sans, sans-serif" font-size="10" font-weight="600">Notes</text>
  <circle cx="52" cy="54" r="5" stroke="#38bdf8" stroke-width="2"/>
  <polygon points="212,48 218,58 206,58" stroke="#60a5fa" stroke-width="2" fill="none"/>
  <rect x="125" y="182" width="10" height="10" rx="2" stroke="#475569" stroke-width="1.5"/>
</svg>`;

export function renderLoginPage(): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Log In - Stockroom Notes MCP</title>
  ${FONT_LINKS}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
      background: radial-gradient(circle at top right, #1e293b 0%, #0f172a 55%);
      color: #f8fafc;
      min-height: 100vh;
      margin: 0;
      padding: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .shell {
      width: 100%;
      max-width: 860px;
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 18px;
      box-shadow: 0 24px 50px rgba(0, 0, 0, 0.45);
      overflow: hidden;
      display: grid;
      grid-template-columns: 1fr 1.05fr;
    }
    .brand-panel {
      background: linear-gradient(160deg, #0f172a 0%, #172554 100%);
      border-right: 1px solid #334155;
      padding: 36px 28px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 16px;
    }
    .mcp-illustration {
      width: 100%;
      max-width: 240px;
      height: auto;
    }
    .brand-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 5px 12px;
      border-radius: 999px;
      background: rgba(37, 99, 235, 0.16);
      border: 1px solid rgba(59, 130, 246, 0.35);
      color: #93c5fd;
      font-size: 12px;
      font-weight: 600;
    }
    .brand-title {
      font-family: 'Space Grotesk', system-ui, sans-serif;
      font-size: 20px;
      font-weight: 700;
      margin: 0;
      color: #f8fafc;
    }
    .brand-copy {
      margin: 0;
      font-size: 13px;
      line-height: 1.55;
      color: #94a3b8;
      max-width: 270px;
    }
    .form-panel {
      padding: 40px 36px;
      display: flex;
      flex-direction: column;
      justify-content: center;
    }
    h1 {
      font-family: 'Space Grotesk', system-ui, sans-serif;
      margin: 0 0 6px;
      font-size: 26px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .subtitle {
      margin: 0 0 24px;
      color: #94a3b8;
      font-size: 14px;
      line-height: 1.5;
    }
    .field { margin-bottom: 16px; }
    label {
      display: block;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 6px;
      color: #cbd5e1;
    }
    input {
      width: 100%;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid #334155;
      background: #0f172a;
      color: #f8fafc;
      font-family: inherit;
      font-size: 14px;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    input:focus {
      outline: none;
      border-color: #3b82f6;
      box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.25);
    }
    input:disabled { opacity: 0.65; cursor: not-allowed; }
    .submit-btn {
      width: 100%;
      margin-top: 6px;
      padding: 12px 16px;
      border: 0;
      border-radius: 10px;
      background: #2563eb;
      color: #fff;
      font-family: inherit;
      font-weight: 600;
      font-size: 15px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      transition: background 0.15s ease, opacity 0.15s ease;
    }
    .submit-btn:hover:not(:disabled) { background: #1d4ed8; }
    .submit-btn:disabled { opacity: 0.7; cursor: wait; }
    .spinner {
      width: 16px;
      height: 16px;
      border: 2px solid rgba(255, 255, 255, 0.35);
      border-top-color: #ffffff;
      border-radius: 50%;
      animation: spin 0.75s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .feedback {
      margin-top: 12px;
      min-height: 20px;
      font-size: 13px;
      line-height: 1.4;
    }
    .feedback.error { color: #fca5a5; }
    .feedback.success { color: #6ee7b7; }
    .switch-row {
      margin-top: 22px;
      padding-top: 18px;
      border-top: 1px solid #334155;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font-size: 14px;
      color: #94a3b8;
      flex-wrap: wrap;
    }
    .link-btn {
      background: none;
      border: 0;
      padding: 2px 4px;
      color: #60a5fa;
      font-family: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    .link-btn:hover:not(:disabled) { color: #93c5fd; text-decoration: underline; }
    .link-btn:disabled { opacity: 0.55; cursor: not-allowed; }
    .hidden { display: none !important; }

    @media (max-width: 767px) {
      body { padding: 14px; }
      .shell { grid-template-columns: 1fr; max-width: 440px; }
      .brand-panel {
        border-right: 0;
        border-bottom: 1px solid #334155;
        padding: 22px 20px;
        gap: 10px;
      }
      .mcp-illustration { max-width: 150px; }
      .brand-copy { display: none; }
      .form-panel { padding: 26px 22px; }
      h1 { font-size: 22px; }
    }
  </style>
</head>
<body>
  <main class="shell">
    <section class="brand-panel">
      <span class="brand-badge">OAuth 2.1 Protected</span>
      ${MCP_SERVER_SVG}
      <h2 class="brand-title">Stockroom Notes MCP</h2>
      <p class="brand-copy">Connect Claude or ChatGPT to your isolated, multi-tenant customer notes workspace.</p>
    </section>

    <section class="form-panel">
      <h1 id="form-title">Log In</h1>
      <p class="subtitle" id="form-subtitle">Log in to access your Stockroom Notes MCP workspace.</p>

      <form id="auth-form" novalidate>
        <div id="name-field" class="field hidden">
          <label for="name">Full Name</label>
          <input id="name" name="name" type="text" autocomplete="name" maxlength="100" placeholder="Ali Raza" />
        </div>

        <div class="field">
          <label for="email">Email</label>
          <input id="email" name="email" type="email" autocomplete="email" required placeholder="you@company.com" />
        </div>

        <div class="field">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required minlength="8" maxlength="128" placeholder="At least 8 characters" />
        </div>

        <button type="submit" class="submit-btn" id="submit-btn">
          <span class="spinner hidden" id="submit-spinner"></span>
          <span id="submit-label">Log In</span>
        </button>

        <div class="feedback" id="feedback" role="status" aria-live="polite"></div>
      </form>

      <div class="switch-row">
        <span id="switch-prompt">New to Stockroom Notes?</span>
        <button type="button" class="link-btn" id="switch-btn">Create new account</button>
      </div>
    </section>
  </main>

  <script>
    let mode = "login";
    let isSubmitting = false;

    const form = document.getElementById("auth-form");
    const formTitle = document.getElementById("form-title");
    const formSubtitle = document.getElementById("form-subtitle");
    const nameField = document.getElementById("name-field");
    const nameInput = document.getElementById("name");
    const emailInput = document.getElementById("email");
    const passwordInput = document.getElementById("password");
    const submitBtn = document.getElementById("submit-btn");
    const submitSpinner = document.getElementById("submit-spinner");
    const submitLabel = document.getElementById("submit-label");
    const feedbackEl = document.getElementById("feedback");
    const switchPrompt = document.getElementById("switch-prompt");
    const switchBtn = document.getElementById("switch-btn");

    function setFeedback(text, kind) {
      feedbackEl.textContent = text || "";
      feedbackEl.className = "feedback" + (kind ? " " + kind : "");
    }

    function setLoading(loading) {
      isSubmitting = loading;
      submitBtn.disabled = loading;
      switchBtn.disabled = loading;
      nameInput.disabled = loading;
      emailInput.disabled = loading;
      passwordInput.disabled = loading;
      submitSpinner.classList.toggle("hidden", !loading);
      if (loading) {
        submitLabel.textContent = mode === "login" ? "Logging in..." : "Creating account...";
      } else {
        submitLabel.textContent = mode === "login" ? "Log In" : "Sign Up";
      }
    }

    function applyMode(nextMode) {
      mode = nextMode;
      setFeedback("", "");
      const isSignup = mode === "signup";
      document.title = (isSignup ? "Sign Up" : "Log In") + " - Stockroom Notes MCP";
      formTitle.textContent = isSignup ? "Sign Up" : "Log In";
      formSubtitle.textContent = isSignup
        ? "Create your workspace account to connect MCP clients."
        : "Log in to access your Stockroom Notes MCP workspace.";
      nameField.classList.toggle("hidden", !isSignup);
      nameInput.required = isSignup;
      passwordInput.autocomplete = isSignup ? "new-password" : "current-password";
      submitLabel.textContent = isSignup ? "Sign Up" : "Log In";
      switchPrompt.textContent = isSignup ? "Already have an account?" : "New to Stockroom Notes?";
      switchBtn.textContent = isSignup ? "Log In" : "Create new account";
    }

    switchBtn.addEventListener("click", () => {
      if (isSubmitting) return;
      applyMode(mode === "login" ? "signup" : "login");
    });

    function safeRedirect(targetUrl) {
      if (typeof targetUrl !== "string" || !targetUrl) return false;
      if (targetUrl.startsWith("/") && !targetUrl.startsWith("//")) {
        window.location.href = targetUrl;
        return true;
      }
      try {
        const parsed = new URL(targetUrl);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          window.location.href = parsed.toString();
          return true;
        }
      } catch {}
      return false;
    }

    function friendlyError(status, data) {
      const msg = (data && (data.message || data.error_description || data.error)) || "";
      const lower = String(msg).toLowerCase();
      if (lower.includes("already exists") || status === 422) {
        return "An account with this email already exists. Try logging in instead.";
      }
      if (status === 401 || lower.includes("invalid email or password")) {
        return "Invalid email or password.";
      }
      if (lower.includes("password")) {
        return "Password must be between 8 and 128 characters.";
      }
      return msg || "Authentication failed. Please check your details and try again.";
    }

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSubmitting) return;

      const email = emailInput.value.trim();
      const password = passwordInput.value;
      const name = nameInput.value.trim();

      if (mode === "signup" && name.length < 1) {
        setFeedback("Please enter your full name.", "error");
        nameInput.focus();
        return;
      }
      if (!email || !emailInput.checkValidity()) {
        setFeedback("Please enter a valid email address.", "error");
        emailInput.focus();
        return;
      }
      if (password.length < 8 || password.length > 128) {
        setFeedback("Password must be between 8 and 128 characters.", "error");
        passwordInput.focus();
        return;
      }

      setFeedback("", "");
      setLoading(true);

      let completed = false;
      try {
        const endpoint = mode === "login" ? "/api/auth/sign-in/email" : "/api/auth/sign-up/email";
        const payload = mode === "login" ? { email, password } : { name, email, password };

        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          setFeedback(friendlyError(res.status, data), "error");
          return;
        }

        completed = true;
        setFeedback(
          mode === "login" ? "Logged in! Redirecting..." : "Account created! Redirecting...",
          "success",
        );

        const query = window.location.search.slice(1);
        if (query) {
          const contRes = await fetch("/api/auth/oauth2/continue", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ oauth_query: query }),
          });
          const contData = await contRes.json().catch(() => ({}));
          if (contRes.ok && safeRedirect(contData.url)) {
            return;
          }
          window.location.href = "/api/auth/oauth2/authorize?" + query;
          return;
        }

        setTimeout(() => {
          window.location.href = "/dashboard";
        }, 450);
      } catch {
        setFeedback("Network error. Please try again.", "error");
      } finally {
        if (!completed) {
          setLoading(false);
        }
      }
    });
  </script>
</body>
</html>`;

  return htmlResponse(html);
}

export function renderConsentPage(searchParams: URLSearchParams): Response {
  const clientId = searchParams.get("client_id") ?? "MCP Client";
  const scope = searchParams.get("scope") ?? "openid profile email";

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authorize Access - Stockroom Notes MCP</title>
  ${FONT_LINKS}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
      background: radial-gradient(circle at top right, #1e293b 0%, #0f172a 55%);
      color: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      margin: 0;
      padding: 20px;
    }
    .card {
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 16px;
      padding: 32px;
      width: 100%;
      max-width: 440px;
      box-shadow: 0 20px 40px rgba(0,0,0,0.45);
    }
    h1 { font-family: 'Space Grotesk', system-ui, sans-serif; margin: 0 0 8px; font-size: 22px; }
    p { margin: 0 0 16px; color: #cbd5e1; font-size: 14px; line-height: 1.5; }
    .box {
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 10px;
      padding: 14px;
      margin-bottom: 20px;
      font-size: 13px;
      color: #94a3b8;
      word-break: break-word;
      display: grid;
      gap: 6px;
    }
    .actions { display: flex; gap: 10px; }
    button {
      flex: 1;
      padding: 12px;
      border: 0;
      border-radius: 10px;
      font-family: inherit;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
    }
    button:disabled { opacity: 0.65; cursor: wait; }
    .approve { background: #2563eb; color: #fff; }
    .approve:hover:not(:disabled) { background: #1d4ed8; }
    .deny { background: #334155; color: #f8fafc; }
    .deny:hover:not(:disabled) { background: #475569; }
    .error { color: #fca5a5; font-size: 13px; margin-top: 12px; min-height: 18px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Authorize MCP Access</h1>
    <p>An application is requesting access to your Stockroom Notes workspace.</p>
    <div class="box">
      <div><strong>Client:</strong> ${escapeHtml(clientId)}</div>
      <div><strong>Scopes:</strong> ${escapeHtml(scope)}</div>
    </div>
    <div class="actions">
      <button type="button" class="deny" id="deny-btn">Deny</button>
      <button type="button" class="approve" id="approve-btn">Approve</button>
    </div>
    <div class="error" id="error" role="status" aria-live="polite"></div>
  </div>
  <script>
    let pending = false;
    const approveBtn = document.getElementById("approve-btn");
    const denyBtn = document.getElementById("deny-btn");
    const errorEl = document.getElementById("error");

    async function submitConsent(accept) {
      if (pending) return;
      pending = true;
      approveBtn.disabled = true;
      denyBtn.disabled = true;
      errorEl.textContent = "";
      try {
        const res = await fetch("/api/auth/oauth2/consent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({
            accept,
            oauth_query: window.location.search.slice(1),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && typeof data.url === "string" && data.url) {
          window.location.href = data.url;
          return;
        }
        errorEl.textContent = data.message || data.error || "Consent request failed.";
      } catch {
        errorEl.textContent = "Network error. Please try again.";
      } finally {
        pending = false;
        approveBtn.disabled = false;
        denyBtn.disabled = false;
      }
    }
    approveBtn.onclick = () => submitConsent(true);
    denyBtn.onclick = () => submitConsent(false);
  </script>
</body>
</html>`;

  return htmlResponse(html);
}

export function renderDashboardPage(params: {
  name: string;
  email: string;
  orgName: string;
  role: string;
  mcpUrl: string;
}): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Workspace Dashboard - Stockroom Notes MCP</title>
  ${FONT_LINKS}
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
      background: radial-gradient(circle at top right, #1e293b 0%, #0f172a 55%);
      color: #f8fafc;
      min-height: 100vh;
      margin: 0;
      padding: 24px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .card {
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 18px;
      padding: 32px;
      width: 100%;
      max-width: 560px;
      box-shadow: 0 24px 50px rgba(0, 0, 0, 0.45);
    }
    .header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 20px;
      flex-wrap: wrap;
    }
    h1 { font-family: 'Space Grotesk', system-ui, sans-serif; margin: 0 0 4px; font-size: 24px; }
    .sub { margin: 0; color: #94a3b8; font-size: 14px; }
    .role-badge {
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(37, 99, 235, 0.18);
      border: 1px solid rgba(59, 130, 246, 0.4);
      color: #93c5fd;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
    }
    .info-grid {
      background: #0f172a;
      border: 1px solid #334155;
      border-radius: 12px;
      padding: 18px;
      display: grid;
      gap: 12px;
      margin-bottom: 20px;
      font-size: 14px;
    }
    .row { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .label { color: #94a3b8; }
    .value { color: #f8fafc; font-weight: 600; word-break: break-all; }
    .actions { display: flex; justify-content: flex-end; }
    .logout-btn {
      padding: 10px 18px;
      border: 1px solid #334155;
      border-radius: 10px;
      background: #0f172a;
      color: #f8fafc;
      font-family: inherit;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
    }
    .logout-btn:hover:not(:disabled) { background: #334155; }
    .logout-btn:disabled { opacity: 0.6; cursor: wait; }
  </style>
</head>
<body>
  <main class="card">
    <div class="header">
      <div>
        <h1>${escapeHtml(params.orgName)}</h1>
        <p class="sub">Signed in as ${escapeHtml(params.name)}</p>
      </div>
      <span class="role-badge">${escapeHtml(params.role)}</span>
    </div>
    <div class="info-grid">
      <div class="row">
        <span class="label">Email</span>
        <span class="value">${escapeHtml(params.email)}</span>
      </div>
      <div class="row">
        <span class="label">MCP Endpoint</span>
        <span class="value">${escapeHtml(params.mcpUrl)}</span>
      </div>
    </div>
    <div class="actions">
      <button type="button" class="logout-btn" id="logout-btn">Log Out</button>
    </div>
  </main>
  <script>
    const logoutBtn = document.getElementById("logout-btn");
    logoutBtn.addEventListener("click", async () => {
      logoutBtn.disabled = true;
      logoutBtn.textContent = "Logging out...";
      try {
        await fetch("/api/auth/sign-out", {
          method: "POST",
          credentials: "same-origin",
        });
      } finally {
        window.location.href = "/login";
      }
    });
  </script>
</body>
</html>`;

  return htmlResponse(html);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
