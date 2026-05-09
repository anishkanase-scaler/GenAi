import { NextResponse } from "next/server";
import { WebPDFLoader } from "@langchain/community/document_loaders/web/pdf";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { QdrantVectorStore } from "@langchain/qdrant";
import { Document } from "@langchain/core/documents";
import { v4 as uuidv4 } from "uuid";
import { getEmbeddings } from "@/lib/embeddings";
import { getQdrantConfig } from "@/lib/qdrantConfig";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_FILE_BYTES = 4 * 1024 * 1024;

export async function POST(req) {
  try {
    const form = await req.formData();
    const file = form.get("file");

    if (!file || typeof file === "string") {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "File too large. Max 4 MB." },
        { status: 413 }
      );
    }

    const isPdf =
      file.type === "application/pdf" ||
      (file.name && file.name.toLowerCase().endsWith(".pdf"));

    let docs;
    if (isPdf) {
      const loader = new WebPDFLoader(file, { splitPages: true });
      docs = await loader.load();
    } else {
      const text = await file.text();
      if (!text.trim()) {
        return NextResponse.json(
          { error: "File appears to be empty." },
          { status: 400 }
        );
      }
      docs = [
        new Document({
          pageContent: text,
          metadata: { source: file.name, loc: { pageNumber: 1 } },
        }),
      ];
    }

    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: 1000,
      chunkOverlap: 150,
    });
    const chunks = await splitter.splitDocuments(docs);

    if (chunks.length === 0) {
      return NextResponse.json(
        { error: "No extractable text found in file." },
        { status: 400 }
      );
    }

    const collectionName = `doc_${uuidv4().replace(/-/g, "")}`;

    await QdrantVectorStore.fromDocuments(
      chunks,
      getEmbeddings(),
      getQdrantConfig(collectionName)
    );

    return NextResponse.json({
      collectionName,
      filename: file.name,
      chunks: chunks.length,
    });
  } catch (err) {
    console.error("upload error:", err);
    return NextResponse.json(
      { error: err?.message ?? "Failed to process file" },
      { status: 500 }
    );
  }
}
