import mongoose from 'mongoose';

const agentExecutionLogSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    lender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true
    },
    equipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Equipment',
      default: null
    },
    negotiation: {
      type: mongoose.Schema.Types.ObjectId,
      default: null
    },
    agentIdentity: {
      type: String,
      enum: ['borrower_agent', 'lender_agent', 'orchestrator'],
      required: true
    },
    toolName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },
    actionStatus: {
      type: String,
      enum: ['executed', 'blocked_by_policy', 'awaiting_approval', 'failed'],
      required: true
    },
    // Sanitized human-readable summary only — never stores private prices or secrets
    summary: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    },
    errorCode: {
      type: String,
      trim: true,
      maxlength: 80,
      default: ''
    },
    latencyMs: {
      type: Number,
      min: 0,
      default: 0
    }
  },
  { timestamps: true }
);

agentExecutionLogSchema.index({ lender: 1, createdAt: -1 });
agentExecutionLogSchema.index({ user: 1, createdAt: -1 });

export default mongoose.model('AgentExecutionLog', agentExecutionLogSchema);
