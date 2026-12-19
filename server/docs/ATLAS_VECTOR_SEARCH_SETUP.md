# BorrowHub — MongoDB Atlas Vector Search Setup

BorrowHub stores vector embeddings in the `equipmentembeddings` collection using the `EquipmentEmbedding` Mongoose model (`server/models/EquipmentEmbedding.js`).

## 1. Embedding Configuration

- **Model:** `gemini-embedding-001` (`GEMINI_EMBEDDING_MODEL=gemini-embedding-001`)
- **Vector Dimensions:** `768` (`EMBEDDING_DIMENSIONS=768`, Matryoshka Representation Learning scaling on Gemini `v1beta`)
- **Similarity Metric:** `cosine`

## 2. Create the Atlas Search Index

1. Open **MongoDB Atlas** → your cluster → **Atlas Search** → **Create Search Index**.
2. Choose **Atlas Vector Search** → **JSON Editor**.
3. Select database (`borrowhub`) and collection (`equipmentembeddings`).
4. Name the index `equipment_vector_index` (or set `MONGODB_VECTOR_INDEX_NAME` to match your Atlas index name, e.g. `autoembed_index`).
5. Paste this exact index definition:

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 768,
      "similarity": "cosine"
    },
    {
      "type": "filter",
      "path": "isAvailable"
    },
    {
      "type": "filter",
      "path": "moderationStatus"
    },
    {
      "type": "filter",
      "path": "category"
    },
    {
      "type": "filter",
      "path": "pricePerDay"
    }
  ]
}
```

## 3. Backfill Existing Listings & Enable

1. Set environment variables on your backend host (e.g. Render):
   - `GEMINI_API_KEY=<your key>`
   - `GEMINI_EMBEDDING_MODEL=gemini-embedding-001`
   - `EMBEDDING_DIMENSIONS=768`
   - `MONGODB_VECTOR_SEARCH_ENABLED=true`
   - `MONGODB_VECTOR_INDEX_NAME=equipment_vector_index`
2. Run the backfill script once from `server/`:
   ```bash
   node scripts/reindexEquipmentEmbeddings.js
   ```
3. Notice: When `MONGODB_VECTOR_SEARCH_ENABLED=false` (default for local dev/CI without Atlas), `retrievalService.js` automatically runs unit-normalized cosine similarity over `EquipmentEmbedding` combined with MongoDB structured & geospatial queries.
