import type { PushMessage, PushProvider, PushResult } from '../../src/services/push.service.js';

export class FakePush implements PushProvider {
  configured = true;
  sent: PushMessage[] = [];
  invalid: string[] = [];
  isConfigured() { return this.configured; }
  async send(m: PushMessage): Promise<PushResult> {
    this.sent.push(m);
    return { sent: m.tokens.length - this.invalid.length, invalidTokens: m.tokens.filter((t) => this.invalid.includes(t)) };
  }
}
