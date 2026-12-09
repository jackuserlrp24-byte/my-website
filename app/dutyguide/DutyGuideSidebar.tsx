import { QUESTIONS } from './guide-data';

export default function DutyGuideSidebar() {
  return (
    <aside className="w-full lg:w-72 shrink-0 lg:sticky lg:top-20">
      <div className="bg-neutral-900/90 border border-neutral-800 backdrop-blur-md shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-[#5865F2]" />
        <nav className="flex flex-col pt-1 pb-2">
          <p className="px-4 pt-3 pb-1 text-[10px] font-mono text-[#5865F2] tracking-widest uppercase">Guides</p>
          {QUESTIONS.map((q) => (
            <a
              key={q.id}
              href={`#${q.id}`}
              className="group flex flex-col leading-tight px-4 py-3 text-neutral-400 hover:text-neutral-100 hover:bg-neutral-800/50 hover:translate-x-1 transition-all duration-200 border-l-2 border-transparent hover:border-[#5865F2]"
            >
              <span className="text-xs font-semibold uppercase tracking-wider">{q.question}</span>
              <span className="text-[10px] font-mono text-neutral-500 normal-case tracking-normal mt-0.5">{q.hint}</span>
            </a>
          ))}
        </nav>
      </div>
    </aside>
  );
}
