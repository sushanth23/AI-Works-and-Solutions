// practice/stage2_chunker.js
import fs from "fs";

// Think of this in Java as: List<ChunkDTO> chunkDocument(String text, int chunkSize, int overlap)
function chunkDocument(text, chunkSize = 600, overlap = 100) {
  if (overlap >= chunkSize) {
    throw new Error("IllegalArgumentException: overlap must be smaller than chunkSize (or infinite loop!)");
  }

  const chunks = []; // Java: List<ChunkDTO> chunks = new ArrayList<>();
  let start = 0;
  let id = 1;

  while (start < text.length) {
    // Java: int end = Math.min(start + chunkSize, text.length());
    const end = Math.min(start + chunkSize, text.length);

    // Java: text.substring(start, end) -> in JS it's text.slice(start, end)
    chunks.push({
      chunkId: `CHUNK-${id++}`,
      startIdx: start,
      endIdx: end,
      text: text.slice(start, end)
    });

    // If we just reached the very end of the document, stop!
    if (end === text.length) break;

    // TODO (YOUR TURN - 1 line!):
    // Advance `start` forward so the next chunk overlaps the previous chunk by `overlap` chars!
    start += chunkSize - overlap;
    
  }

  return chunks;
}

// Load the 8,742-char Markdown file we extracted earlier
const markdown = fs.readFileSync("../extracted_manual.md", "utf8");
const allChunks = chunkDocument(markdown, 600, 100);

console.log(`Total Markdown length: ${markdown.length} chars`);
console.log(`Total Chunks created:  ${allChunks.length}`);
console.log("\nFirst 3 Chunk Boundaries:");
allChunks.slice(0, 3).forEach((c) => {
  console.log(`  ${c.chunkId}: chars [${c.startIdx} .. ${c.endIdx}]`);
});

// Verify the 100-char overlap between CHUNK-1's tail and CHUNK-2's head!
console.log("\n--- TAIL OF CHUNK-1 (last 100 chars) ---");
console.log(JSON.stringify(allChunks[0].text.slice(-100)));

console.log("\n--- HEAD OF CHUNK-2 (first 100 chars) ---");
console.log(JSON.stringify(allChunks[1].text.slice(0, 100)));
