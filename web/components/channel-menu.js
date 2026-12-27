// "Report via..." menu: one panel per channel, best one first, plus the phone's share sheet.
// The user sends the report. Nothing here submits anything.

const HINTS = {
  whatsapp: "Opens the chat with your report text filled in",
  website: "Copy each field into the form",
  app: "Copy the text into the app",
  office: "Bring the report to the office",
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = el("button", `btn ${className}`, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

// The mark stays, so users see what is done when they come back from the other tab.
function copyButton(value, label) {
  const btn = button("btn-sm btn-secondary copy-btn", label, async () => {
    try {
      await navigator.clipboard.writeText(value);
      btn.textContent = "Copied ✓";
      btn.classList.add("is-copied");
    } catch {
      btn.textContent = "Select the text and copy it";
    }
  });
  return btn;
}

function fieldRow({ label, value, note }) {
  const row = el("div", "copy-field");
  const text = el("div", "copy-field-text");
  text.append(el("span", "field-label", label), el("span", "copy-field-value", value));
  if (note) text.append(el("span", "helper-text", note));
  const copy = copyButton(value, "Copy");
  copy.setAttribute("aria-label", `Copy ${label}`);
  row.append(text, copy);
  return row;
}

function panel({ group, title, hint, recommended, open }) {
  const details = el("details", "channel");
  details.name = group; // Browsers that support this keep one panel open at a time.
  details.open = open;
  const summary = el("summary", "channel-summary");
  const text = el("span", "channel-title");
  text.append(el("strong", "", title), el("span", "helper-text", hint));
  summary.append(text);
  if (recommended) summary.append(el("span", "pill pill-ok", "Recommended"));
  const body = el("div", "channel-body");
  details.append(summary, body);
  return { details, body };
}

export function createChannelMenu({ report, photoCount, onSavePhotos, onShare }) {
  const group = `channels-${report.id}`;
  const channels = report.channels ?? []; // Reports saved by an older version have none.
  const menu = el("section", "channel-menu");
  menu.append(el("h4", "channel-heading", "Report via…"));

  for (const [index, channel] of channels.entries()) {
    const { details, body } = panel({
      group,
      title: channel.name,
      hint: HINTS[channel.type],
      recommended: index === 0 && channels.length > 1,
      open: index === 0 && report.status !== "sent",
    });

    const steps = el("ol", "guide-list");
    for (const step of channel.guide) steps.append(el("li", "", step));

    const actions = el("div", "action-row");
    if (photoCount > 0) {
      actions.append(
        button("btn-secondary", photoCount > 1 ? "Save Photos" : "Save Photo", onSavePhotos),
      );
    }
    if (channel.url) {
      const link = el("a", "btn btn-accent");
      link.textContent = channel.type === "whatsapp" ? "Open WhatsApp Chat" : `Open ${channel.name}`;
      link.href = channel.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      actions.append(link);
    }

    body.append(steps);
    if (actions.childElementCount > 0) body.append(actions);
    if (channel.fields.length > 0) {
      const fields = el("div", "copy-fields");
      fields.append(...channel.fields.map(fieldRow));
      body.append(fields);
    } else {
      body.append(copyButton(report.text, "Copy Report Text"));
    }
    menu.append(details);
  }

  const share = panel({
    group,
    title: "Another app",
    hint:
      photoCount > 0
        ? "Share the text and photo, then pick the contact yourself"
        : "Share the report text, then pick the contact yourself",
    recommended: false,
    open: false,
  });
  const actions = el("div", "action-row");
  actions.append(
    button("btn-accent", photoCount > 0 ? "Share (Text + Photo)" : "Share Report Text", onShare),
  );
  share.body.append(actions, copyButton(report.text, "Copy Report Text"));
  menu.append(share.details);
  return menu;
}
