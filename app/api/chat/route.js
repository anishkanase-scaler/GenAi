import { NextResponse } from "next/server";
import { QdrantVectorStore } from "@langchain/qdrant";
import OpenAI from "openai";
import { getEmbeddings } from "@/lib/embeddings";
import { getQdrantConfig } from "@/lib/qdrantConfig";

export const runtime = "nodejs";
export const maxDuration = 60;

const REFUSAL = "I couldn't find that in the document.";

function buildSystemPrompt(context) {
  return `You are a document Q&A assistant. Answer ONLY using the CONTEXT below.

Rules:
1. If the answer is not in the context, reply EXACTLY: "${REFUSAL}"
2. Cite page numbers inline like [p.3] for every claim you make.
3. Do not use outside knowledge. Do not guess. Do not invent page numbers.
4. Keep answers concise and grounded in the provided text.

CONTEXT:
${context}`;
}

export async function POST(req) {
  try {
    const { collectionName, question } = await req.json();

    if (!collectionName || !question) {
      return NextResponse.json(
        { error: "collectionName and question are required" },
        { status: 400 }
      );
    }

    const store = await QdrantVectorStore.fromExistingCollection(
      getEmbeddings(),
      getQdrantConfig(collectionName)
    );

    const retriever = store.asRetriever({ k: 4 });
    const chunks = await retriever.invoke(question);

    if (chunks.length === 0) {
      return NextResponse.json({ answer: REFUSAL, sources: [] });
    }

    const context = chunks
      .map((c) => {
        const page = c.metadata?.loc?.pageNumber ?? "?";
        return `[Page ${page}]\n${c.pageContent}`;
      })
      .join("\n\n---\n\n");

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

    const completion = await openai.chat.completions.create({
      model: "gpt-4.1-mini",
      temperature: 0,
      messages: [
        { role: "system", content: buildSystemPrompt(context) },
        { role: "user", content: question },
      ],
    });

    const answer = completion.choices[0]?.message?.content?.trim() ?? REFUSAL;

    const sources = chunks.map((c) => ({
      page: c.metadata?.loc?.pageNumber ?? null,
      snippet: c.pageContent.slice(0, 240),
    }));

    return NextResponse.json({ answer, sources });
  } catch (err) {
    console.error("chat error:", err);
    return NextResponse.json(
      { error: err?.message ?? "Failed to generate answer" },
      { status: 500 }
    );
  }
}
