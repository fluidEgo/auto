"use client";

import React, { useState, useEffect, useRef } from "react";
import { Send, Terminal, Shield, Zap, Lock, Activity, Wrench, X, RefreshCw } from "lucide-react";
import { useChatStream } from "@/hooks/use-chat-stream";
import { MediationModal } from "@/components/hitl/MediationModal";
import { PipelineVisualizer } from "@/components/pipeline/PipelineVisualizer";
import { motion, AnimatePresence } from "framer-motion";

export default function Home() {
  const [selectedModel, setSelectedModel] = useState("qwen2.5-coder:7b");
  const [pipelineMode, setPipelineMode] = useState<'react' | 'plan'>('react');
  const [inputValue, setInputValue] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const {
    messages,
    pipelineState,
    mediationRequest,
    isStreaming,
    sendMessage,
    resolveMediation
  } = useChatStream({
    model: selectedModel,
    mode: pipelineMode
  });

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = (text: string) => {
    if (!text.trim()) return;
    setInputValue("");
    sendMessage(text);
  };

  return (
    <div className="flex h-screen w-full overflow-hidden text-[#D9CBC2]" style={{ background: "#0A1628" }}>
      {/* Background layer */}
      <div className="fixed inset-0 z-0 pointer-events-none">
        <div
          className="absolute inset-0"
          style={{
            background: "linear-gradient(180deg, rgba(10,22,40,0.45) 0%, rgba(17,34,80,0.25) 40%, rgba(10,22,40,0.75) 80%, #0A1628 100%)",
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background: "radial-gradient(ellipse 80% 60% at 50% 40%, transparent 30%, rgba(10,22,40,0.6) 100%)",
          }}
        />
      </div>

      {/* Left Sidebar */}
      <aside className="w-80 border-r flex flex-col z-10 shrink-0 glass-strong" style={{ borderColor: "rgba(217, 203, 194, 0.15)" }}>
        {/* Header */}
        <div className="p-6 border-b flex items-center justify-between" style={{ borderColor: "rgba(217, 203, 194, 0.15)" }}>
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded flex items-center justify-center shadow-aqua" style={{ background: "rgba(60, 80, 125, 0.4)", border: "1px solid rgba(224, 197, 143, 0.2)" }}>
              <Shield className="w-4 h-4" style={{ color: "#E0C58F" }} />
            </div>
            <h1 className="font-['Copernicus',_serif] text-xl tracking-[0.2em] font-bold select-none text-[#F5F0E9]">
              TYPUS
            </h1>
          </div>
          <button onClick={() => window.location.reload()} className="p-2 rounded hover:bg-white/5 transition-colors" title="Reset Session">
            <RefreshCw className="w-4 h-4 opacity-50 hover:opacity-100" />
          </button>
        </div>
        
        {/* Settings & Status */}
        <div className="p-6 flex-1 flex flex-col gap-8 overflow-y-auto custom-scrollbar">
          
          <div className="space-y-4">
            <label className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#E0C58F] opacity-80">
              Model Selection
            </label>
            <div className="relative">
              <select 
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                className="w-full appearance-none bg-black/20 border text-sm rounded-lg px-4 py-3 outline-none focus:border-[#E0C58F] transition-colors"
                style={{ borderColor: "rgba(217, 203, 194, 0.2)", color: "#F5F0E9" }}
              >
                <option value="qwen2.5-coder:7b" className="bg-[#112250]">qwen2.5-coder:7b</option>
                <option value="llama3:8b" className="bg-[#112250]">llama3:8b</option>
                <option value="mistral:7b" className="bg-[#112250]">mistral:7b</option>
              </select>
              <div className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none opacity-50">
                ▼
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <label className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#E0C58F] opacity-80">
              Execution Mode
            </label>
            <div className="flex bg-black/20 p-1 rounded-lg border" style={{ borderColor: "rgba(217, 203, 194, 0.2)" }}>
              <button
                onClick={() => setPipelineMode('react')}
                className={`flex-1 text-xs py-2 px-3 rounded-md font-semibold tracking-wide transition-all duration-200 ${
                  pipelineMode === 'react' 
                    ? 'shadow-aqua text-[#112250]' 
                    : 'text-[#D9CBC2] opacity-60 hover:opacity-100'
                }`}
                style={{ background: pipelineMode === 'react' ? 'linear-gradient(135deg, #E0C58F, #D9CBC2)' : 'transparent' }}
              >
                ReAct Loop
              </button>
              <button
                onClick={() => setPipelineMode('plan')}
                className={`flex-1 text-xs py-2 px-3 rounded-md font-semibold tracking-wide transition-all duration-200 ${
                  pipelineMode === 'plan' 
                    ? 'shadow-aqua text-[#112250]' 
                    : 'text-[#D9CBC2] opacity-60 hover:opacity-100'
                }`}
                style={{ background: pipelineMode === 'plan' ? 'linear-gradient(135deg, #E0C58F, #D9CBC2)' : 'transparent' }}
              >
                Plan & Exec
              </button>
            </div>
          </div>

          {/* Pipeline Visualizer Hook (Simplified for theme) */}
          <div className="mt-4 pt-6 border-t" style={{ borderColor: "rgba(217, 203, 194, 0.15)" }}>
            <label className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#E0C58F] opacity-80 mb-4 block">
              Pipeline State
            </label>
            <div className="bg-black/30 rounded-xl border p-4" style={{ borderColor: "rgba(217, 203, 194, 0.1)" }}>
              <PipelineVisualizer pipelineState={pipelineState} />
            </div>
          </div>

        </div>
      </aside>

      {/* Center Column - Chat Interface */}
      <main className="flex-1 flex flex-col min-w-0 relative z-10">
        
        {/* Top Header */}
        <header className="h-16 border-b flex items-center px-8 justify-between shrink-0 glass" style={{ borderColor: "rgba(217, 203, 194, 0.15)" }}>
          <div className="flex items-center gap-3">
            <Terminal className="w-4 h-4 opacity-50 text-[#E0C58F]" />
            <h2 className="font-semibold text-sm tracking-widest uppercase text-[#F5F0E9] opacity-90">Arena Canvas</h2>
          </div>
          {isStreaming && (
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-[#E0C58F] animate-ping" />
              <span className="text-[10px] font-bold uppercase tracking-widest text-[#E0C58F]">Agent Computing...</span>
            </div>
          )}
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-8 space-y-6 custom-scrollbar">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center opacity-40 space-y-4">
              <Zap className="w-12 h-12 text-[#E0C58F]" />
              <p className="font-serif text-lg tracking-wide text-[#F5F0E9]">Awaiting Instructions</p>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <motion.div 
                key={idx} 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex flex-col max-w-[80%] ${msg.role === 'user' ? 'ml-auto items-end' : 'mr-auto items-start'}`}
              >
                {msg.phase && (
                  <span className="text-[9px] font-bold uppercase tracking-[0.2em] text-[#E0C58F] mb-1.5 ml-1 opacity-70">
                    {msg.phase} Phase
                  </span>
                )}
                <div 
                  className={`p-5 rounded-2xl text-sm leading-relaxed font-['Tiempos_Text',_serif] ${
                    msg.role === 'user' 
                      ? 'rounded-br-sm text-[#112250] shadow-aqua' 
                      : msg.role === 'system' 
                        ? 'border font-mono text-[11px] rounded-tl-sm w-full bg-black/40 text-[#D9CBC2] opacity-80' 
                        : 'border text-[#F5F0E9] rounded-bl-sm glass-card'
                  }`}
                  style={
                    msg.role === 'user' 
                      ? { background: 'linear-gradient(135deg, #E0C58F, #D9CBC2)' }
                      : msg.role === 'system'
                        ? { borderColor: "rgba(217, 203, 194, 0.2)" }
                        : { borderColor: "rgba(224, 197, 143, 0.18)" }
                  }
                >
                  {msg.content}
                </div>
              </motion.div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="p-8 shrink-0 glass" style={{ borderTop: "1px solid rgba(217, 203, 194, 0.15)" }}>
          <form 
            onSubmit={(e) => { e.preventDefault(); handleSendMessage(inputValue); }}
            className="flex gap-4 max-w-4xl mx-auto relative group"
          >
            <div className="absolute inset-0 rounded-full blur-xl transition-all opacity-0 group-focus-within:opacity-100" style={{ background: "rgba(60, 80, 125, 0.3)" }} />
            
            <input
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Initialize a sequence..."
              className="flex-1 rounded-full pl-6 pr-14 py-4 bg-black/40 border outline-none relative z-10 transition-colors text-sm text-[#F5F0E9] placeholder:text-[#D9CBC2] placeholder:opacity-40 font-['Styrene_B',_sans-serif]"
              style={{ borderColor: "rgba(224, 197, 143, 0.2)" }}
              disabled={isStreaming}
            />
            <button 
              type="submit" 
              disabled={!inputValue.trim() || isStreaming}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full w-10 h-10 flex items-center justify-center transition-all z-20 disabled:opacity-50"
              style={{ background: "linear-gradient(135deg, #E0C58F, #D9CBC2)", color: "#112250" }}
            >
              <Send className="w-4 h-4 ml-0.5" />
            </button>
          </form>
          <div className="text-center mt-4">
            <span className="text-[9px] font-bold uppercase tracking-[0.3em] text-[#D9CBC2] opacity-30">
              Typus Agent Runtime • v0.2
            </span>
          </div>
        </div>
      </main>

      {/* HITL Mediation Modal */}
      <MediationModal
        isOpen={!!mediationRequest}
        type={mediationRequest?.type || 'tool_approval'}
        tool={mediationRequest?.tool}
        risk={mediationRequest?.risk}
        payload={mediationRequest?.payload}
        question={mediationRequest?.question}
        reason={mediationRequest?.reason}
        payloadHash={mediationRequest?.payloadHash}
        metadata={mediationRequest?.metadata}
        onApprove={() => resolveMediation('approve')}
        onDeny={() => resolveMediation('deny')}
        onSubmitAnswer={(answer) => resolveMediation('approve', answer)}
        onClose={() => resolveMediation('deny')}
      />
    </div>
  );
}