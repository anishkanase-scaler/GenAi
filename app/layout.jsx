import "./globals.css";

export const metadata = {
  title: "NotebookLM RAG",
  description: "Upload a PDF or text file and chat with it.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
