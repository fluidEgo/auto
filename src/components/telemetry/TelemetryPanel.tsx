"use client";

import React from 'react';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Activity, Clock, Zap, Terminal, Cpu } from 'lucide-react';

const dummyTelemetry = {
  ttft: 342, // ms
  tokensPerSec: 45.2,
  totalTokens: 1840,
  modelBreakdown: { planner: 320, executor: 1200, synthesizer: 320 }
};

const dummyLogs = [
  "[10:42:01] INFO: Pipeline initialized",
  "[10:42:02] INFO: Planner started (deepseek-r1:1.5b)",
  "[10:42:04] PRUNE: Transcript window exceeded 4k tokens, pruning oldest 3 messages",
  "[10:42:05] WARN: Executor hallucinated tool schema, applying guardrail fallback"
];

const parseLogLine = (log: string) => {
  const match = log.match(/^\[(.*?)\]\s([A-Z]+):\s(.*)$/);
  if (match) {
    return { time: match[1], level: match[2], message: match[3] };
  }
  return { time: '', level: 'INFO', message: log };
};

export function TelemetryPanel() {
  const { ttft, tokensPerSec, totalTokens, modelBreakdown } = dummyTelemetry;

  const getLogColor = (level: string) => {
    switch (level) {
      case 'WARN': return 'text-amber-500 bg-amber-500/10 border-amber-500/20';
      case 'PRUNE': return 'text-purple-400 bg-purple-500/10 border-purple-500/30';
      default: return 'text-blue-400 bg-blue-500/10 border-blue-500/20';
    }
  };

  return (
    <div className="flex flex-col h-full bg-zinc-50 dark:bg-zinc-900 overflow-hidden rounded-tl-xl border-t border-l border-zinc-200 dark:border-zinc-800 shadow-[-4px_0_24px_rgba(0,0,0,0.02)]">
      <Tabs defaultValue="telemetry" className="flex-1 flex flex-col min-h-0">
        <TabsList className="w-full justify-start rounded-none border-b border-zinc-200 dark:border-zinc-800 bg-transparent h-14 p-0 px-5 gap-6 shrink-0">
          <TabsTrigger value="telemetry" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-blue-600 rounded-none px-0 h-full font-semibold text-zinc-500 data-[state=active]:text-zinc-900 dark:data-[state=active]:text-zinc-100 flex items-center gap-2">
            <Activity className="w-4 h-4" /> Metrics
          </TabsTrigger>
          <TabsTrigger value="logs" className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-blue-600 rounded-none px-0 h-full font-semibold text-zinc-500 data-[state=active]:text-zinc-900 dark:data-[state=active]:text-zinc-100 flex items-center gap-2">
            <Terminal className="w-4 h-4" /> Audit Logs
          </TabsTrigger>
        </TabsList>

        <TabsContent value="telemetry" className="flex-1 p-5 m-0 overflow-y-auto custom-scrollbar data-[state=active]:block">
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <Card className="p-4 bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 shadow-sm flex flex-col items-start gap-1 hover:shadow-md transition-shadow">
                <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 mb-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span className="text-[10px] font-bold uppercase tracking-wider">TTFT</span>
                </div>
                <div className="text-2xl font-black text-zinc-900 dark:text-zinc-100 tracking-tight">
                  {ttft}<span className="text-sm font-medium text-zinc-500 ml-0.5">ms</span>
                </div>
              </Card>

              <Card className="p-4 bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 shadow-sm flex flex-col items-start gap-1 hover:shadow-md transition-shadow">
                <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 mb-1">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  <span className="text-[10px] font-bold uppercase tracking-wider">Speed</span>
                </div>
                <div className="text-2xl font-black text-zinc-900 dark:text-zinc-100 tracking-tight">
                  {tokensPerSec}<span className="text-sm font-medium text-zinc-500 ml-0.5">t/s</span>
                </div>
              </Card>

              <Card className="col-span-2 p-5 bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800 shadow-sm flex flex-col items-start gap-1 hover:shadow-md transition-shadow">
                <div className="flex items-center justify-between w-full mb-2">
                  <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400">
                    <Cpu className="w-4 h-4 text-blue-500" />
                    <span className="text-[11px] font-bold uppercase tracking-wider">Total Tokens</span>
                  </div>
                  <span className="text-3xl font-black text-zinc-900 dark:text-zinc-100 tracking-tight">
                    {totalTokens.toLocaleString()}
                  </span>
                </div>

                <div className="w-full mt-5 space-y-4">
                  <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300 uppercase tracking-wide">Tokens by Phase</div>
                  
                  {/* Progress Bar / Breakdown */}
                  <div className="w-full h-2.5 flex rounded-full overflow-hidden shadow-inner bg-zinc-100 dark:bg-zinc-900">
                    <div style={{ width: `${(modelBreakdown.planner / totalTokens) * 100}%` }} className="bg-purple-500 hover:brightness-110 transition-all cursor-pointer"></div>
                    <div style={{ width: `${(modelBreakdown.executor / totalTokens) * 100}%` }} className="bg-blue-500 hover:brightness-110 transition-all cursor-pointer"></div>
                    <div style={{ width: `${(modelBreakdown.synthesizer / totalTokens) * 100}%` }} className="bg-emerald-500 hover:brightness-110 transition-all cursor-pointer"></div>
                  </div>
                  
                  <div className="grid grid-cols-3 gap-2 mt-2">
                    <div className="flex flex-col items-center p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/50">
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <div className="w-2.5 h-2.5 rounded-full bg-purple-500 shadow-[0_0_8px_rgba(168,85,247,0.5)]"></div>
                        <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Planner</span>
                      </div>
                      <span className="text-sm font-mono font-bold text-zinc-800 dark:text-zinc-200">{modelBreakdown.planner}</span>
                    </div>
                    <div className="flex flex-col items-center p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/50">
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <div className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.5)]"></div>
                        <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Executor</span>
                      </div>
                      <span className="text-sm font-mono font-bold text-zinc-800 dark:text-zinc-200">{modelBreakdown.executor}</span>
                    </div>
                    <div className="flex flex-col items-center p-2 rounded-lg bg-zinc-50 dark:bg-zinc-900/50">
                      <div className="flex items-center gap-1.5 mb-1.5">
                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]"></div>
                        <span className="text-[10px] font-bold text-zinc-500 uppercase tracking-wider">Synth</span>
                      </div>
                      <span className="text-sm font-mono font-bold text-zinc-800 dark:text-zinc-200">{modelBreakdown.synthesizer}</span>
                    </div>
                  </div>
                </div>
              </Card>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="logs" className="flex-1 p-0 m-0 overflow-hidden flex flex-col data-[state=active]:flex">
          <ScrollArea className="flex-1 bg-[#09090b] p-4 border-t border-zinc-800/50 shadow-inner">
            <div className="space-y-1 font-mono text-[11.5px] leading-relaxed">
              {dummyLogs.map((log, i) => {
                const parsed = parseLogLine(log);
                return (
                  <div key={i} className="group hover:bg-white/5 py-1.5 px-2.5 rounded flex gap-3 break-words transition-colors">
                    <span className="text-zinc-600 shrink-0 select-none">
                      {parsed.time}
                    </span>
                    <div className="flex-1">
                      <span className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[9px] font-bold mr-2.5 border uppercase tracking-widest ${getLogColor(parsed.level)}`}>
                        {parsed.level}
                      </span>
                      <span className="text-zinc-300">
                        {parsed.message}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>
          </ScrollArea>
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default TelemetryPanel;
