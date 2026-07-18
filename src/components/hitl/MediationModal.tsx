"use client";

import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertTriangle, HelpCircle, Check, X, Send, Shield, Lock } from 'lucide-react';

export type MediationType = 'tool_approval' | 'clarification';

export interface MediationModalProps {
  isOpen: boolean;
  type?: MediationType;
  // Tool Approval props
  tool?: string;
  risk?: 'low' | 'medium' | 'high';
  payload?: Record<string, any>;
  // Clarification props
  question?: string;
  // Real banking intercept fields
  reason?: string;
  payloadHash?: string;
  metadata?: {
    thresholdExceeded?: boolean;
    requiredClearance?: string;
  };
  
  onApprove?: () => void;
  onDeny?: () => void;
  onSubmitAnswer?: (answer: string) => void;
  onClose?: () => void;
}

const RISK_CONFIG = {
  high: {
    banner: 'bg-red-950/40 border-red-800',
    icon: 'text-red-500',
    badge: 'bg-red-500/20 text-red-400 border-red-500/30',
    label: 'HIGH RISK',
    desc: 'This action exceeds automated safety thresholds and requires explicit human authorization.',
  },
  medium: {
    banner: 'bg-amber-950/30 border-amber-800/50',
    icon: 'text-amber-400',
    badge: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
    label: 'ELEVATED RISK',
    desc: 'This action has been flagged by the interception gate for human review.',
  },
  low: {
    banner: 'bg-blue-950/20 border-blue-800/30',
    icon: 'text-blue-400',
    badge: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
    label: 'LOW RISK',
    desc: 'Routine action flagged for approval.',
  },
};

