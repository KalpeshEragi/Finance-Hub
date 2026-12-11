/**
 * One Setu AA consent per "Connect bank" attempt (D4).
 * Links Setu webhooks back to our user and tracks the data session.
 */

import mongoose, { Schema, Document, Types } from 'mongoose';
import type { ConsentStatus, SessionStatus } from '../services/setu/setu.types';

export interface IAaConsent extends Document {
    userId: Types.ObjectId;
    consentId: string;
    status: ConsentStatus;
    dataFrom: Date;
    dataTo: Date;
    sessionId?: string;
    sessionStatus?: SessionStatus;
    /** Set once transactions are imported (T5). */
    importedAt?: Date;
    importedCount?: number;
    lastWebhookAt?: Date;
    /** Last time we refreshed from Setu. */
    lastSyncedAt?: Date;
    error?: string;
    createdAt: Date;
    updatedAt: Date;
}

const aaConsentSchema = new Schema<IAaConsent>(
    {
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        consentId: { type: String, required: true, unique: true },
        status: { type: String, required: true },
        dataFrom: { type: Date, required: true },
        dataTo: { type: Date, required: true },
        sessionId: { type: String, index: true, sparse: true },
        sessionStatus: { type: String },
        importedAt: { type: Date },
        importedCount: { type: Number },
        lastWebhookAt: { type: Date },
        lastSyncedAt: { type: Date },
        error: { type: String },
    },
    { timestamps: true },
);

export const AaConsent = mongoose.model<IAaConsent>('AaConsent', aaConsentSchema);
export default AaConsent;
