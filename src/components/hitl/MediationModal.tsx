"use client";

import React, { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertTriangle, HelpCircle, Check, X, Send } from 'lucide-react';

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
  
  onApprove?: () => void;
  onDeny?: () => void;
  onSubmitAnswer?: (answer: string) => void;
  onClose?: () => void;
}

// Dummy Approval Data
export const dummyApproval = {
  type: 'tool_approval' as MediationType,
  tool: 'db_delete',
  risk: 'high' as 'low' | 'medium' | 'high',
  payload: { table: 'users', condition: 'id = 99' }
};

// Dummy Clarification Data
export const dummyClarification = {
  type: 'clarification' as MediationType,
  question: "I see you want to delete users. Did you mean soft-delete (set active=0) or hard-delete (DROP row)?"
};

export function MediationModal({
  isOpen,
  type = dummyApproval.type,
  tool = dummyApproval.tool,
  risk = dummyApproval.risk,
  payload = dummyApproval.payload,
  question = dummyClarification.question,
  onApprove,
  onDeny,
  onSubmitAnswer,
  onClose
}: MediationModalProps) {
  const [answer, setAnswer] = useState("");

  const isApproval = type === 'tool_approval';

  const handleOpenChange = (open: boolean) => {
    if (!open && onClose) onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent 
        className="sm:max-w-lg shadow-2xl bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle className="text-xl font-bold flex items-center gap-2 text-zinc-900 dark:text-zinc-50">
            {isApproval ? (
              <>
                <AlertTriangle className="text-amber-500 w-6 h-6" />
                Action Requires Approval
              </>
            ) : (
              <>
                <HelpCircle className="text-blue-500 w-6 h-6" />
                Clarification Needed
              </>
            )}
          </DialogTitle>
          <DialogDescription className="text-zinc-600 dark:text-zinc-400">
            {isApproval 
              ? "The AI agent is attempting to execute a potentially sensitive tool. Please review the payload below before proceeding." 
              : "The agent encountered an ambiguity and requires your input to proceed."}
          </DialogDescription>
        </DialogHeader>

        {isApproval ? (
          <div className="my-4 space-y-4">
            {/* Warning Banner */}
            {risk === 'high' && (
              <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 p-3 rounded-md flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-500 mt-0.5 shrink-0" />
                <div>
                  <h4 className="text-sm font-bold text-red-800 dark:text-red-400 uppercase tracking-wider">High Risk Action</h4>
                  <p className="text-xs text-red-600 dark:text-red-300 mt-1">
                    This action could modify or delete data. Proceed with caution.
                  </p>
                </div>
              </div>
            )}

            <div className="bg-zinc-50 dark:bg-zinc-900 rounded-md border border-zinc-200 dark:border-zinc-800 p-4">
              <div className="flex items-center justify-between mb-3">
                <span className="font-semibold text-sm text-zinc-700 dark:text-zinc-300">Target Tool:</span>
                <code className="px-2 py-1 bg-zinc-200 dark:bg-zinc-800 rounded text-xs font-bold text-blue-600 dark:text-blue-400 font-mono">
                  {tool}
                </code>
              </div>
              <div className="space-y-1">
                <span className="font-semibold text-sm text-zinc-700 dark:text-zinc-300">Payload:</span>
                <div className="bg-white dark:bg-black rounded p-3 overflow-x-auto border border-zinc-200 dark:border-zinc-800 custom-scrollbar">
                  <pre className="text-xs font-mono text-zinc-600 dark:text-zinc-400 m-0">
                    {payload ? JSON.stringify(payload, null, 2) : "{ /* No arguments */ }"}
                  </pre>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="my-4 space-y-4">
            <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/50 p-4 rounded-lg relative">
              <div className="absolute top-4 left-4">
                <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900 flex items-center justify-center text-blue-600 dark:text-blue-400">
                  <HelpCircle className="w-5 h-5" />
                </div>
              </div>
              <div className="pl-12">
                <h4 className="text-sm font-semibold text-blue-900 dark:text-blue-300 mb-1">Agent says:</h4>
                <p className="text-sm text-blue-800 dark:text-blue-200/80 italic">"{question}"</p>
              </div>
            </div>
            
            <div className="space-y-2">
              <label className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Your Response</label>
              <Input 
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Type your clarification here..."
                className="bg-white dark:bg-zinc-950 border-zinc-200 dark:border-zinc-800"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && answer.trim()) {
                    onSubmitAnswer?.(answer);
                  }
                }}
              />
            </div>
          </div>
        )}

        <DialogFooter className="flex flex-col sm:flex-row gap-2 mt-4 sm:space-x-0">
          {isApproval ? (
            <>
              <Button
                variant="outline"
                className="w-full sm:w-1/2 font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200 dark:border-red-900/50 dark:hover:bg-red-950/30"
                onClick={onDeny}
              >
                <X className="w-4 h-4 mr-2" /> Deny & Halt
              </Button>
              <Button
                className="w-full sm:w-1/2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-md shadow-emerald-600/20"
                onClick={onApprove}
              >
                <Check className="w-4 h-4 mr-2" /> Approve & Execute
              </Button>
            </>
          ) : (
            <Button
              className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-md shadow-blue-600/20"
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
