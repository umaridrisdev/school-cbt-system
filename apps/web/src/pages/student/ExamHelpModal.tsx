export default function ExamHelpModal({ onClose }: { onClose: () => void }) {
  const steps = [
    {
      num: "1",
      icon: "👆",
      title: "Choose your answer",
      desc: "Tap or click on the card of the option you think is correct (A, B, C, or D). The card will turn green to show it is selected. You can tap it again to unselect it.",
    },
    {
      num: "2",
      icon: "💾",
      title: "Automatic saving",
      desc: "Every answer you select is immediately saved by the server. Look at the top left of the screen: 'All answers saved' means your choice is safely recorded.",
    },
    {
      num: "3",
      icon: "📝",
      title: "Essay questions & Paper Code",
      desc: "If your exam has an essay section, your questions will appear on screen. Write your answers on physical paper and write your 5-character Paper Code at the top of every sheet.",
    },
    {
      num: "4",
      icon: "⏱",
      title: "Watch the countdown timer",
      desc: "The timer at the top shows how many minutes and seconds you have left. If time runs out, all your saved answers will be submitted automatically.",
    },
    {
      num: "5",
      icon: "🏁",
      title: "Submitting your exam",
      desc: "When you finish all questions, tap the 'Finish' or 'Submit exam' button. Check the confirmation screen and tap 'Yes, submit'. Hand your written paper to the supervisor.",
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <span className="text-2xl">🎓</span>
            <h3 className="text-lg font-bold text-slate-800">How to Take Your Exam</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ✕
          </button>
        </div>

        <p className="text-xs text-slate-500">
          Welcome to the CBT system. Follow these 5 simple steps to complete your examination with confidence:
        </p>

        <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
          {steps.map((s) => (
            <div key={s.num} className="flex gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-lg font-bold text-emerald-800">
                {s.icon}
              </div>
              <div className="space-y-0.5">
                <h4 className="text-sm font-bold text-slate-800">
                  Step {s.num}: {s.title}
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">{s.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-slate-100 pt-3 flex justify-end">
          <button
            onClick={onClose}
            className="rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-emerald-800 min-h-[44px]"
          >
            I understand, let's begin
          </button>
        </div>
      </div>
    </div>
  );
}
