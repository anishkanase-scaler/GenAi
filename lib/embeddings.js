import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";

export function getEmbeddings() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  return new GoogleGenerativeAIEmbeddings({
    apiKey,
    model: "gemini-embedding-001",
  });
}
