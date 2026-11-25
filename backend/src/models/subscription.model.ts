import { Schema, model } from 'mongoose';

const schema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    plan: { type: String, enum: ['free', 'premium', 'family', 'student'], required: true },
    status: { type: String, enum: ['pending', 'active', 'past_due', 'canceled', 'expired'], required: true, index: true }, // pending = checkout started, not yet paid
    provider: { type: String, enum: ['none', 'stripe', 'razorpay'], default: 'none' },
    providerSubscriptionId: { type: String },
    providerCustomerId: { type: String }, // lets us open the provider's billing portal; learned from verified webhooks only
    currentPeriodEnd: Date,
    cancelRequestedAt: Date, // the customer asked to stop renewal; the plan runs to the end of the paid period
    checkoutUrl: String, // pending checkouts only: lets a double tap reuse the same hosted page instead of creating a second subscription
    // Provider webhook event ids already applied (idempotent webhook processing).
    processedEventIds: [{ type: String }],
    lastEventAt: Date, // ignore out-of-order (older) webhook deliveries
  },
  { timestamps: true },
);
schema.index({ provider: 1, providerSubscriptionId: 1 }, { unique: true, partialFilterExpression: { providerSubscriptionId: { $type: 'string' } } });

export const Subscription = model('Subscription', schema);
