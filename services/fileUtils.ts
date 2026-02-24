import * as mammoth from "mammoth";
import * as pdfjsLib from "pdfjs-dist";

// Handle potential ESM/CJS interop issues where libraries are hidden under .default
const pdfjs = (pdfjsLib as any).default || pdfjsLib;
const mammothClient = (mammoth as any).default || mammoth;

// Initialize PDF.js worker
// We use cdnjs for the worker script as it provides a stable, standalone script file
// that works better in browser environments than some ESM CDN bundles.
if (pdfjs.GlobalWorkerOptions) {
  pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js`;
}

export const parseFile = async (file: File): Promise<string> => {
  const fileType = file.name.split('.').pop()?.toLowerCase();

  switch (fileType) {
    case 'txt':
    case 'md':
    case 'json':
      return await readTextFile(file);
    case 'docx':
      return await readDocxFile(file);
    case 'pdf':
      return await readPdfFile(file);
    default:
      throw new Error(`不支持的文件格式: .${fileType}`);
  }
};

export const parseFiles = async (files: File[]): Promise<string> => {
  const results = await Promise.all(files.map(file => parseFile(file)));
  return results.join("\n\n---\n\n");
};

const readTextFile = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target?.result as string);
    reader.onerror = (e) => reject(e);
    reader.readAsText(file);
  });
};

const readDocxFile = async (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const arrayBuffer = e.target?.result as ArrayBuffer;
        const result = await mammothClient.extractRawText({ arrayBuffer });
        resolve(result.value);
      } catch (error) {
        console.error("Docx parsing error:", error);
        reject(new Error(`Word解析失败: ${file.name}`));
      }
    };
    reader.onerror = (e) => reject(e);
    reader.readAsArrayBuffer(file);
  });
};

const readPdfFile = async (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const arrayBuffer = e.target?.result as ArrayBuffer;
        if (!pdfjs.getDocument) {
            throw new Error("PDF parser initialization failed");
        }
        
        const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
        const pdf = await loadingTask.promise;
        let fullText = "";

        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items
            .map((item: any) => item.str)
            .join(" ");
          fullText += pageText + "\n\n";
        }
        resolve(fullText);
      } catch (error) {
        console.error("PDF parsing error:", error);
        reject(new Error(`PDF解析失败: ${file.name}`));
      }
    };
    reader.onerror = (e) => reject(e);
    reader.readAsArrayBuffer(file);
  });
};