/**
 * One Setu AA consent per "Connect bank" attempt (D4).
 * Links Setu webhooks back to our user and tracks the data session.
 */

import mongoose, { Schema, Document, Types } from 'mongoose';
import type { ConsentStatus, SessionStatus } from '../services/setu/setu.types';
import type { EmiCandidate } from '../services/emi-detector.service';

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
    /** Detected after import (T6). */
    emiCandidates: EmiCandidate[];
    /** Labelled sample data, not from Setu (D19). */
    isSample: boolean;
    /** Loan created on confirm (once). */
    loanId?: Types.ObjectId;
    lastWebhookAt?: Date;
    /** Last time we refreshed from Setu. */
    lastSyncedAt?: Date;
    error?: string;
    createdAt: Date;
    updatedAt: Date;
}

const emiCandidateSchema = new Schema<EmiCandidate>(
    {
        id: { type: String, required: true },
        amount: { type: Number, required: true },
        occurrences: Number,
        avgGapDays: Number,
        firstDate: Date,
        lastDate: Date,
        confidence: Number,
        reasons: [String],
        sampleNarration: String,
        txnIds: [String],
    },
    { _id: false },
);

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
        emiCandidates: { type: [emiCandidateSchema], default: [] },
        isSample: { type: Boolean, default: false },
        loanId: { type: Schema.Types.ObjectId, ref: 'Loan' },
        lastWebhookAt: { type: Date },
        lastSyncedAt: { type: Date },
        error: { type: String },
    },
    { timestamps: true },
);

export const AaConsent = mongoose.model<IAaConsent>('AaConsent', aaConsentSchema);
export default AaConsent;
