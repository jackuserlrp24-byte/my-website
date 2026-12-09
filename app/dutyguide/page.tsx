import { QUESTIONS } from './guide-data';

export const dynamic = 'force-dynamic';

export default function DutyGuidePage() {
  return (
    <div className="space-y-6 pb-10">
      <div className="bg-neutral-900/90 border border-neutral-800 relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#5865F2]" />
        <div className="px-6 py-6">
          <p className="text-[10px] font-mono text-[#5865F2] tracking-widest uppercase">Central Operations</p>
          <h1 className="text-2xl font-semibold tracking-wide text-white mt-1">Duty Guide</h1>
          <p className="text-sm text-neutral-400 mt-1">Pick a question on the left, or scroll down.</p>
        </div>
      </div>

      {QUESTIONS.map((q) => (
        <section key={q.id} id={q.id} className="scroll-mt-24 bg-neutral-900/90 border border-neutral-800 relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1 bg-[#5865F2]" />
          <div className="px-6 pt-6 pb-4 border-b border-neutral-800">
            <h2 className="text-xl font-semibold text-white">{q.question}</h2>
            <p className="text-sm text-neutral-400 mt-1">{q.intro}</p>
          </div>

          <ol className="divide-y divide-neutral-800">
            {q.steps.map((s, i) => (
              <li key={s.title} className="px-6 py-6">
                <div className="flex items-start gap-4">
                  <span className="shrink-0 w-8 h-8 flex items-center justify-center bg-[#5865F2]/15 border border-[#5865F2]/50 text-[#5865F2] text-sm font-mono font-bold">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-semibold text-neutral-100">{s.title}</h3>
                    {s.text && <p className="text-sm text-neutral-400 mt-1">{s.text}</p>}

                    {s.comingSoon && (
                      <div className="mt-3 border border-dashed border-neutral-700 px-4 py-6 text-center text-xs font-mono uppercase tracking-widest text-neutral-500">
                        Coming soon
                      </div>
                    )}

                    {s.link && (
                      <a
                        href={s.link.href}
                        className="inline-block mt-3 px-4 py-2 bg-[#5865F2] hover:bg-[#4752c4] text-white text-xs font-semibold tracking-wider uppercase transition-colors"
                      >
                        {s.link.label}
                      </a>
                    )}

                    {s.images && (
                      <div className="mt-4 grid grid-cols-1 xl:grid-cols-2 gap-4">
                        {s.images.map((img, n) => (
                          <figure key={img.src} className="bg-neutral-950 border border-neutral-800">
                            <a href={img.src} target="_blank" rel="noopener noreferrer" title="Open full size">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={img.src} alt={img.title} loading="lazy" className="w-full h-auto block bg-white" />
                            </a>
                            <figcaption className="px-4 py-3 border-t border-neutral-800">
                              <span className="block text-[10px] font-mono text-[#5865F2] tracking-widest uppercase">Screen {n + 1} of {s.images!.length}</span>
                              <span className="block text-sm font-semibold text-neutral-100">{img.title}</span>
                              <span className="block text-xs text-neutral-400 mt-0.5">{img.caption}</span>
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
