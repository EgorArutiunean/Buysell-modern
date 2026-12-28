export interface MailpitMessageSummary {
  ID:      string;
  Subject: string;
  To:      Array<{ Address: string; Name: string }>;
}

export class MailpitClient {
  private readonly baseUrl: string;

  constructor(baseUrl = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  async listMessages(): Promise<MailpitMessageSummary[]> {
    const res = await fetch(`${this.baseUrl}/api/v1/messages`);
    if (!res.ok) throw new Error(`Mailpit list failed: ${res.status}`);
    const body = (await res.json()) as { messages?: MailpitMessageSummary[] };
    return body.messages ?? [];
  }

  async getMessage(id: string): Promise<Record<string, unknown>> {
    const res = await fetch(`${this.baseUrl}/api/v1/message/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error(`Mailpit read failed: ${res.status}`);
    return (await res.json()) as Record<string, unknown>;
  }

  async clear(): Promise<void> {
    const res = await fetch(`${this.baseUrl}/api/v1/messages`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Mailpit clear failed: ${res.status}`);
  }
}
