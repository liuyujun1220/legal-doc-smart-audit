import React, { useState, useRef, useEffect, useCallback } from 'react';
import { auditDocument, AgentResult, ProviderOptions } from './services/geminiService';
import { parseFiles } from './services/fileUtils';
import MarkdownView from './components/MarkdownView';
import { 
  Loader2, AlertTriangle, FileText, Upload, 
  Check, Layout, Sparkles, BrainCircuit, 
  ListTodo, FileSearch, Database, X,
  Settings, User, Plus, Send, Download, Layers,
  Key, Box, Activity, FileCheck, FileCode, Play,
  ChevronDown, Hexagon, PenTool, Globe, Search, Eye,
  SplitSquareHorizontal, AlignLeft, ShieldCheck, FileType, Zap,
  GripVertical, MousePointerClick, Navigation, Square, Rss
} from 'lucide-react';

// --- Constants ---

const DOC_TYPES = [
  { id: 'judgment', name: '判决书', desc: '效力核查、法条一致性' },
  { id: 'penalty', name: '行政处罚决定书', desc: '行政规章、时效性检查' },
  { id: 'notice', name: '行政决定告知书', desc: '程序合规、引用检查' },
  { id: 'suggestion', name: '建议程序文书', desc: '逻辑漏洞、规范性审查' },
];

const MODELS = [
  { id: 'aliyun', name: '阿里云通义', desc: '通义千问，需在下方配置 API Key' },
];

interface AuditHistoryItem {
  id: string;
  timestamp: number;
  docType: string;
  preview: string;
  result: AgentResult;
}

/** 阿里云服务区域：Key 创建时的区域必须与这里一致，否则会 Model access denied */
export const ALIYUN_REGIONS = [
  { id: 'china', name: '中国（杭州）', url: 'dashscope.aliyuncs.com' },
  { id: 'intl', name: '国际（新加坡）', url: 'dashscope-intl.aliyuncs.com' },
  { id: 'us', name: '美国（弗吉尼亚）', url: 'dashscope-us.aliyuncs.com' },
] as const;

interface AppSettings {
    model: string;
    aliyunApiKey: string;
    aliyunRegion: string;
    webSearchApiKey: string;
}

// --- Components ---

