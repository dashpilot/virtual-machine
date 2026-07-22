const form = document.getElementById("deploy-form");
const submit = document.getElementById("submit");
const logEl = document.getElementById("log");
const healthEl = document.getElementById("health");
const progressEl = document.getElementById("progress");
const resultEl = document.getElementById("result");

function appendLog(message, className = "") {
  const line = document.createElement("div");
  if (className) line.className = className;
  line.textContent = message;
  logEl.appendChild(line);
  logEl.scrollTop = logEl.scrollHeight;
}

async function loadHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    if (data.storageConfigured) {
      healthEl.textContent = `Storage: ${data.storageZone} (${data.region})`;
      healthEl.className = "pill";
    } else {
      healthEl.textContent = "Storage niet geconfigureerd";
      healthEl.className = "pill warn";
    }
  } catch {
    healthEl.textContent = "API niet bereikbaar";
    healthEl.className = "pill bad";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const repoUrl = document.getElementById("repoUrl").value.trim();
  const branch = document.getElementById("branch").value.trim();
  const remotePath = document.getElementById("remotePath").value.trim();

  logEl.textContent = "";
  resultEl.hidden = true;
  progressEl.hidden = true;
  submit.disabled = true;
  appendLog("Deploy gestart…", "status");

  try {
    const res = await fetch("/api/deploy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoUrl, branch, remotePath }),
    });

    if (!res.ok || !res.body) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || "Deploy mislukt");
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";

      for (const part of parts) {
        const line = part
          .split("\n")
          .find((l) => l.startsWith("data: "));
        if (!line) continue;

        let event;
        try {
          event = JSON.parse(line.slice(6));
        } catch {
          continue;
        }

        handleEvent(event);
      }
    }
  } catch (err) {
    appendLog(err.message || String(err), "error");
  } finally {
    submit.disabled = false;
  }
});

function handleEvent(event) {
  if (event.type === "log") {
    appendLog(event.message, event.stream === "stderr" ? "stderr" : "");
    return;
  }

  if (event.type === "upload_file" || event.type === "upload_start") {
    progressEl.hidden = false;
    progressEl.textContent = `${event.uploaded || 0}/${event.total || 0}`;
  }

  if (event.type === "done") {
    resultEl.hidden = false;
    if (event.siteUrl) {
      resultEl.innerHTML = `Klaar — <a href="${event.siteUrl}" target="_blank" rel="noopener">${event.siteUrl}</a>`;
    } else {
      resultEl.textContent = `Klaar — ${event.uploaded} bestanden geüpload.`;
    }
    appendLog(event.message, "status");
    return;
  }

  if (event.type === "error") {
    appendLog(event.message, "error");
    return;
  }

  appendLog(event.message || JSON.stringify(event), "status");
}

loadHealth();
