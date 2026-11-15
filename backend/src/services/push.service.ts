import { getApps } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { logger } from '../utils/logger.js';

export interface PushMessage {
  tokens: string[];
  title: string;
  body?: string;
  data?: Record<string, string>;
}
export interface PushResult {
  sent: number;
  invalidTokens: string[];
}
export interface PushProvider {
  isConfigured(): boolean;
  send(m: PushMessage): Promise<PushResult>;
}

class FcmProvider implements PushProvider {
  isConfigured() {
    return getApps().length > 0; // firebase-admin is initialised lazily by the identity provider once credentials exist
  }
  async send(m: PushMessage): Promise<PushResult> {
    const res = await getMessaging().sendEachForMulticast({ tokens: m.tokens, notification: { title: m.title, body: m.body }, data: m.data });
    const invalid: string[] = [];
    res.responses.forEach((r, i) => {
      const code = r.error?.code;
      if (code === 'messaging/registration-token-not-registered' || code === 'messaging/invalid-registration-token') invalid.push(m.tokens[i]!);
      else if (r.error) logger.warn({ code }, 'FCM send error');
    });
    return { sent: res.successCount, invalidTokens: invalid };
  }
}

let provider: PushProvider = new FcmProvider();
export const getPush = () => provider;
export const setPushProvider = (p: PushProvider) => {
  provider = p;
};