const App: React.FC = () => {
  // --- Global State ---
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [history, setHistory] = useState<AuditHistoryItem[]>([]);
  
  // --- Settings State ---
  const [selectedModel, setSelectedModel] = useState<string>(MODELS[0].id);
  const [aliyunApiKey, setAliyunApiKey] = useState<string>('');
  const [aliyunRegion, setAliyunRegion] = useState<string>('china');
  const [webSearchApiKey, setWebSearchApiKey] = useState<string>('');

  // --- Layout State (Resizable) ---
  const [leftWidth, setLeftWidth] = useState(260); // Sidebar width
  const [rightWidth, setRightWidth] = useState(600); // Dashboard width
  const [isResizingLeft, setIsResizingLeft] = useState(false);
  const [isResizingRight, setIsResizingRight] = useState(false);

  // --- Analysis State ---
  const [targetFiles, setTargetFiles] = useState<File[]>([]);
  const [refFiles, setRefFiles] = useState<File[]>([]);
  const [docType, setDocType] = useState<string>(DOC_TYPES[0].name);
  const [useWebSearch, setUseWebSearch] = useState<boolean>(false);

  // --- Execution State ---
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentResult | null>(null);
  
  // Dashboard Tabs: 'trace' | 'review' (split view) | 'docs'
  const [activeTab, setActiveTab] = useState<'trace' | 'review' | 'docs'>('trace');
  const [streamData, setStreamData] = useState<AgentResult | null>(null);

  // Refs
  const targetInputRef = useRef<HTMLInputElement>(null);
  const refInputRef = useRef<HTMLInputElement>(null);
  const traceEndRef = useRef<HTMLDivElement>(null);
  const appContainerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  
  // Reference for Source View Container (for scrolling)
  const sourceViewRef = useRef<HTMLDivElement>(null);

  // --- Initialization ---
  useEffect(() => {
    const savedHistory = localStorage.getItem('aix_audit_history');
    if (savedHistory) {
      try { setHistory(JSON.parse(savedHistory)); } catch (e) { console.error(e); }
    }
    
    // Load all settings from local storage
    const savedModel = localStorage.getItem('aix_model_id');
    if (savedModel === 'aliyun') setSelectedModel(savedModel);
    else setSelectedModel('aliyun');

    const savedAliKey = localStorage.getItem('aix_ali_key');
    if (savedAliKey) setAliyunApiKey(savedAliKey);
    const savedAliRegion = localStorage.getItem('aix_aliyun_region');
    if (savedAliRegion) setAliyunRegion(savedAliRegion);

    const savedWebKey = localStorage.getItem('aix_websearch_key');
    if (savedWebKey) setWebSearchApiKey(savedWebKey);
  }, []);

  useEffect(() => {
    localStorage.setItem('aix_audit_history', JSON.stringify(history));
  }, [history]);

  // Auto-scroll trace
  useEffect(() => {
    if (activeTab === 'trace' && streamData) {
        traceEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [streamData?.thinking, activeTab]);

  // --- Resizing Logic ---
  const startResizingLeft = useCallback(() => setIsResizingLeft(true), []);
  const startResizingRight = useCallback(() => setIsResizingRight(true), []);
  const stopResizing = useCallback(() => {
    setIsResizingLeft(false);
    setIsResizingRight(false);
  }, []);

  const resize = useCallback(
    (mouseMoveEvent: MouseEvent) => {
      if (isResizingLeft) {
        const newWidth = mouseMoveEvent.clientX;
        if (newWidth > 150 && newWidth < 400) {
            setLeftWidth(newWidth);
        }
      }
      if (isResizingRight && appContainerRef.current) {
        const containerWidth = appContainerRef.current.getBoundingClientRect().width;
        const newWidth = containerWidth - mouseMoveEvent.clientX;
        if (newWidth > 300 && newWidth < 800) {
            setRightWidth(newWidth);
        }
      }
    },
    [isResizingLeft, isResizingRight]
  );

  useEffect(() => {
    window.addEventListener("mousemove", resize);
    window.addEventListener("mouseup", stopResizing);
    return () => {
      window.removeEventListener("mousemove", resize);
      window.removeEventListener("mouseup", stopResizing);
    };
  }, [resize, stopResizing]);


  // --- Handlers ---

  const handleSaveSettings = (settings: AppSettings) => {
    setSelectedModel(settings.model);
    localStorage.setItem('aix_model_id', settings.model);

    setAliyunApiKey(settings.aliyunApiKey);
    localStorage.setItem('aix_ali_key', settings.aliyunApiKey);
    setAliyunRegion(settings.aliyunRegion);
    localStorage.setItem('aix_aliyun_region', settings.aliyunRegion);

    setWebSearchApiKey(settings.webSearchApiKey);
    localStorage.setItem('aix_websearch_key', settings.webSearchApiKey);

    setShowSettings(false);
  };

  const handleStartAgent = async () => {
    if (targetFiles.length === 0) {
      setError("请至少上传一个目标文书");
      return;
    }

    // Cancel any ongoing process just in case
    if (abortControllerRef.current) {
        abortControllerRef.current.abort();
    }

    // Create new abort controller for this run
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsLoading(true);
    setError(null);
    setResult(null);
    setStreamData({ plan: [], thinking: "", report: "", highlightedText: "" });
    setActiveTab('trace');

    try {
      const targetText = await parseFiles(targetFiles);
      const refText = await parseFiles(refFiles);

      const modelToUse = selectedModel;
      if (selectedModel === 'aliyun' && !aliyunApiKey?.trim()) {
        setError("请先在设置中配置阿里云 API Key。");
        setIsLoading(false);
        return;
      }

      let providerOptions: ProviderOptions | undefined;
      if (selectedModel === 'aliyun') {
        providerOptions = {
          provider: 'aliyun',
          apiKey: aliyunApiKey.trim(),
          modelName: 'qwen3-max',
          aliyunBaseUrl: aliyunRegion || 'china',
          iqsApiKey: useWebSearch ? (webSearchApiKey?.trim() || '') : undefined,
        };
      } else {
        providerOptions = { provider: 'gemini' };
      }

      const finalResult = await auditDocument(
        targetText,
        refText,
        docType,
        modelToUse || 'qwen-plus',
        useWebSearch,
        (partialResult) => setStreamData({ ...partialResult }),
        controller.signal,
        providerOptions
      );
      
      setResult(finalResult);
      // Auto-switch to 'review' tab when report is ready
      if (finalResult.report && finalResult.report.length > 50) {
         setActiveTab('review');
      }

      const newItem: AuditHistoryItem = {
        id: Date.now().toString(),
        timestamp: Date.now(),
        docType: docType,
        preview: targetFiles.map(f => f.name).join(", "),
        result: finalResult
      };
      setHistory(prev => [newItem, ...prev]);

    } catch (err: any) {
      if (err.message === "用户手动终止了任务。") {
          // Manual stop is not an error, we just leave it in partial state
          // Maybe set a flag to show "Stopped" in UI if needed
          console.log("Task stopped by user");
      } else {
          setError(err.message || "执行失败");
      }
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  const handleStopAgent = () => {
      if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
          // isLoading will be set to false in the finally block of handleStartAgent
      }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>, type: 'target' | 'ref') => {
    if (e.target.files) {
      const newFiles = Array.from(e.target.files);
      if (type === 'target') setTargetFiles(prev => [...prev, ...newFiles]);
      else setRefFiles(prev => [...prev, ...newFiles]);
    }
  };

  const loadFromHistory = (item: AuditHistoryItem) => {
    setResult(item.result);
    setStreamData(item.result);
    setDocType(item.docType);
    setActiveTab('review');
  };

  const downloadReport = () => {
      if (!result) return;
      const blob = new Blob([result.report], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Audit_Report_${Date.now()}.md`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
  };
  
  // --- Precise Locate Interaction (ID Based) ---
  const handleReportItemClick = (id: string) => {
    if (!sourceViewRef.current || !id) return;
    
    // Look for the specific element ID created by MarkdownView
    const targetElement = document.getElementById(`issue-${id}`);

    if (targetElement) {
        // Scroll found element into view
        targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        
        // Add visual flash effect
        targetElement.classList.remove('animate-flash');
        // Force reflow
        void (targetElement as HTMLElement).offsetWidth; 
        targetElement.classList.add('animate-flash');
        
        // Remove class after animation completes
        setTimeout(() => {
            if (targetElement) targetElement.classList.remove('animate-flash');
        }, 1600);
    } else {
        console.warn(`Anchor #issue-${id} not found in DOM.`);
    }
  };

  // --- Helper: Render ReAct Trace ---
  const renderReActTrace = (thinkingText: string) => {
    if (!thinkingText) return null;
    
    const lines = thinkingText.split('\n').filter(l => l.trim().length > 0);
    
    return (
      <div className="space-y-4">
        {lines.map((line, idx) => {
          let type: 'THOUGHT' | 'ACTION' | 'OBSERVATION' | 'DEFAULT' = 'DEFAULT';
          let content = line;
          
          if (line.includes('[THOUGHT]')) {
             type = 'THOUGHT';
             content = line.replace('[THOUGHT]', '').trim();
          } else if (line.includes('[ACTION]')) {
             type = 'ACTION';
             content = line.replace('[ACTION]', '').trim();
          } else if (line.includes('[OBSERVATION]')) {
             type = 'OBSERVATION';
             content = line.replace('[OBSERVATION]', '').trim();
          }

          if (type === 'THOUGHT') {
             return (
               <div key={idx} className="flex items-start animate-in-up">
                 <div className="mt-0.5 mr-3 w-6 h-6 rounded-full bg-blue-500/20 text-blue-400 flex items-center justify-center shrink-0 border border-blue-500/30">
                   <BrainCircuit className="w-3.5 h-3.5" />
                 </div>
                 <div className="text-slate-300 text-xs font-mono pt-1 leading-relaxed">{content}</div>
               </div>
             )
          } else if (type === 'ACTION') {
             return (
               <div key={idx} className="flex items-start animate-in-up">
                 <div className="mt-0.5 mr-3 w-6 h-6 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 border border-amber-500/30">
                   <Search className="w-3.5 h-3.5" />
                 </div>
                 <div className="text-amber-200/80 text-xs font-mono pt-1 leading-relaxed italic">{content}</div>
               </div>
             )
          } else if (type === 'OBSERVATION') {
             return (
               <div key={idx} className="flex items-start animate-in-up">
                 <div className="mt-0.5 mr-3 w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30">
                   <Eye className="w-3.5 h-3.5" />
                 </div>
                 <div className="text-emerald-200/80 text-xs font-mono pt-1 leading-relaxed border-l-2 border-emerald-500/20 pl-3">{content}</div>
               </div>
             )
          } else {
             return <div key={idx} className="text-slate-500 text-[10px] pl-9 font-mono">{content}</div>
          }
        })}
      </div>
    );
  };

  // --- Render ---

  return (
    <div ref={appContainerRef} className="flex h-screen text-slate-100 font-sans overflow-hidden select-none">
      
      {/* --- COLUMN 1: SIDEBAR (Resizable) --- */}
      <aside 
        style={{ width: leftWidth }}
        className="glass-panel border-r-0 flex flex-col z-20 flex-shrink-0 m-4 rounded-3xl overflow-hidden relative"
      >
        <div className="p-6">
          <div className="flex items-center space-x-3 mb-8">
            <div className="bg-gradient-to-br from-blue-500 to-indigo-600 p-2.5 rounded-xl shadow-lg shadow-blue-500/30">
              <Hexagon className="w-6 h-6 text-white fill-white/20" />
            </div>
            <div>
              <h1 className="font-bold text-xl tracking-tight text-white/90">AiX-Bot</h1>
              <p className="text-[10px] text-blue-300 font-medium tracking-wide">Enterprise Liquid</p>
            </div>
          </div>

          <button 
            onClick={() => {
              setResult(null);
              setTargetFiles([]);
              setRefFiles([]);
              setStreamData(null);
              setError(null);
              setActiveTab('trace');
            }}
            className="w-full py-3 bg-white/10 hover:bg-white/20 border border-white/10 text-white rounded-2xl font-medium shadow-lg backdrop-blur-md transition-all flex items-center justify-center mb-6 group cursor-pointer"
          >
            <Plus className="w-4 h-4 mr-2 group-hover:scale-110 transition-transform" /> 新建分析项目
          </button>

          <nav className="space-y-1">
            <button 
              onClick={() => setShowSettings(true)}
              className="w-full text-left px-4 py-3 rounded-xl text-slate-300 hover:text-white hover:bg-white/5 transition-all flex items-center group"
            >
              <Settings className="w-4 h-4 mr-3 text-slate-400 group-hover:text-blue-400 transition-colors" /> 设置与模型
            </button>
          </nav>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-2 custom-scrollbar">
           <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-3 px-2">Recent Projects</div>
           <div className="space-y-1">
             {history.map((item) => (
                <button 
                  key={item.id}
                  onClick={() => loadFromHistory(item)}
                  className="w-full text-left px-3 py-3 rounded-xl text-slate-300 hover:bg-white/5 hover:text-white transition-all group flex items-center border border-transparent hover:border-white/5"
                >
                  <div className={`w-2 h-2 rounded-full mr-3 ${item.result ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.5)]' : 'bg-slate-600'}`}></div>
                  <div className="truncate flex-1">
                    <div className="truncate text-xs font-medium">{item.preview}</div>
                    <div className="text-[10px] opacity-50 mt-0.5">{new Date(item.timestamp).toLocaleDateString()}</div>
                  </div>
                </button>
             ))}
             {history.length === 0 && <div className="text-slate-600 text-xs px-4 italic">暂无历史项目</div>}
           </div>
        </div>

        <div className="p-4 bg-black/20 backdrop-blur-md">
           <div className="flex items-center">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-slate-700 to-slate-800 flex items-center justify-center border border-white/10 shadow-inner">
                <User className="w-4 h-4 text-slate-300" />
              </div>
              <div className="ml-3">
                 <div className="text-sm font-medium text-white/90">高级分析师</div>
                 <div className="text-[10px] text-slate-400">AiX Pro User</div>
              </div>
           </div>
        </div>
      </aside>

      {/* --- RESIZER LEFT --- */}
      <div
        className="w-4 cursor-col-resize hover:bg-white/10 flex items-center justify-center z-50 -ml-2 transition-colors active:bg-blue-500/50"
        onMouseDown={startResizingLeft}
      >
        <div className="w-0.5 h-8 bg-slate-600 rounded-full"></div>
      </div>

      {/* --- COLUMN 2: MAIN CENTER AREA (Flex Grow) --- */}
      <main className="flex-1 flex flex-col relative min-w-[300px] h-screen">
        
        {/* Header - Fixed Height, No Margin Collapse */}
        <header className="h-20 flex items-center justify-between px-8 mx-4 mt-4 mb-2 glass-panel rounded-full shrink-0 z-20">
           <div className="flex items-center space-x-2 text-slate-300 text-sm">
             <Layout className="w-4 h-4 text-blue-400" />
             <span className="font-medium">智能分析控制台</span>
           </div>
           <div className="flex items-center space-x-4">
              <div className="flex items-center text-xs font-medium px-3 py-1 rounded-full bg-black/20 border border-white/5">
                 <div className={`w-1.5 h-1.5 rounded-full mr-2 bg-emerald-400 shadow-[0_0_5px_rgba(52,211,153,0.8)]`}></div>
                 <span className="text-emerald-100">System Online</span>
              </div>
           </div>
        </header>

        {/* Content Area - Filling remaining space properly */}
        <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col items-center p-4 pb-32">
          
          <div className="w-full max-w-3xl z-10 space-y-8 animate-in-up mt-4">
             
             {/* Title - Visible on scroll */}
             <div className="text-center mb-8">
                <h2 className="text-4xl font-bold text-white mb-3 tracking-tight drop-shadow-lg">
                  {isLoading ? '全域智能扫描中...' : '法律文书智能审校'}
                </h2>
                <p className="text-slate-300 text-lg font-light tracking-wide">
                   执行法条提取、效力核查、内容校验及逻辑一致性全量质检
                </p>
             </div>

             {/* Upload Grid */}
             <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Target File Zone */}
                <div 
                  onClick={() => targetInputRef.current?.click()}
                  className={`relative group h-48 rounded-3xl border-2 border-dashed transition-all cursor-pointer overflow-hidden flex flex-col items-center justify-center
                    ${targetFiles.length > 0 ? 'bg-blue-500/10 border-blue-400/50 shadow-[0_0_30px_rgba(59,130,246,0.15)]' : 'bg-white/5 border-white/10 hover:border-blue-400/30 hover:bg-white/10'}
                  `}
                >
                   <input type="file" multiple ref={targetInputRef} className="hidden" onChange={(e) => handleFileChange(e, 'target')} />
                   
                   <div className={`p-4 rounded-2xl mb-3 transition-colors ${targetFiles.length > 0 ? 'bg-blue-500 text-white shadow-lg' : 'bg-white/10 text-slate-400 group-hover:text-white'}`}>
                      <FileText className="w-8 h-8" />
                   </div>
                   <div className="text-center z-10">
                      <p className="text-sm font-semibold text-slate-200">
                        {targetFiles.length > 0 ? `已就绪 ${targetFiles.length} 个目标文档` : '上传目标文书'}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 font-medium">PDF, Word, TXT</p>
                   </div>
                   
                   {targetFiles.length > 0 && (
                     <div className="absolute bottom-4 left-0 w-full px-8 flex justify-center">
                        <span className="text-[10px] bg-blue-500/20 text-blue-200 px-3 py-1 rounded-full border border-blue-500/30 truncate max-w-full backdrop-blur-md">
                           {targetFiles[0].name} {targetFiles.length > 1 && `+${targetFiles.length - 1}`}
                        </span>
                     </div>
                   )}
                   {targetFiles.length > 0 && (
                      <button onClick={(e) => { e.stopPropagation(); setTargetFiles([]); }} className="absolute top-3 right-3 p-1.5 rounded-full bg-black/20 text-slate-400 hover:text-white hover:bg-red-500/80 transition-all backdrop-blur-sm">
                         <X className="w-4 h-4" />
                      </button>
                   )}
                </div>

                {/* Reference File Zone */}
                <div 
                  onClick={() => refInputRef.current?.click()}
                  className={`relative group h-48 rounded-3xl border-2 border-dashed transition-all cursor-pointer overflow-hidden flex flex-col items-center justify-center
                    ${refFiles.length > 0 ? 'bg-emerald-500/10 border-emerald-400/50 shadow-[0_0_30px_rgba(52,211,153,0.15)]' : 'bg-white/5 border-white/10 hover:border-emerald-400/30 hover:bg-white/10'}
                  `}
                >
                   <input type="file" multiple ref={refInputRef} className="hidden" onChange={(e) => handleFileChange(e, 'ref')} />
                   
                   <div className={`p-4 rounded-2xl mb-3 transition-colors ${refFiles.length > 0 ? 'bg-emerald-500 text-white shadow-lg' : 'bg-white/10 text-slate-400 group-hover:text-white'}`}>
                      <Database className="w-8 h-8" />
                   </div>
                   <div className="text-center z-10">
                      <p className="text-sm font-semibold text-slate-200">
                        {refFiles.length > 0 ? `已加载 ${refFiles.length} 个参考库` : '上传法律法规 (可选)'}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 font-medium">作为合规比对依据</p>
                   </div>

                   {refFiles.length > 0 && (
                     <div className="absolute bottom-4 left-0 w-full px-8 flex justify-center">
                        <span className="text-[10px] bg-emerald-500/20 text-emerald-200 px-3 py-1 rounded-full border border-emerald-500/30 truncate max-w-full backdrop-blur-md">
                           {refFiles[0].name} {refFiles.length > 1 && `+${refFiles.length - 1}`}
                        </span>
                     </div>
                   )}
                   {refFiles.length > 0 && (
                      <button onClick={(e) => { e.stopPropagation(); setRefFiles([]); }} className="absolute top-3 right-3 p-1.5 rounded-full bg-black/20 text-slate-400 hover:text-white hover:bg-red-500/80 transition-all backdrop-blur-sm">
                         <X className="w-4 h-4" />
                      </button>
                   )}
                </div>
             </div>

             {/* --- Configuration Panel --- */}
             <div className="glass-panel rounded-3xl p-8 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl -mr-32 -mt-32 pointer-events-none"></div>
                
                <div className="relative z-10 space-y-6">
                   <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      {/* Doc Type Selector */}
                      <div>
                         <label className="block text-xs font-bold text-slate-400 mb-2 uppercase tracking-wider">文书类型</label>
                         <div className="relative">
                            <select 
                                value={docType}
                                onChange={(e) => setDocType(e.target.value)}
                                className="w-full glass-input text-white text-sm rounded-xl py-3 px-4 appearance-none focus:outline-none focus:ring-2 focus:ring-blue-500/50 cursor-pointer"
                            >
                                {DOC_TYPES.map(type => (
                                    <option key={type.id} value={type.name} className="bg-slate-800 text-white py-2">{type.name}</option>
                                ))}
                            </select>
                            <ChevronDown className="absolute right-4 top-3.5 w-4 h-4 text-slate-400 pointer-events-none" />
                         </div>
                      </div>

                      {/* Display of Active Checks (Static Info) */}
                      <div>
                          <label className="block text-xs font-bold text-slate-400 mb-2 uppercase tracking-wider">已启用质检项</label>
                          <div className="flex bg-black/20 rounded-xl p-2 border border-white/5 items-center justify-between text-[10px] text-slate-300">
                               <div className="flex flex-col space-y-1">
                                    <span className="flex items-center"><Check className="w-3 h-3 text-emerald-400 mr-1" /> 法条提取</span>
                                    <span className="flex items-center"><Check className="w-3 h-3 text-emerald-400 mr-1" /> 效力核查</span>
                               </div>
                               <div className="flex flex-col space-y-1">
                                    <span className="flex items-center"><Check className="w-3 h-3 text-emerald-400 mr-1" /> 内容校验</span>
                                    <span className="flex items-center"><Check className="w-3 h-3 text-emerald-400 mr-1" /> 逻辑一致性</span>
                               </div>
                          </div>
                      </div>
                   </div>

                   {/* Web Search Toggle */}
                   <div className="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors cursor-pointer" onClick={() => setUseWebSearch(!useWebSearch)}>
                       <div className="flex items-center space-x-3">
                           <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${useWebSearch ? 'bg-blue-500 text-white' : 'bg-slate-700 text-slate-400'}`}>
                               <Globe className="w-5 h-5" />
                           </div>
                           <div>
                               <div className="text-sm font-bold text-slate-200">联网实时验证</div>
                               <div className="text-[10px] text-slate-400">接入 Google Search 检索最新法律、司法解释及裁判文书网类案</div>
                           </div>
                       </div>
                       <div className={`w-10 h-5 rounded-full relative transition-colors ${useWebSearch ? 'bg-blue-500' : 'bg-slate-600'}`}>
                           <div className={`absolute top-1 w-3 h-3 rounded-full bg-white transition-all ${useWebSearch ? 'left-6' : 'left-1'}`}></div>
                       </div>
                   </div>

                   {/* Start/Stop Button */}
                   <button 
                     onClick={isLoading ? handleStopAgent : handleStartAgent}
                     disabled={!isLoading && targetFiles.length === 0}
                     className={`w-full py-4 rounded-xl font-bold text-white text-lg shadow-lg flex items-center justify-center transition-all duration-300 transform
                        ${(!isLoading && targetFiles.length === 0)
                           ? 'bg-white/5 text-slate-500 cursor-not-allowed border border-white/5' 
                           : isLoading 
                             ? 'bg-red-600/90 hover:bg-red-500 border border-red-500/50 shadow-red-600/20 hover:scale-[1.01]'
                             : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:shadow-blue-500/40 hover:-translate-y-1 active:scale-[0.98] border border-white/10'
                        }
                     `}
                   >
                     {isLoading ? (
                        <>
                           <Square className="w-5 h-5 mr-3 fill-current" />
                           <span className="tracking-wide">停止任务</span>
                        </>
                     ) : (
                        <>
                           <Play className="w-5 h-5 mr-3 fill-current" />
                           <span className="tracking-wide">开始智能审校</span>
                        </>
                     )}
                   </button>
                </div>
             </div>

          </div>
        </div>

      </main>

      {/* --- RESIZER RIGHT --- */}
      <div
        className="w-4 cursor-col-resize hover:bg-white/10 flex items-center justify-center z-50 -mr-2 transition-colors active:bg-blue-500/50"
        onMouseDown={startResizingRight}
      >
        <div className="w-0.5 h-8 bg-slate-600 rounded-full"></div>
      </div>

      {/* --- COLUMN 3: DASHBOARD (Resizable) --- */}
      <aside 
        style={{ width: rightWidth }}
        className={`glass-panel border-r-0 border-y-0 flex flex-col z-20 m-4 rounded-3xl overflow-hidden ml-0 flex-shrink-0 transition-transform duration-500 ${streamData || isLoading || rightWidth > 0 ? 'translate-x-0' : 'translate-x-full'}`}
      >
         
         {/* Tabs */}
         <div className="h-16 flex items-center justify-between px-6 border-b border-white/5 shrink-0 bg-white/5 backdrop-blur-xl">
            <h2 className="font-bold text-white text-lg tracking-tight">任务看板</h2>
            <div className="flex bg-black/20 p-1 rounded-lg border border-white/5">
               <button 
                  onClick={() => setActiveTab('trace')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all flex items-center space-x-1 ${activeTab === 'trace' ? 'bg-white/10 text-white shadow-sm border border-white/10' : 'text-slate-400 hover:text-white'}`}
               >
                  <Activity className="w-3 h-3" />
                  <span>实时轨迹</span>
               </button>
               <button 
                  onClick={() => setActiveTab('review')}
                  disabled={!result && !streamData?.report}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all flex items-center space-x-1 ${activeTab === 'review' ? 'bg-white/10 text-white shadow-sm border border-white/10' : 'text-slate-400 hover:text-white disabled:opacity-30'}`}
               >
                  <SplitSquareHorizontal className="w-3 h-3" />
                  <span>智能双审</span>
               </button>
               <button 
                  onClick={() => setActiveTab('docs')}
                  disabled={!result}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all flex items-center space-x-1 ${activeTab === 'docs' ? 'bg-white/10 text-white shadow-sm border border-white/10' : 'text-slate-400 hover:text-white disabled:opacity-30'}`}
               >
                  <FolderOutput className="w-3 h-3" />
                  <span>产出文档</span>
               </button>
            </div>
         </div>

         {/* Dashboard Content */}
         <div className="flex-1 overflow-hidden relative bg-black/10">
            
            {/* Trace View (Streaming) */}
            {activeTab === 'trace' && (
               <div className="h-full overflow-y-auto p-6 space-y-6 custom-scrollbar">
                  
                  {/* Phase 1: Plan */}
                  <div className={`transition-all duration-500 ${isLoading || streamData ? 'opacity-100 translate-y-0' : 'opacity-30 translate-y-4'}`}>
                     <div className="flex items-center mb-3">
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center mr-3 border ${streamData?.plan?.length ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400' : 'bg-blue-500/20 border-blue-500/50 text-blue-400 animate-pulse'}`}>
                           {streamData?.plan?.length ? <Check className="w-3.5 h-3.5" /> : <Activity className="w-3.5 h-3.5" />}
                        </div>
                        <h3 className="text-sm font-bold text-slate-200">全域规划 (Planning)</h3>
                     </div>
                     <div className="ml-9 p-4 bg-white/5 rounded-xl border border-white/5 text-xs text-slate-300 space-y-2 backdrop-blur-md">
                        {streamData?.plan?.length ? (
                           streamData.plan.map((s, i) => (
                               <div key={i} className="flex items-start animate-in-up" style={{animationDelay: `${i*100}ms`}}>
                                   <span className="text-blue-400 mr-2 font-bold">›</span>{s}
                               </div>
                           ))
                        ) : (
                           <div className="flex items-center space-x-2 text-slate-500">
                               <Loader2 className="w-3 h-3 animate-spin" />
                               <span>正在初始化质检引擎...</span>
                           </div>
                        )}
                     </div>
                  </div>

                  {/* Phase 2: Thinking (ReAct Streaming) */}
                  <div className={`transition-all duration-500 delay-75 ${streamData?.plan?.length ? 'opacity-100 translate-y-0' : 'opacity-30 translate-y-4'}`}>
                     <div className="flex items-center mb-3">
                        <div className={`w-6 h-6 rounded-full flex items-center justify-center mr-3 border ${result ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400' : 'bg-purple-500/20 border-purple-500/50 text-purple-400 animate-pulse'}`}>
                           <BrainCircuit className="w-3.5 h-3.5" />
                        </div>
                        <h3 className="text-sm font-bold text-slate-200">深度推理 (Reasoning)</h3>
                     </div>
                     <div className="ml-9 bg-black/40 rounded-xl border border-white/10 p-4 min-h-[150px] shadow-inner">
                        {streamData?.thinking ? (
                           renderReActTrace(streamData.thinking)
                        ) : (
                           <span className="text-slate-600 animate-pulse font-mono text-xs">Waiting for ReAct stream...</span>
                        )}
                        {isLoading && !result && <div className="mt-2 text-center text-[10px] text-slate-500 animate-pulse">Checking Validity & Consistency...</div>}
                        <div ref={traceEndRef} />
                     </div>
                  </div>

                  {/* Phase 3 & 4 Indicators */}
                  {streamData?.thinking && !result && (
                       <div className="ml-9 flex flex-col space-y-2">
                           <div className={`flex items-center text-xs ${streamData?.highlightedText ? 'text-emerald-400' : 'text-purple-300 animate-pulse'}`}>
                               <PenTool className="w-3 h-3 mr-2" />
                               {streamData?.highlightedText ? '原文标记已完成' : '正在进行原文标记...'}
                           </div>
                           <div className={`flex items-center text-xs ${streamData?.report ? 'text-emerald-400' : 'text-blue-300 animate-pulse'}`}>
                               <Sparkles className="w-3 h-3 mr-2" />
                               {streamData?.report ? '审核报告已生成' : '正在生成最终报告...'}
                           </div>
                       </div>
                  )}

               </div>
            )}

            {/* Review View (Split View) */}
            {activeTab === 'review' && (
               <div className="h-full flex flex-col">
                   <div className="flex items-center px-4 py-2 bg-black/20 text-[10px] text-slate-400 border-b border-white/5 space-x-4">
                       <span className="flex items-center"><AlignLeft className="w-3 h-3 mr-1" /> 左侧：审核报告</span>
                       <span className="w-px h-3 bg-white/10"></span>
                       <span className="flex items-center"><PenTool className="w-3 h-3 mr-1" /> 右侧：原文高亮</span>
                       <span className="ml-auto flex items-center text-blue-300 animate-pulse"><MousePointerClick className="w-3 h-3 mr-1"/> 点击报告内容定位原文</span>
                   </div>
                   <div className="flex-1 flex overflow-hidden">
                       {/* Left Pane: Report */}
                       <div className="w-1/2 overflow-y-auto p-6 border-r border-white/5 custom-scrollbar bg-black/10">
                            <h3 className="text-xs font-bold text-blue-300 mb-4 sticky top-0 bg-[#131620] py-2 z-10 uppercase tracking-wider border-b border-white/10">Analysis Report</h3>
                            {streamData?.report ? (
                                <MarkdownView content={streamData.report} onContentClick={handleReportItemClick} />
                            ) : (
                                <div className="flex flex-col items-center justify-center h-48 text-slate-500">
                                    <ListTodo className="w-8 h-8 mb-2 opacity-20" />
                                    <p className="text-xs">等待报告生成...</p>
                                </div>
                            )}
                       </div>
                       {/* Right Pane: Source */}
                       <div className="w-1/2 overflow-y-auto p-6 custom-scrollbar bg-black/20">
                            <h3 className="text-xs font-bold text-purple-300 mb-4 sticky top-0 bg-[#161925] py-2 z-10 uppercase tracking-wider border-b border-white/10">Original Text</h3>
                            {streamData?.highlightedText ? (
                                <MarkdownView content={streamData.highlightedText} isHighlightView={true} containerRef={sourceViewRef} className="text-xs leading-relaxed opacity-90" />
                            ) : (
                                <div className="flex flex-col items-center justify-center h-48 text-slate-500">
                                    <FileText className="w-8 h-8 mb-2 opacity-20" />
                                    <p className="text-xs">等待原文标记...</p>
                                </div>
                            )}
                       </div>
                   </div>
               </div>
            )}

            {/* Docs View */}
            {activeTab === 'docs' && (
               <div className="h-full overflow-y-auto p-6 custom-scrollbar">
                  {result ? (
                     <div className="space-y-4 animate-in-up">
                        <div className="text-xs text-slate-500 uppercase tracking-wider font-bold mb-2">Generated Artifacts</div>
                        
                        <div className="glass-card rounded-xl p-4 flex items-center justify-between group">
                           <div className="flex items-center">
                              <div className="w-10 h-10 rounded-lg bg-blue-500/20 flex items-center justify-center text-blue-400 mr-3 border border-blue-500/30">
                                 <FileCheck className="w-5 h-5" />
                              </div>
                              <div>
                                 <div className="text-sm font-bold text-slate-200">Audit_Report_Final.md</div>
                                 <div className="text-xs text-slate-500">Markdown Document • Ready</div>
                              </div>
                           </div>
                           <button onClick={downloadReport} className="p-2 bg-white/5 hover:bg-blue-500 hover:text-white rounded-lg text-slate-400 transition-colors">
                              <Download className="w-4 h-4" />
                           </button>
                        </div>

                        <div className="glass-card rounded-xl p-4 flex items-center justify-between group">
                           <div className="flex items-center">
                              <div className="w-10 h-10 rounded-lg bg-purple-500/20 flex items-center justify-center text-purple-400 mr-3 border border-purple-500/30">
                                 <FileCode className="w-5 h-5" />
                              </div>
                              <div>
                                 <div className="text-sm font-bold text-slate-200">Execution_Trace.json</div>
                                 <div className="text-xs text-slate-500">Log Data • Ready</div>
                              </div>
                           </div>
                           <button className="p-2 bg-white/5 hover:bg-purple-500 hover:text-white rounded-lg text-slate-400 transition-colors">
                              <Download className="w-4 h-4" />
                           </button>
                        </div>

                     </div>
                  ) : (
                     <div className="flex flex-col items-center justify-center h-64 text-slate-500">
                        <Box className="w-12 h-12 mb-4 opacity-20" />
                        <p className="text-sm">暂无产出文档</p>
                     </div>
                  )}
               </div>
            )}

            {/* Action Bar */}
            {result && (
               <div className="absolute bottom-0 left-0 w-full p-4 bg-black/40 border-t border-white/5 flex justify-between items-center z-10 backdrop-blur-xl">
                  <div className="text-[10px] text-slate-500">
                     Powered by Gemini 3
                  </div>
                  <button 
                     onClick={downloadReport}
                     className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-lg flex items-center transition-all shadow-lg shadow-blue-600/20"
                  >
                     <Download className="w-3 h-3 mr-2" /> 导出所有文档
                  </button>
               </div>
            )}
         </div>
      </aside>

      {/* --- SETTINGS MODAL --- */}
      {showSettings && (
         <SettingsModal 
            isOpen={showSettings} 
            onClose={() => setShowSettings(false)} 
            initialSettings={{
                model: selectedModel,
                aliyunApiKey: aliyunApiKey,
                aliyunRegion: aliyunRegion,
                webSearchApiKey: webSearchApiKey
            }}
            onSave={handleSaveSettings}
         />
      )}

      {/* Error Toast */}
      {error && (
        <div className="absolute top-6 left-1/2 transform -translate-x-1/2 bg-red-500/90 text-white px-6 py-3 rounded-full shadow-2xl flex items-center z-50 backdrop-blur-md border border-red-400/50 animate-in-up">
           <AlertTriangle className="w-5 h-5 mr-3" />
           <span className="text-sm font-medium">{error}</span>
           <button onClick={() => setError(null)} className="ml-4 hover:bg-red-600 rounded-full p-1"><X className="w-3 h-3" /></button>
        </div>
      )}

    </div>
  );
};

// --- Settings Component ---

interface SettingsModalProps {
   isOpen: boolean;
   onClose: () => void;
   initialSettings: AppSettings;
   onSave: (settings: AppSettings) => void;
}

const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose, initialSettings, onSave }) => {
   const [activeTab, setActiveTab] = useState<'models' | 'search'>('models');
   
   const [model, setModel] = useState(initialSettings.model);
   const [aliKey, setAliKey] = useState(initialSettings.aliyunApiKey);
   const [aliRegion, setAliRegion] = useState(initialSettings.aliyunRegion || 'china');
   const [webKey, setWebKey] = useState(initialSettings.webSearchApiKey);

   if (!isOpen) return null;

   const handleSaveClick = () => {
       onSave({
           model: model,
           aliyunApiKey: aliKey,
           aliyunRegion: aliRegion,
           webSearchApiKey: webKey,
       });
   };

   return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md">
         <div className="glass-panel w-[550px] rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in-up border border-white/20">
            {/* Header */}
            <div className="p-6 border-b border-white/10 flex justify-between items-center bg-white/5">
               <h3 className="text-white font-bold text-lg flex items-center tracking-tight">
                  <Settings className="w-5 h-5 mr-2 text-blue-400" /> 系统设置
               </h3>
               <button onClick={onClose} className="text-slate-400 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            
            {/* Tabs */}
            <div className="flex p-2 bg-black/20 border-b border-white/5">
                <button 
                    onClick={() => setActiveTab('models')}
                    className={`flex-1 py-2 text-sm font-bold rounded-lg flex items-center justify-center space-x-2 transition-colors ${activeTab === 'models' ? 'bg-white/10 text-blue-300' : 'text-slate-400 hover:bg-white/5'}`}
                >
                    <BrainCircuit className="w-4 h-4"/>
                    <span>推理模型</span>
                </button>
                <button 
                    onClick={() => setActiveTab('search')}
                    className={`flex-1 py-2 text-sm font-bold rounded-lg flex items-center justify-center space-x-2 transition-colors ${activeTab === 'search' ? 'bg-white/10 text-blue-300' : 'text-slate-400 hover:bg-white/5'}`}
                >
                    <Rss className="w-4 h-4"/>
                    <span>联网检索</span>
                </button>
            </div>

            {/* Content */}
            <div className="p-8 bg-black/10 custom-scrollbar overflow-y-auto max-h-[60vh]">
               {activeTab === 'models' && (
                  <div className="space-y-8 animate-in-up">
                     <div>
                        <h4 className="text-sm font-bold text-white mb-4">阿里云通义</h4>
                        <div className="space-y-4">
                           <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-2">
                              <label className="block text-xs font-bold text-amber-200/90">服务区域（必选）</label>
                              <p className="text-[10px] text-slate-400">API Key 创建时的区域需与这里一致，否则会报 Model access denied。</p>
                              <select
                                 value={aliRegion}
                                 onChange={(e) => setAliRegion(e.target.value)}
                                 className="w-full bg-black/30 border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-amber-500/50"
                              >
                                 {ALIYUN_REGIONS.map((r) => (
                                    <option key={r.id} value={r.id} className="bg-slate-800 text-white">{r.name}</option>
                                 ))}
                              </select>
                           </div>
                        </div>
                     </div>
                     <div>
                        <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">阿里云 API Key <span className="text-amber-400">（必填）</span></label>
                        <div className="relative">
                           <Key className="absolute left-3 top-3.5 w-4 h-4 text-slate-500" />
                           <input 
                              type="password" 
                              value={aliKey}
                              onChange={(e) => setAliKey(e.target.value)}
                              placeholder="阿里云 DashScope API Key"
                              className="w-full glass-input rounded-xl py-3 pl-10 pr-4 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                           />
                        </div>
                        <p className="text-[10px] text-slate-500 mt-2">密钥仅保存在本地浏览器，不会上传。</p>
                     </div>
                  </div>
               )}

               {activeTab === 'search' && (
                  <div className="space-y-8 animate-in-up">
                    <div>
                        <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">阿里云信息查询服务（联网检索）</label>
                        <div className="glass-card rounded-xl p-4 flex items-center space-x-4 mb-4">
                            <div className="w-10 h-10 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
                                <Globe className="w-5 h-5"/>
                            </div>
                            <div>
                                <h4 className="font-bold text-emerald-300">通用搜索 IQS</h4>
                                <p className="text-xs text-slate-400 mt-1">
                                    启用「联网实时验证」后，审校前将调用阿里云通用搜索，辅助效力核查与法条依据。API Key 需在
                                    <a href="https://ipaas.console.aliyun.com/api-key" target="_blank" rel="noopener noreferrer" className="text-blue-400 underline ml-1">控制台</a>
                                    创建并开通通用搜索。
                                </p>
                            </div>
                        </div>
                        <div className="relative">
                           <Key className="absolute left-3 top-3.5 w-4 h-4 text-slate-500" />
                           <input 
                              type="password" 
                              value={webKey}
                              onChange={(e) => setWebKey(e.target.value)}
                              placeholder="阿里云 IQS API Key（启用联网检索时必填）"
                              className="w-full glass-input rounded-xl py-3 pl-10 pr-4 text-sm text-white focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                           />
                        </div>
                        <p className="text-[10px] text-slate-500 mt-2">密钥仅保存在本地浏览器。开通说明见
                            <a href="https://help.aliyun.com/zh/document_detail/2870227.html" target="_blank" rel="noopener noreferrer" className="text-blue-400 underline">快速入门</a>。
                        </p>
                    </div>
                  </div>
               )}
            </div>

            {/* Footer */}
            <div className="p-6 border-t border-white/10 bg-white/5 flex justify-end space-x-3">
               <button onClick={onClose} className="px-5 py-2 text-sm text-slate-400 hover:text-white transition-colors rounded-lg hover:bg-white/5">取消</button>
               <button 
                  onClick={handleSaveClick}
                  className="px-6 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold rounded-xl shadow-lg shadow-blue-600/20 transition-all transform hover:-translate-y-0.5"
               >
                  确认保存
               </button>
            </div>
         </div>
      </div>
   );
}

// Icon component needed for import
const FolderOutput = ({ className }: { className?: string }) => (
    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}><path d="M2 7.5V20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7.5"/><path d="M2 7.5V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v.9"/><path d="M12 11.5v6"/><path d="m9 14.5 3-3 3 3"/></svg>
);

export default App;