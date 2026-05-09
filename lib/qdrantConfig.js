export function getQdrantConfig(collectionName) {
  const url = process.env.QDRANT_URL;
  const apiKey = process.env.QDRANT_API_KEY;
  if (!url) throw new Error("QDRANT_URL is not set");
  return {
    url,
    apiKey,
    collectionName,
  };
}