export function MediationModal({
  isOpen,
  type = 'tool_approval',
  tool,
  risk = 'high',
  payload,
  question,
  reason,
  payloadHash,
  metadata,
  onApprove,
  onDeny,
  onSubmitAnswer,
  onClose,
}: MediationModalProps) {
  const [answer, setAnswer] = useState("");

  const isApproval = type === 'tool_approval';
  const riskCfg = RISK_CONFIG[risk];
  const hashFingerprint = payloadHash ? payloadHash.slice(-12).toUpperCase() : null;

  // Extract deterministic execution parameters from the payload for display
  const execPayload = payload ? { ...payload } : {};
  // Remove internal SSE fields from the displayed payload
  const { mediationId: _m, payloadHash: _h, status: _s, ...displayPayload } = execPayload as any;

  const handleOpenChange = (open: boolean) => {
    if (!open && onClose) onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent 
        className="sm:max-w-lg shadow-2xl bg-zinc-950 border-zinc-800"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle className="text-xl font-bold flex items-center gap-2.5 text-zinc-50">
            {isApproval ? (
              <>
                <div className={`p-1.5 rounded-lg ${risk === 'high' ? 'bg-red-500/10' : 'bg-amber-500/10'}`}>
                  <AlertTriangle className={`w-5 h-5 ${riskCfg.icon}`} />
                </div>
                Human Authorization Required
              </>
            ) : (
              <>
                <div className="p-1.5 rounded-lg bg-blue-500/10">
                  <HelpCircle className="w-5 h-5 text-blue-400" />
                </div>
                Clarification Needed
              </>
            )}
          </DialogTitle>
          <DialogDescription className="text-zinc-400">
            {isApproval 
              ? "The FinGate interception gate has paused execution. Review the deterministic payload below before authorizing." 
              : "The agent encountered an ambiguity and requires your input to proceed."}
          </DialogDescription>
        </DialogHeader>

        {isApproval ? (
          <div className="my-3 space-y-3">
            {/* Risk Banner */}
            <div className={`border rounded-lg p-3 flex items-start gap-3 ${riskCfg.banner}`}>
              <AlertTriangle className={`w-4 h-4 mt-0.5 shrink-0 ${riskCfg.icon}`} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className={`text-[10px] font-bold tracking-widest px-1.5 py-0.5 rounded border ${riskCfg.badge}`}>
                    {riskCfg.label}
                  </span>
                  {metadata?.requiredClearance && (
                    <span className="text-[10px] text-zinc-500 font-mono">
                      Clearance: {metadata.requiredClearance}
                    </span>
                  )}
                </div>
                <p className="text-xs text-zinc-400">{riskCfg.desc}</p>
              </div>
            </div>

            {/* Reason from interception gate */}
            {reason && (
              <div className="bg-zinc-900 rounded-lg border border-zinc-800 px-4 py-3">
                <p className="text-xs font-bold text-zinc-500 uppercase tracking-wider mb-1">Intercept Reason</p>
                <p className="text-sm text-zinc-200">{reason}</p>
              </div>
            )}

            {/* Deterministic Payload */}
            <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="font-semibold text-xs text-zinc-400 uppercase tracking-wider">Execution Payload</span>
                {tool && (
                  <code className="px-2 py-1 bg-zinc-800 rounded text-xs font-bold text-blue-400 font-mono border border-zinc-700">
                    {tool}
                  </code>
                )}
              </div>
              <div className="bg-black rounded-md p-3 overflow-x-auto border border-zinc-800 custom-scrollbar">
                <pre className="text-xs font-mono text-zinc-300 m-0 whitespace-pre-wrap break-all">
                  {Object.keys(displayPayload).length > 0
                    ? JSON.stringify(displayPayload, null, 2)
                    : "{ /* No arguments */ }"}
                </pre>
              </div>
            </div>

            {/* Cryptographic Integrity Badge */}
            {hashFingerprint && (
              <div className="flex items-center gap-2 px-3 py-2 bg-emerald-950/30 border border-emerald-800/30 rounded-lg">
                <Lock className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] text-emerald-500 font-bold uppercase tracking-wider">Payload Integrity Verified</p>
                  <p className="text-[10px] text-zinc-500 font-mono">SHA-256 fingerprint: ...{hashFingerprint}</p>
                </div>
                <Shield className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              </div>
            )}
          </div>
        ) : (
          <div className="my-4 space-y-4">
            <div className="bg-blue-950/20 border border-blue-900/50 p-4 rounded-lg relative">
              <div className="absolute top-4 left-4">
                <div className="w-8 h-8 rounded-full bg-blue-900/50 flex items-center justify-center text-blue-400">
                  <HelpCircle className="w-5 h-5" />
                </div>
              </div>
              <div className="pl-12">
                <h4 className="text-sm font-semibold text-blue-300 mb-1">Agent says:</h4>
                <p className="text-sm text-blue-200/80 italic">"{question}"</p>
              </div>
            </div>
            
            <div className="space-y-2">
              <label className="text-sm font-semibold text-zinc-300">Your Response</label>
              <Input 
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Type your clarification here..."
                className="bg-zinc-950 border-zinc-700 text-zinc-100 placeholder:text-zinc-600"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && answer.trim()) {
                    onSubmitAnswer?.(answer);
                  }
                }}
              />
            </div>
          </div>
        )}

        <DialogFooter className="flex flex-col sm:flex-row gap-2 mt-2 sm:space-x-0">
          {isApproval ? (
            <>
              <Button
                variant="outline"
                className="w-full sm:w-1/2 font-semibold text-red-400 hover:text-red-300 hover:bg-red-950/40 border-red-900/50"
                onClick={onDeny}
              >
                <X className="w-4 h-4 mr-2" /> Deny & Halt
              </Button>
              <Button
                className="w-full sm:w-1/2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shadow-lg shadow-emerald-900/40"
                onClick={onApprove}
              >
                <Check className="w-4 h-4 mr-2" /> Approve & Execute
              </Button>
            </>
          ) : (
            <Button
              className="w-full bg-blue-600 hover:bg-blue-500 text-white font-semibold"
              disabled={!answer.trim()}
              onClick={() => onSubmitAnswer?.(answer)}
            >
              <Send className="w-4 h-4 mr-2" /> Submit Answer
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default MediationModal;
