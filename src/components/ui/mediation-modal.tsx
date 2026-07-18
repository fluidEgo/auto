'use client';
import React from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from './alert-dialog';

// Define the exact shape of the payload coming from the backend
export interface MediationPayload {
  toolName?: string;
  reason?: string;
  args?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

// Strictly type the component props
interface MediationModalProps {
  isOpen: boolean;
  data: MediationPayload | null;
  onRespond: (approved: boolean) => void;
}

export function MediationModal({ isOpen, data, onRespond }: MediationModalProps) {
  if (!isOpen || !data) return null;

  return (
    <AlertDialog open={isOpen}>
      <AlertDialogContent className="z-[9999] pointer-events-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>Action Requires Approval</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex flex-col gap-2 mt-2">
              <span>{data.reason || 'A high-risk operation requires your mediation to proceed.'}</span>

              <div className="mt-4 p-3 bg-slate-100 dark:bg-slate-800 rounded-md overflow-x-auto text-xs text-left">
                <div className="mb-2">
                  <strong className="text-slate-900 dark:text-slate-200">Tool:</strong> {data.toolName}
                </div>
                <strong className="text-slate-900 dark:text-slate-200">Arguments:</strong>
                <pre className="mt-1 whitespace-pre-wrap text-slate-800 dark:text-slate-300">
                  {JSON.stringify(data.args, null, 2)}
                </pre>
              </div>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => onRespond(false)}>
            Deny
          </AlertDialogCancel>
          <AlertDialogAction onClick={() => onRespond(true)}>
            Approve
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}