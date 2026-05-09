import { OpenAIEmbeddings } from "@langchain/openai";

export function getEmbeddings() {
  return new OpenAIEmbeddings({
    model: "text-embedding-3-large",
    apiKey: process.env.OPENAI_API_KEY,
  });
}
