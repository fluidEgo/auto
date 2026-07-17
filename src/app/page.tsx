"use client";

import React, { useState, useEffect, useRef } from "react";
import { Send, Trash2, Activity, MessageSquare, Bot, AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PipelineVisualizer } from "@/components/pipeline/PipelineVisualizer";
import { TelemetryPanel } from "@/components/telemetry/TelemetryPanel";
import { MediationModal, dummyApproval, dummyClarification } from "@/components/hitl/MediationModal";

type Message = {
  role: 'user' | 'assistant' | 'system';
  content: string;
  phase?: string;
};

export default function Dashboard() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [selectedModel, setSelectedModel] = useState("qwen2.5-coder:7b");
  const [pipelineMode, setPipelineMode] = useState<'react' | 'plan'>('react');
  const [inputValue, setInputValue] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Dummy state to show off the MediationModal
  const [showMediation, setShowMediation] = useState(false);
  const [mediationType, setMediationType] = useState<'tool_approval' | 'clarification'>('tool_approval');

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSendMessage = (text: string) => {
    if (!text.trim()) return;
    
    const newUserMsg: Message = { role: 'user', content: text };
    setMessages(prev => [...prev, newUserMsg]);
    setInputValue("");
    setIsStreaming(true);

    let step = 0;
    const interval = setInterval(() => {
      step++;
      if (step === 1) {
        setMessages(prev => [...prev, { role: 'system', content: 'Phase 1: Planning started...', phase: 'Planner' }]);
      } else if (step === 2) {
        setMessages(prev => [...prev, { role: 'system', content: 'Phase 2: Executing db_query...', phase: 'Executor' }]);
      } else if (step === 3) {
        setMessages(prev => [...prev, { role: 'assistant', content: `Here is the synthesized response for: "${text}"`, phase: 'Synthesizer' }]);
        setIsStreaming(false);
        clearInterval(interval);
      }
    }, 500);
  };

  const clearChat = () => setMessages([]);

  const toggleDummyMediation = () => {
    setMediationType(prev => prev === 'tool_approval' ? 'clarification' : 'tool_approval');
    setShowMediation(true);
  };

  return (
    <div className="flex h-screen w-full bg-zinc-50 dark:bg-zinc-950 overflow-hidden font-sans">
      {/* Left Sidebar */}
      <aside className="w-72 bg-white dark:bg-zinc-900 border-r border-zinc-200 dark:border-zinc-800 flex flex-col z-10 shadow-sm shrink-0">
        <div className="p-5 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-3">
          <div className="bg-blue-600 p-2 rounded-xl text-white shadow-lg shadow-blue-600/20">
            <Bot className="w-5 h-5" />
          </div>
          <h1 className="font-bold text-xl text-zinc-900 dark:text-zinc-50 tracking-tight">Pipeline.ai</h1>
        </div>
        
        <div className="p-5 flex-1 flex flex-col gap-8 overflow-y-auto custom-scrollbar">
          <div className="space-y-3">
            <label className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Model Selection</label>
            <Select value={selectedModel} onValueChange={setSelectedModel}>
              <SelectTrigger className="w-full bg-zinc-50 dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800">
                <SelectValue placeholder="Select a model" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="qwen2.5-coder:7b">qwen2.5-coder:7b</SelectItem>
                <SelectItem value="llama3:8b">llama3:8b</SelectItem>
                <SelectItem value="mistral:7b">mistral:7b</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-3">
            <label className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Pipeline Mode</label>
            <div className="flex bg-zinc-100 dark:bg-zinc-950 p-1 rounded-lg border border-zinc-200 dark:border-zinc-800">
              <button
                onClick={() => setPipelineMode('react')}
                className={`flex-1 text-sm py-1.5 px-3 rounded-md font-semibold transition-all duration-200 ${pipelineMode === 'react' ? 'bg-white dark:bg-zinc-800 shadow-sm text-blue-600 dark:text-blue-400' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'}`}
              >
                ReAct
              </button>
              <button
                onClick={() => setPipelineMode('plan')}
                className={`flex-1 text-sm py-1.5 px-3 rounded-md font-semibold transition-all duration-200 ${pipelineMode === 'plan' ? 'bg-white dark:bg-zinc-800 shadow-sm text-blue-600 dark:text-blue-400' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100'}`}
              >
                Plan & Exec
              </button>
            </div>
          </div>

          <div className="mt-2 border-t border-zinc-200 dark:border-zinc-800 pt-6">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 mb-4">Pipeline Status</h3>
            {/* Embedded Pipeline Visualizer */}
            <PipelineVisualizer />
          </div>
        </div>

        <div className="p-4 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
          {/* Button to show off the HITL dummy UI */}
          <Button variant="outline" className="w-full gap-2 text-amber-600 border-amber-200 hover:bg-amber-50 dark:border-amber-900/50 dark:hover:bg-amber-950/30" onClick={toggleDummyMediation}>
            <AlertTriangle className="w-4 h-4" />
            Test HITL Modal
          </Button>

          <Button variant="outline" className="w-full gap-2 text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200 dark:border-red-900/50 dark:hover:bg-red-950/30 transition-all" onClick={clearChat}>
            <Trash2 className="w-4 h-4" />
            Clear Chat
          </Button>
        </div>
      </aside>

      {/* Center Column - Chat Interface */}
      <main className="flex-1 flex flex-col min-w-0 relative bg-zinc-50/50 dark:bg-black">
        <header className="h-16 border-b border-zinc-200 dark:border-zinc-800/80 flex items-center px-6 justify-between shrink-0 bg-white/50 dark:bg-zinc-950/50 backdrop-blur-xl z-10 sticky top-0">
          <div className="flex items-center gap-3">
            <MessageSquare className="w-5 h-5 text-zinc-400" />
            <h2 className="font-semibold text-zinc-800 dark:text-zinc-200">Main Pipeline Chat</h2>
          </div>
          {isStreaming && (
            <span className="flex items-center gap-2 text-xs font-semibold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 rounded-full border border-amber-200 dark:border-amber-900/50 animate-pulse">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
              </span>
              Processing Pipeline...
            </span>
          )}
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-zinc-400 dark:text-zinc-600 space-y-4">
              <div className="w-16 h-16 rounded-full bg-zinc-100 dark:bg-zinc-900 flex items-center justify-center border border-zinc-200 dark:border-zinc-800">
                <Activity className="w-8 h-8 opacity-50 text-blue-500" />
              </div>
              <p className="font-medium text-sm">Start a conversation to trigger the pipeline.</p>
            </div>
          ) : (
            messages.map((msg, idx) => (
              <div key={idx} className={`flex flex-col max-w-[85%] ${msg.role === 'user' ? 'ml-auto items-end' : 'mr-auto items-start'}`}>
                {msg.phase && (
                  <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500 mb-1.5 ml-1">
                    {msg.phase} Phase
                  </span>
                )}
                <div 
                  className={`p-4 rounded-2xl shadow-sm text-sm leading-relaxed
                    ${msg.role === 'user' 
                      ? 'bg-blue-600 text-white rounded-br-sm shadow-blue-600/20' 
                      : msg.role === 'system' 
                        ? 'bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 font-mono text-xs rounded-tl-sm w-full' 
                        : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 rounded-bl-sm'
                    }`}
                >
                  {msg.content}
                </div>
              </div>
            ))
          )}
          <div ref={messagesEndRef} />
        </div>

        <div className="p-6 bg-transparent shrink-0">
          <form 
            onSubmit={(e) => { e.preventDefault(); handleSendMessage(inputValue); }}
            className="flex gap-2 max-w-4xl mx-auto relative group"
          >
            <div className="absolute inset-0 bg-blue-500/5 dark:bg-blue-500/10 rounded-full blur-xl transition-all group-focus-within:bg-blue-500/20"></div>
            <Input
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="Ask the agent to perform a task..."
              className="flex-1 rounded-full pl-6 pr-14 py-6 bg-white dark:bg-zinc-900/90 backdrop-blur border-zinc-200 dark:border-zinc-800 focus-visible:ring-blue-500 shadow-sm relative z-10"
              disabled={isStreaming}
            />
            <Button 
              type="submit" 
              size="icon"
              disabled={!inputValue.trim() || isStreaming}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full w-10 h-10 bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-600/20 transition-all z-20"
            >
              <Send className="w-4 h-4 ml-0.5" />
            </Button>
          </form>
        </div>
      </main>

      {/* Right Sidebar - Replacing previous hardcoded sidebar with the new TelemetryPanel */}
      <aside className="w-80 shrink-0 hidden xl:flex flex-col z-10">
        <TelemetryPanel />
      </aside>

      {/* HITL Mediation Modal */}
      <MediationModal
        isOpen={showMediation}
        type={mediationType}
        tool={mediationType === 'tool_approval' ? dummyApproval.tool : undefined}
        risk={dummyApproval.risk}
        payload={mediationType === 'tool_approval' ? dummyApproval.payload : undefined}
        question={mediationType === 'clarification' ? dummyClarification.question : undefined}
        onApprove={() => setShowMediation(false)}
        onDeny={() => setShowMediation(false)}
        onSubmitAnswer={(answer) => setShowMediation(false)}
        onClose={() => setShowMediation(false)}
      />
    </div>
  );
}