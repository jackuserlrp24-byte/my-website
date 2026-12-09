'use client';

import { QUESTIONS } from './guide-data';

interface SidebarProps {
  activeQuestionId: string;
  activeStepIndex: number;
  onSelect: (questionId: string, stepIndex?: number) => void;
}

export default function DutyGuideSidebar({ activeQuestionId, activeStepIndex, onSelect }: SidebarProps) {
  return (
    <aside className="w-full lg:w-72 shrink-0 lg:sticky lg:top-20">
      <div className="bg-neutral-900 border border-neutral-800 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-neutral-800 flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider uppercase text-neutral-400">
            Contents
          </span>
          <span className="text-[11px] text-neutral-500">
            {QUESTIONS.length} topics
          </span>
        </div>

        <nav className="p-2 space-y-1">
          {QUESTIONS.map((q) => {
            const isSelected = q.id === activeQuestionId;
            return (
              <div key={q.id} className="space-y-1">
                <button
                  type="button"
                  onClick={() => onSelect(q.id, 0)}
                  className={`w-full text-left px-3 py-2.5 rounded transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-neutral-800 text-white'
                      : 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-800/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold leading-snug">{q.question}</span>
                    {isSelected && (
                      <span className="w-1.5 h-1.5 rounded-full bg-[#5865F2] shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] text-neutral-500 mt-0.5">{q.hint}</p>
                </button>

                {isSelected && q.steps.length > 1 && (
                  <div className="pl-3 pr-1 pb-1.5 space-y-0.5 border-l border-neutral-800 ml-3.5">
                    {q.steps.map((step, idx) => {
                      const isStepActive = activeStepIndex === idx;
                      return (
                        <button
                          key={step.title}
                          type="button"
                          onClick={() => onSelect(q.id, idx)}
                          className={`w-full text-left px-2.5 py-1.5 rounded text-xs transition-colors flex items-center gap-2 cursor-pointer ${
                            isStepActive
                              ? 'text-white font-semibold bg-neutral-800/70'
                              : 'text-neutral-400 hover:text-neutral-200'
                          }`}
                        >
                          <span className="text-[11px] text-neutral-500 w-3.5 shrink-0">
                            {idx + 1}.
                          </span>
                          <span className="truncate">{step.title}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
