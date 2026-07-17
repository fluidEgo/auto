"use client";

import React from 'react';
import { CheckCircle2, Circle, Loader2, Wrench, Check, XCircle } from 'lucide-react';
import { Card } from '@/components/ui/card';

const dummyPipelineState = {
  currentPhase: 'executor',
  phases: {
    planner: { status: 'completed', tokens: 142 },
    executor: { 
      status: 'active', 
      tools: [
        { name: 'read_file_chunk', args: { file: 'src/lib/pipeline.ts', start: 10, end: 45 }, status: 'success' },
        { name: 'db_query', args: { sql: 'SELECT * FROM users' }, status: 'executing' }
      ]
    },
    synthesizer: { status: 'pending', tokens: 0 }
  }
};

type ToolCall = {
  name: string;
  args: Record<string, any>;
  status: 'success' | 'executing' | 'failed';
};

function ToolCallCard({ tool }: { tool: ToolCall }) {
  return (
    <Card className="mt-2 bg-zinc-50 dark:bg-zinc-950/50 border border-zinc-200 dark:border-zinc-800 p-3 shadow-sm rounded-lg hover:shadow-md transition-shadow">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div className="bg-zinc-200 dark:bg-zinc-800 p-1.5 rounded-md">
            <Wrench className="w-3.5 h-3.5 text-zinc-700 dark:text-zinc-300" />
          </div>
          <span className="font-mono text-xs font-bold text-zinc-900 dark:text-zinc-100">{tool.name}</span>
        </div>
        <div>
          {tool.status === 'success' && (
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-950/50 px-2 py-1 rounded-full border border-emerald-200 dark:border-emerald-900">
              <Check className="w-3 h-3" /> Success
            </span>
          )}
          {tool.status === 'executing' && (
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-950/50 px-2 py-1 rounded-full border border-amber-200 dark:border-amber-900">
              <Loader2 className="w-3 h-3 animate-spin" /> Executing
            </span>
          )}
          {tool.status === 'failed' && (
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-red-700 dark:text-red-400 bg-red-100 dark:bg-red-950/50 px-2 py-1 rounded-full border border-red-200 dark:border-red-900">
              <XCircle className="w-3 h-3" /> Failed
            </span>
          )}
        </div>
      </div>
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-md p-2 overflow-x-auto custom-scrollbar shadow-inner">
        <pre className="text-[11px] font-mono text-zinc-600 dark:text-zinc-400 m-0 leading-relaxed">
          {JSON.stringify(tool.args, null, 2)}
        </pre>
      </div>
    </Card>
  );
}

export function PipelineVisualizer() {
  const { phases } = dummyPipelineState;

  const renderStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return (
          <div className="w-8 h-8 flex items-center justify-center bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-500 rounded-full z-10 border border-emerald-200 dark:border-emerald-900">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        );
      case 'active':
        return (
          <div className="relative z-10 flex items-center justify-center w-8 h-8 bg-blue-100 dark:bg-blue-950/50 rounded-full border border-blue-200 dark:border-blue-900">
            <span className="absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-20 animate-ping"></span>
            <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-600 dark:bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.8)]"></span>
          </div>
        );
      default:
        return (
          <div className="w-8 h-8 flex items-center justify-center bg-zinc-100 dark:bg-zinc-900 text-zinc-400 dark:text-zinc-600 rounded-full z-10 border border-zinc-200 dark:border-zinc-800">
            <Circle className="w-4 h-4" />
          </div>
        );
    }
  };

  return (
    <div className="p-2 space-y-0 relative w-full">
      {/* Vertical line connecting the steps */}
      <div className="absolute left-[23px] top-6 bottom-10 w-[2px] bg-zinc-200 dark:bg-zinc-800 z-0"></div>

      {/* Planner Phase */}
      <div className="relative flex gap-4 pb-10">
        <div className="mt-0.5">{renderStatusIcon(phases.planner.status)}</div>
        <div className="flex-1 pt-1">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2 text-sm uppercase tracking-wide">
              🧠 Planner
            </h3>
            {phases.planner.tokens > 0 && (
              <span className="text-xs text-zinc-500 font-mono bg-zinc-100 dark:bg-zinc-900 px-2 py-0.5 rounded-md">
                {phases.planner.tokens} tokens
              </span>
            )}
          </div>
          <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mt-1">Model: deepseek-r1:1.5b</p>
        </div>
      </div>

      {/* Executor Phase */}
      <div className="relative flex gap-4 pb-10">
        <div className="mt-0.5">{renderStatusIcon(phases.executor.status)}</div>
        <div className="flex-1 pt-1">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-blue-600 dark:text-blue-400 flex items-center gap-2 text-sm uppercase tracking-wide">
              ⚙️ Executor
            </h3>
          </div>
          <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mt-1 mb-4">Model: qwen2.5-coder:7b</p>
          
          {phases.executor.tools && phases.executor.tools.length > 0 && (
            <div className="space-y-3 mt-2 pl-2">
              {phases.executor.tools.map((tool, idx) => (
                <ToolCallCard key={idx} tool={tool as ToolCall} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Synthesizer Phase */}
      <div className="relative flex gap-4">
        <div className="mt-0.5">{renderStatusIcon(phases.synthesizer.status)}</div>
        <div className="flex-1 pt-1">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-zinc-900 dark:text-zinc-100 flex items-center gap-2 text-sm uppercase tracking-wide">
              📝 Synthesizer
            </h3>
            {phases.synthesizer.tokens > 0 && (
              <span className="text-xs text-zinc-500 font-mono bg-zinc-100 dark:bg-zinc-900 px-2 py-0.5 rounded-md">
                {phases.synthesizer.tokens} tokens
              </span>
            )}
          </div>
          <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mt-1">Model: llama3.2:3b</p>
        </div>
      </div>

    </div>
  );
}

export default PipelineVisualizer;
