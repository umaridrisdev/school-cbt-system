import { useState } from "react";
import { evaluateCalculation, type CalculatorType } from "@cbt/shared";

export default function CalculatorModal({
  type,
  onClose,
}: {
  type: CalculatorType;
  onClose: () => void;
}) {
  const [expr, setExpr] = useState("");
  const [displayResult, setDisplayResult] = useState<string | null>(null);

  if (type === "NONE") return null;

  const press = (char: string) => {
    setDisplayResult(null);
    setExpr((prev) => prev + char);
  };

  const clearAll = () => {
    setExpr("");
    setDisplayResult(null);
  };

  const backspace = () => {
    setDisplayResult(null);
    setExpr((prev) => prev.slice(0, -1));
  };

  const calculate = () => {
    if (!expr.trim()) return;
    const res = evaluateCalculation(expr);
    if (res.ok) {
      setDisplayResult(res.display);
    } else {
      setDisplayResult(res.error);
    }
  };

  const isScientific = type === "SCIENTIFIC";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-slate-900 p-5 text-white shadow-2xl border border-slate-700">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            {isScientific ? "Scientific Calculator" : "Basic Calculator"}
          </span>
          <button
            onClick={onClose}
            className="rounded-full bg-slate-800 p-1.5 text-slate-400 hover:bg-slate-700 hover:text-white"
            title="Close calculator"
          >
            ✕
          </button>
        </div>

        {/* Screen Display */}
        <div className="mb-4 rounded-xl bg-slate-950 p-4 text-right border border-slate-800">
          <div className="min-h-6 font-mono text-sm text-slate-400 truncate">
            {expr || "0"}
          </div>
          <div className="mt-1 min-h-9 font-mono text-3xl font-bold tracking-tight text-emerald-400 truncate">
            {displayResult !== null ? displayResult : expr ? " " : "0"}
          </div>
        </div>

        {/* Scientific Functions */}
        {isScientific && (
          <div className="mb-2 grid grid-cols-4 gap-1.5 text-xs font-semibold">
            <button type="button" onClick={() => press("sin(")} className="h-10 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">sin</button>
            <button type="button" onClick={() => press("cos(")} className="h-10 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">cos</button>
            <button type="button" onClick={() => press("tan(")} className="h-10 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">tan</button>
            <button type="button" onClick={() => press("^")} className="h-10 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">x^y</button>

            <button type="button" onClick={() => press("log(")} className="h-10 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">log</button>
            <button type="button" onClick={() => press("ln(")} className="h-10 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">ln</button>
            <button type="button" onClick={() => press("(")} className="h-10 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">(</button>
            <button type="button" onClick={() => press(")")} className="h-10 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700">)</button>
          </div>
        )}

        {/* Standard Keypad */}
        <div className="grid grid-cols-4 gap-2 text-base font-semibold">
          <button type="button" onClick={clearAll} className="h-12 rounded-xl bg-red-900/60 text-red-300 hover:bg-red-800 active:scale-95">C</button>
          <button type="button" onClick={backspace} className="h-12 rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 active:scale-95">⌫</button>
          <button type="button" onClick={() => press("%")} className="h-12 rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 active:scale-95">%</button>
          <button type="button" onClick={() => press("/")} className="h-12 rounded-xl bg-amber-600/80 text-white hover:bg-amber-600 active:scale-95">÷</button>

          <button type="button" onClick={() => press("7")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">7</button>
          <button type="button" onClick={() => press("8")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">8</button>
          <button type="button" onClick={() => press("9")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">9</button>
          <button type="button" onClick={() => press("*")} className="h-12 rounded-xl bg-amber-600/80 text-white hover:bg-amber-600 active:scale-95">×</button>

          <button type="button" onClick={() => press("4")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">4</button>
          <button type="button" onClick={() => press("5")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">5</button>
          <button type="button" onClick={() => press("6")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">6</button>
          <button type="button" onClick={() => press("-")} className="h-12 rounded-xl bg-amber-600/80 text-white hover:bg-amber-600 active:scale-95">−</button>

          <button type="button" onClick={() => press("1")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">1</button>
          <button type="button" onClick={() => press("2")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">2</button>
          <button type="button" onClick={() => press("3")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">3</button>
          <button type="button" onClick={() => press("+")} className="h-12 rounded-xl bg-amber-600/80 text-white hover:bg-amber-600 active:scale-95">+</button>

          <button type="button" onClick={() => press("0")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">0</button>
          <button type="button" onClick={() => press(".")} className="h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95">.</button>
          <button type="button" onClick={() => press("sqrt(")} className="h-12 rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 active:scale-95">√</button>
          <button type="button" onClick={calculate} className="h-12 rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 font-bold active:scale-95">=</button>
        </div>

        <button
          onClick={onClose}
          className="mt-4 w-full rounded-xl bg-slate-800 py-2.5 text-xs font-semibold text-slate-400 hover:bg-slate-700 hover:text-white"
        >
          Close Calculator
        </button>
      </div>
    </div>
  );
}
