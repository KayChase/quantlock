import "server-only";

// One function for all outgoing email. Production: Resend (RESEND_API_KEY).
// Development: the local Mailpit catcher (MAILPIT_URL), so nothing reaches real inboxes.
// If neither is configured we fail loudly rather than pretend an email went out.

export type Attachment = { filename: string; content: Buffer; contentType: string };
export type Email = { to: string[]; subject: string; html: string; text: string; attachments?: Attachment[] };
export type SendResult = { ok: true; id: string; via: "resend" | "mailpit" } | { ok: false; error: string };

export async function sendEmail(msg: Email): Promise<SendResult> {
  const from = process.env.EMAIL_FROM;
  if (!from) return { ok: false, error: "EMAIL_FROM is not configured." };
  if (!msg.to.length) return { ok: false, error: "No recipients." };

  if (process.env.RESEND_API_KEY) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from, to: msg.to, subject: msg.subject, html: msg.html, text: msg.text,
        attachments: msg.attachments?.map((a) => ({ filename: a.filename, content: a.content.toString("base64"), content_type: a.contentType })),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    return res.ok && body.id ? { ok: true, id: body.id, via: "resend" } : { ok: false, error: body.message ?? `Resend returned ${res.status}` };
  }

  if (process.env.MAILPIT_URL) {
    const m = from.match(/^(.*)<(.+)>$/);
    const res = await fetch(`${process.env.MAILPIT_URL}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: m ? { Name: m[1].trim(), Email: m[2].trim() } : { Email: from },
        To: msg.to.map((Email) => ({ Email })),
        Subject: msg.subject, HTML: msg.html, Text: msg.text,
        Attachments: msg.attachments?.map((a) => ({ Filename: a.filename, Content: a.content.toString("base64"), ContentType: a.contentType })),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { ID?: string };
    return res.ok && body.ID ? { ok: true, id: body.ID, via: "mailpit" } : { ok: false, error: `Mailpit returned ${res.status}` };
  }

  return { ok: false, error: "No email provider configured (set RESEND_API_KEY, or MAILPIT_URL for development)." };
}
