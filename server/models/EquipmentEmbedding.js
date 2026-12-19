import mongoose from 'mongoose';

const geoPointSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['Point']
    },
    coordinates: {
      type: [Number],
      default: undefined
    }
  },
  { _id: false }
);

export function getVectorIndexName() {
  return (process.env.MONGODB_VECTOR_INDEX_NAME || 'equipment_vector_index').trim() || 'equipment_vector_index';
}

export function getAtlasVectorIndexDefinition() {
  const rawDim = Number(process.env.EMBEDDING_DIMENSIONS);
  const numDimensions = Number.isInteger(rawDim) && rawDim > 0 && rawDim <= 3072 ? rawDim : 768;
  return {
    name: getVectorIndexName(),
    type: 'vectorSearch',
    definition: {
      fields: [
        {
          type: 'vector',
          path: 'embedding',
          numDimensions,
          similarity: 'cosine'
        },
        { type: 'filter', path: 'isAvailable' },
        { type: 'filter', path: 'moderationStatus' },
        { type: 'filter', path: 'category' },
        { type: 'filter', path: 'pricePerDay' }
      ]
    }
  };
}

export const ATLAS_VECTOR_INDEX_DEFINITION = {
  get name() {
    return getVectorIndexName();
  },
  type: 'vectorSearch',
  get definition() {
    return getAtlasVectorIndexDefinition().definition;
  }
};

const equipmentEmbeddingSchema = new mongoose.Schema(
  {
    equipment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Equipment',
      required: true,
      unique: true
    },
    lender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    embedding: {
      type: [Number],
      required: true,
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length > 0 && arr.every((v) => typeof v === 'number' && Number.isFinite(v)),
        message: 'Embedding must be a non-empty array of finite numbers.'
      }
    },
    dimensions: {
      type: Number,
      required: true,
      min: 1
    },
    embeddingModel: {
      type: String,
      required: true,
      trim: true
    },
    embeddingVersion: {
      type: Number,
      default: 1,
      min: 1
    },
    searchableText: {
      type: String,
      required: true,
      trim: true,
      maxlength: 8000
    },
    title: { type: String, trim: true, default: '' },
    category: { type: String, trim: true, default: '' },
    condition: { type: String, trim: true, default: '' },
    pricePerDay: { type: Number, default: 0, min: 0 },
    isAvailable: { type: Boolean, default: true },
    moderationStatus: {
      type: String,
      enum: ['active', 'hidden'],
      default: 'active'
    },
    locationLabel: { type: String, trim: true, default: '' },
    locationPoint: {
      type: geoPointSchema,
      default: undefined
    },
    lastSyncedAt: {
      type: Date,
      default: Date.now
    }
  },
  { timestamps: true }
);

equipmentEmbeddingSchema.index({ isAvailable: 1, moderationStatus: 1, category: 1, pricePerDay: 1 });
equipmentEmbeddingSchema.index({ locationPoint: '2dsphere' }, { sparse: true });

export default mongoose.model('EquipmentEmbedding', equipmentEmbeddingSchema);
