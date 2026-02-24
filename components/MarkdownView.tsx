import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MapPin } from 'lucide-react';

interface MarkdownViewProps {
  content: string;
  className?: string;
  isHighlightView?: boolean;
  onContentClick?: (id: string) => void; // Now passes ID instead of text
  containerRef?: React.RefObject<HTMLDivElement | null>;
}

const MarkdownView: React.FC<MarkdownViewProps> = ({ 
  content, 
  className = "", 
  isHighlightView = false,
  onContentClick,
  containerRef
}) => {
  
  // Regex to detect (ID:123) pattern
  const ID_REGEX = /\(ID:(\d+)\)/;

  // --- SOURCE VIEW COMPONENTS (Right Side) ---
  // Renders **(ID:1) text** as a highlighted span with id="issue-1"
  const SourceBoldRenderer = ({ children }: any) => {
    // If children is an array, join it, otherwise stringify
    const textContent = Array.isArray(children) ? children.join('') : String(children);
    
    const match = textContent.match(ID_REGEX);
    
    if (match) {
        const id = match[1];
        // Remove the (ID:x) tag for cleaner display
        const displayContent = textContent.replace(ID_REGEX, '').trim();
        
        return (
            <span 
              id={`issue-${id}`}
              className="source-highlight bg-red-900/40 text-red-100 font-bold px-1.5 py-0.5 rounded border-b-2 border-red-500/50 cursor-pointer hover:bg-red-800/60 transition-all duration-300 relative group" 
              title={`定位点 #${id}`}
            >
              <span className="absolute -top-3 -left-1 text-[9px] bg-red-600 text-white px-1 rounded-full opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">#{id}</span>
              {displayContent || textContent} {/* Fallback if replace fails */}
            </span>
        );
    }

    // Standard bold if no ID found
    return <strong className="font-bold text-slate-200">{children}</strong>;
  };

  // --- REPORT VIEW COMPONENTS (Left Side) ---
  // Intercepts clicks on List Items or Paragraphs to check for IDs
  const handleReportClick = (e: React.MouseEvent) => {
    if (!onContentClick) return;
    const target = e.currentTarget as HTMLElement;
    const text = target.innerText || "";
    
    const match = text.match(ID_REGEX);
    if (match) {
        // Precise ID match
        onContentClick(match[1]);
        e.stopPropagation();
    }
  };

  // Custom text renderer to visually replace (ID:x) with a badge in the report
  // Note: react-markdown v9 doesn't support 'text' renderer easily. 
  // We handle this styling via paragraph/list item processing or by assuming the LLM structure.
  // A simple way is to process the list item content.

  const ReportListItemRenderer = ({ children, ...props }: any) => {
    return (
        <li 
            onClick={handleReportClick}
            className="mb-3 hover:bg-white/5 hover:text-white transition-colors rounded-lg px-3 -mx-3 py-2 cursor-pointer border border-transparent hover:border-white/5 group"
            title="点击定位到原文"
            {...props} 
        >
            {/* Visual tweak: If text starts with (ID:x), we can render a badge manually here? 
                ReactMarkdown renders children recursively. 
                CSS is easier for hover effects, but let's stick to standard rendering 
                and rely on handleReportClick for logic. 
            */}
             <div className="flex items-start">
                <MapPin className="w-3.5 h-3.5 mt-1.5 mr-2 text-slate-500 group-hover:text-blue-400 shrink-0 transition-colors" />
                <span className="leading-relaxed">{children}</span>
             </div>
        </li>
    );
  };

  const highlightComponents = {
    h1: ({node, ...props}: any) => <h1 className="text-xl font-bold mb-4 mt-6 text-slate-400" {...props} />,
    h2: ({node, ...props}: any) => <h2 className="text-lg font-bold mb-3 mt-4 text-slate-400" {...props} />,
    strong: SourceBoldRenderer,
    p: ({node, ...props}: any) => <p className="mb-4 leading-relaxed text-slate-300/80" {...props} />,
  };

  const interactiveComponents = {
    h1: ({node, ...props}: any) => <h1 className="text-2xl font-bold mb-6 mt-8 text-indigo-300 tracking-tight" {...props} />,
    h2: ({node, ...props}: any) => <h2 className="text-xl font-bold mb-4 mt-8 text-indigo-200 border-b border-white/10 pb-2" {...props} />,
    h3: ({node, ...props}: any) => <h3 className="text-lg font-semibold mb-3 mt-6 text-slate-200" {...props} />,
    p: ({node, ...props}: any) => (
        <p 
            onClick={handleReportClick} 
            className="mb-4 leading-7 text-slate-300/90 hover:bg-white/5 hover:text-white transition-colors rounded px-2 -mx-2 py-1 cursor-pointer" 
            {...props} 
        />
    ),
    li: ReportListItemRenderer,
    blockquote: ({node, ...props}: any) => (
        <blockquote 
            className="border-l-4 border-blue-500 pl-4 italic text-slate-400 bg-black/20 p-4 rounded-r-lg my-6" 
            {...props} 
        />
    ),
    hr: ({node, ...props}: any) => <hr className="my-8 border-white/10" {...props} />,
    // Helper to render the ID badges nicely in the report if they are not inside bold/italic
    code: ({node, className, children, ...props}: any) => {
        // Use code blocks for IDs if needed, or just standard text.
        return <code className={`${className} bg-white/10 rounded px-1`} {...props}>{children}</code>
    }
  };

  return (
    <div ref={containerRef} className={`markdown-content ${className}`}>
      <ReactMarkdown 
        remarkPlugins={[remarkGfm]}
        components={isHighlightView ? highlightComponents as any : interactiveComponents as any}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

export default MarkdownView;