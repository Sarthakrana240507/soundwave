import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    plan: { type: String, enum: ['free', 'premium', 'family', 'student'], required: true },
    status: { type: String, enum: ['active', 'past_due', 'canceled', 'expired'], required: true, index: true },
    provider: { type: String, enum: ['none', 'stripe', 'razorpay'], default: 'none' },
    providerSubscriptionId: { type: String },
    providerCustomerId: { type: String }, // lets us open the provider's billing portal; learned from verified webhooks only
    currentPeriodEnd: Date,
    // Provider webhook event ids already applied (idempotent webhook processing).
    processedEventIds: [{ type: String }],
    lastEventAt: Date, // ignore out-of-order (older) webhook deliveries
  },
  { timestamps: true },
);
schema.index({ provider: 1, providerSubscriptionId: 1 }, { unique: true, partialFilterExpression: { providerSubscriptionId: { $type: 'string' } } });

export const Subscription = model('Subscription', schema);
