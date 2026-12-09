'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { QUESTIONS, GuideImage, GuideStep } from './guide-data';
import DutyGuideSidebar from './DutyGuideSidebar';

interface LightboxState {
  images: GuideImage[];
  index: number;
  stepTitle: string;
}

function StepImageCarousel({
  images,
  stepTitle,
  onOpenLightbox,
}: {
  images: GuideImage[];
  stepTitle: string;
  onOpenLightbox: (index: number) => void;
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const active = images[currentIndex] || images[0];

  const prev = () => setCurrentIndex((i) => (i === 0 ? images.length - 1 : i - 1));
  const next = () => setCurrentIndex((i) => (i === images.length - 1 ? 0 : i + 1));

  return (
    <div className="mt-4 bg-neutral-950 border border-neutral-800 rounded-md overflow-hidden">
      {/* Main Screen Stage */}
      <div className="relative bg-white flex items-center justify-center border-b border-neutral-800 group">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={active.src}
          alt={active.title}
          onClick={() => onOpenLightbox(currentIndex)}
          className="w-full max-h-[460px] object-contain block cursor-zoom-in select-none"
        />

        {/* Quick Expand Button */}
        <button
          type="button"
          onClick={() => onOpenLightbox(currentIndex)}
          className="absolute top-3 right-3 px-2.5 py-1.5 rounded bg-neutral-900/90 hover:bg-neutral-900 text-neutral-100 text-[11px] font-semibold border border-neutral-700 shadow-sm opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex items-center gap-1.5 cursor-pointer"
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 8V4m0 0h4M4 4l5 5m11-1V4m0 0h-4m4 0l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
          </svg>
          Enlarge
        </button>

        {/* Left / Right Overlay Controls when multiple screens exist */}
        {images.length > 1 && (
          <>
            <button
              type="button"
              onClick={prev}
              aria-label="Previous screen"
              className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-neutral-900/85 hover:bg-neutral-900 text-white border border-neutral-700 flex items-center justify-center shadow-md transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <button
              type="button"
              onClick={next}
              aria-label="Next screen"
              className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-neutral-900/85 hover:bg-neutral-900 text-white border border-neutral-700 flex items-center justify-center shadow-md transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </>
        )}
      </div>

      {/* Caption & Stepper Bar */}
      <div className="px-4 py-3.5 bg-neutral-900/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-neutral-400">
              Screen {currentIndex + 1} of {images.length}
            </span>
            <span className="text-neutral-700">&bull;</span>
            <h4 className="text-sm font-semibold text-neutral-100 truncate">
              {active.title}
            </h4>
          </div>
          <p className="text-xs text-neutral-400 mt-0.5 leading-relaxed">
            {active.caption}
          </p>
        </div>

        {images.length > 1 && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={prev}
              className="px-3 py-1.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-xs font-semibold transition-colors cursor-pointer"
            >
              Prev
            </button>
            <button
              type="button"
              onClick={next}
              className="px-3 py-1.5 rounded bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Next
            </button>
          </div>
        )}
      </div>

      {/* Screen Strip Selector */}
      {images.length > 1 && (
        <div className="px-3 py-2.5 bg-neutral-950 border-t border-neutral-800/80 flex items-center gap-2 overflow-x-auto">
          {images.map((img, idx) => {
            const selected = idx === currentIndex;
            return (
              <button
                key={img.src}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                className={`group/thumb shrink-0 flex items-center gap-2.5 pr-3 pl-1.5 py-1.5 rounded border text-left transition-colors cursor-pointer ${
                  selected
                    ? 'bg-neutral-800/90 border-[#5865F2] text-white'
                    : 'bg-neutral-900/50 border-neutral-800 hover:border-neutral-700 text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <div className="w-11 h-7 rounded-sm overflow-hidden bg-white border border-neutral-700 shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.src} alt="" className="w-full h-full object-cover" />
                </div>
                <div className="min-w-0 max-w-[145px]">
                  <span className="block text-[10px] text-neutral-500 leading-none">
                    0{idx + 1}
                  </span>
                  <span className="block text-xs font-medium truncate mt-0.5">
                    {img.title}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function DutyGuideClient() {
  const [activeQuestionId, setActiveQuestionId] = useState<string>(QUESTIONS[0].id);
  const [activeStepIndex, setActiveStepIndex] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [completedSteps, setCompletedSteps] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);

  const activeQuestion = QUESTIONS.find((q) => q.id === activeQuestionId) || QUESTIONS[0];

  const handleSelectNavigation = (questionId: string, stepIndex = 0) => {
    setActiveQuestionId(questionId);
    setActiveStepIndex(stepIndex);
    setSearchQuery('');
    requestAnimationFrame(() => {
      const el = document.getElementById(`step-${questionId}-${stepIndex}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  };

  const toggleStepDone = (key: string) => {
    setCompletedSteps((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Keyboard navigation for Lightbox
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!lightbox) return;
      if (e.key === 'Escape') setLightbox(null);
      if (e.key === 'ArrowRight') {
        setLightbox((prev) =>
          prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null
        );
      }
      if (e.key === 'ArrowLeft') {
        setLightbox((prev) =>
          prev ? { ...prev, index: (prev.index - 1 + prev.images.length) % prev.images.length } : null
        );
      }
    },
    [lightbox]
  );

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // Search filtering across all questions & steps
  const trimmedQuery = searchQuery.trim().toLowerCase();
  const filteredResults = trimmedQuery
    ? QUESTIONS.flatMap((q) =>
        q.steps
          .map((step, idx) => ({ question: q, step, stepIndex: idx }))
          .filter(({ question, step }) => {
            const inQuestion =
              question.question.toLowerCase().includes(trimmedQuery) ||
              question.intro.toLowerCase().includes(trimmedQuery);
            const inStep =
              step.title.toLowerCase().includes(trimmedQuery) ||
              (step.text && step.text.toLowerCase().includes(trimmedQuery));
            const inImages = step.images?.some(
              (img) =>
                img.title.toLowerCase().includes(trimmedQuery) ||
                img.caption.toLowerCase().includes(trimmedQuery)
            );
            return inQuestion || inStep || inImages;
          })
      )
    : [];

  const totalStepsInActive = activeQuestion.steps.length;
  const completedInActive = activeQuestion.steps.filter(
    (_, idx) => completedSteps[`${activeQuestion.id}-${idx}`]
  ).length;

  return (
    <div className="max-w-[1360px] mx-auto w-full px-4 sm:px-6 lg:px-8 mt-6 pb-14">
      {/* Page Top Header */}
      <div className="bg-neutral-900 border border-neutral-800 rounded-md p-5 sm:p-6 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-neutral-400">
            <span>Central Operations</span>
            <span className="text-neutral-700">/</span>
            <span className="text-neutral-200 font-semibold">Operational Handbook</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight mt-1">
            Duty Guide
          </h1>
          <p className="text-sm text-neutral-400 mt-1">
            Step-by-step setup for uniform, radio comms, CAD sign-on and training bookings.
          </p>
        </div>

        {/* Search Input */}
        <div className="relative w-full md:w-80 shrink-0">
          <svg
            className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 103.5 10.5a7.5 7.5 0 0013.15 6.15z" />
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search /eup, Sepura, Toughbook, Taser..."
            className="w-full pl-9 pr-8 py-2 bg-neutral-950 border border-neutral-800 focus:border-neutral-600 rounded text-xs text-neutral-100 placeholder:text-neutral-500 outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-300 text-xs cursor-pointer"
            >
              &#10005;
            </button>
          )}
        </div>
      </div>

      {/* Main Split Layout */}
      <div className="flex flex-col lg:flex-row items-start gap-6">
        <DutyGuideSidebar
          activeQuestionId={activeQuestion.id}
          activeStepIndex={activeStepIndex}
          onSelect={handleSelectNavigation}
        />

        <div className="flex-1 min-w-0 w-full">
          {trimmedQuery ? (
            /* Search Results View */
            <div className="bg-neutral-900 border border-neutral-800 rounded-md overflow-hidden">
              <div className="px-6 py-4 border-b border-neutral-800 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Search results for &ldquo;{searchQuery.trim()}&rdquo;
                  </h2>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    {filteredResults.length} matching {filteredResults.length === 1 ? 'section' : 'sections'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="px-3 py-1.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-neutral-200 transition-colors cursor-pointer"
                >
                  Back to guide
                </button>
              </div>

              {filteredResults.length === 0 ? (
                <div className="px-6 py-12 text-center">
                  <p className="text-sm text-neutral-300 font-medium">No matching sections found</p>
                  <p className="text-xs text-neutral-500 mt-1">
                    Try searching for &ldquo;EUP&rdquo;, &ldquo;radio&rdquo;, &ldquo;MDT&rdquo;, or &ldquo;Taser&rdquo;.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-neutral-800">
                  {filteredResults.map(({ question, step, stepIndex }) => (
                    <div key={`${question.id}-${stepIndex}`} className="p-6">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <span className="text-xs text-neutral-400">
                          {question.question} &bull; Step {stepIndex + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleSelectNavigation(question.id, stepIndex)}
                          className="text-xs font-semibold text-[#5865F2] hover:underline cursor-pointer"
                        >
                          Jump to section &rarr;
                        </button>
                      </div>
                      <h3 className="text-base font-semibold text-white">{step.title}</h3>
                      {step.text && <p className="text-sm text-neutral-400 mt-1">{step.text}</p>}
                      {step.images && (
                        <StepImageCarousel
                          images={step.images}
                          stepTitle={step.title}
                          onOpenLightbox={(idx) =>
                            setLightbox({ images: step.images!, index: idx, stepTitle: step.title })
                          }
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Active Guide Topic View */
            <div className="bg-neutral-900 border border-neutral-800 rounded-md overflow-hidden">
              {/* Topic Header */}
              <div className="px-6 py-5 border-b border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <span className="text-xs text-neutral-400 block">
                    {activeQuestion.category}
                  </span>
                  <h2 className="text-xl font-bold text-white mt-0.5">
                    {activeQuestion.question}
                  </h2>
                  <p className="text-sm text-neutral-400 mt-1">
                    {activeQuestion.intro}
                  </p>
                </div>

                {/* Subtle Readiness Counter */}
                <div className="shrink-0 bg-neutral-950 border border-neutral-800 rounded px-3.5 py-2 text-right">
                  <span className="block text-[11px] text-neutral-500">Checklist</span>
                  <span className="text-xs font-semibold text-neutral-200">
                    {completedInActive} of {totalStepsInActive} completed
                  </span>
                </div>
              </div>

              {/* Steps List */}
              <ol className="divide-y divide-neutral-800">
                {activeQuestion.steps.map((step: GuideStep, idx: number) => {
                  const stepKey = `${activeQuestion.id}-${idx}`;
                  const isDone = !!completedSteps[stepKey];

                  return (
                    <li
                      key={step.title}
                      id={`step-${activeQuestion.id}-${idx}`}
                      onMouseEnter={() => setActiveStepIndex(idx)}
                      className="p-6 scroll-mt-24 transition-colors"
                    >
                      <div className="flex items-start gap-4">
                        {/* Step Number Indicator */}
                        <span
                          className={`shrink-0 w-7 h-7 rounded flex items-center justify-center text-xs font-bold border transition-colors ${
                            isDone
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                              : 'bg-neutral-800 border-neutral-700 text-neutral-200'
                          }`}
                        >
                          {isDone ? (
                            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          ) : (
                            idx + 1
                          )}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-base font-semibold text-neutral-100">
                              {step.title}
                            </h3>

                            <button
                              type="button"
                              onClick={() => toggleStepDone(stepKey)}
                              className={`px-2.5 py-1 rounded border text-[11px] font-semibold transition-colors cursor-pointer ${
                                isDone
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                  : 'bg-neutral-950 hover:bg-neutral-800 border-neutral-800 text-neutral-400 hover:text-neutral-200'
                              }`}
                            >
                              {isDone ? 'Completed' : 'Mark done'}
                            </button>
                          </div>

                          {step.text && (
                            <p className="text-sm text-neutral-400 mt-1 leading-relaxed">
                              {step.text}
                            </p>
                          )}

                          {step.comingSoon && (
                            <div className="mt-4 border border-dashed border-neutral-700 rounded px-4 py-6 text-center text-xs text-neutral-500">
                              Section coming soon
                            </div>
                          )}

                          {step.link && (
                            <div className="mt-4">
                              <Link
                                href={step.link.href}
                                className="inline-flex items-center gap-2 px-4 py-2 rounded bg-[#5865F2] hover:bg-[#4752C4] text-white text-xs font-semibold transition-colors"
                              >
                                <span>{step.link.label}</span>
                                <span aria-hidden="true">&rarr;</span>
                              </Link>
                            </div>
                          )}

                          {step.images && step.images.length > 0 && (
                            <StepImageCarousel
                              images={step.images}
                              stepTitle={step.title}
                              onOpenLightbox={(imgIdx) =>
                                setLightbox({
                                  images: step.images!,
                                  index: imgIdx,
                                  stepTitle: step.title,
                                })
                              }
                            />
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {/* Footer Topic Switcher */}
              <div className="px-6 py-4 bg-neutral-950/60 border-t border-neutral-800 flex items-center justify-between gap-4">
                <span className="text-xs text-neutral-500">
                  Need another section?
                </span>
                <div className="flex items-center gap-2">
                  {QUESTIONS.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => handleSelectNavigation(q.id, 0)}
                      className={`px-3 py-1.5 rounded text-xs font-semibold border transition-colors cursor-pointer ${
                        q.id === activeQuestion.id
                          ? 'bg-neutral-800 border-neutral-700 text-white'
                          : 'bg-neutral-900 hover:bg-neutral-800 border-neutral-800 text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      {q.question}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen Lightbox Modal */}
      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-neutral-900 border border-neutral-800 rounded-md max-w-5xl w-full overflow-hidden shadow-2xl"
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-neutral-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <span className="text-[11px] text-neutral-400 block">
                  {lightbox.stepTitle} &bull; Screen {lightbox.index + 1} of {lightbox.images.length}
                </span>
                <h3 className="text-sm font-semibold text-white truncate">
                  {lightbox.images[lightbox.index].title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="px-3 py-1.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-neutral-200 cursor-pointer"
              >
                Close (Esc)
              </button>
            </div>

            {/* Large Image View */}
            <div className="bg-white flex items-center justify-center relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={lightbox.images[lightbox.index].src}
                alt={lightbox.images[lightbox.index].title}
                className="max-h-[72vh] w-auto object-contain block"
              />
            </div>

            {/* Modal Footer Controls */}
            <div className="px-5 py-3.5 bg-neutral-900 border-t border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-neutral-300">
                {lightbox.images[lightbox.index].caption}
              </p>

              {lightbox.images.length > 1 && (
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index - 1 + prev.images.length) % prev.images.length,
                            }
                          : null
                      )
                    }
                    className="px-3 py-1.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-semibold text-neutral-200 cursor-pointer"
                  >
                    &larr; Previous
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightbox((prev) =>
                        prev
                          ? {
                              ...prev,
                              index: (prev.index + 1) % prev.images.length,
                            }
                          : null
                      )
                    }
                    className="px-3 py-1.5 rounded bg-[#5865F2] hover:bg-[#4752C4] text-xs font-semibold text-white cursor-pointer"
                  >
                    Next &rarr;
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
