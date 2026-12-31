import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../../lib/api";
import { btnCls, btnGhost, Card, Field, inputCls, Notice, useAction } from "../../lib/ui";

type Options = {
  subjects: { id: string; name: string }[];
  classes: { id: string; name: string }[];
  pairs: { classId: string; subjectId: string }[] | null;
  terms: { id: string; name: string; isCurrent: boolean }[];
};

type ExamCol = {
  id: string;
  title: string;
  kind: "CA" | "EXAM";
  weightMarks: number;
  totalMarks: number;
  source?: "ONLINE" | "MANUAL";
};

type ScoreSheetData = {
  school: { name: string; motto?: string | null; address?: string | null; logoVersion?: number };
  class: { id: string; name: string };
  subject: { id: string; name: string; code?: string | null };
  term: { id: string; name: string; session: string };
  exams: ExamCol[];
  weightValidation: { valid: boolean; totalWeight: number; warning?: string };
  students: {
    studentId: string;
    username: string;
    fullName: string;
    scores: Record<string, { rawScore: number; maxMarks: number; weightedMarks: number; entered?: boolean }>;
    termTotal: number;
    grade: string;
    remark: string;
    teacherComment: string;
  }[];
};

type FullRecord = {
  school: { name: string; motto?: string | null; address?: string | null; logoVersion?: number };
  class: { id: string; name: string };
  term: { id: string; name: string; session: string };
  student: { id: string; username: string; fullName: string };
  subjects: {
    subject: { id: string; name: string; code: string | null };
    assessments: { id: string; title: string; kind: "CA" | "EXAM"; source: "ONLINE" | "MANUAL"; rawScore: number; maxMarks: number; weightMarks: number; weightedMarks: number; entered: boolean }[];
    comment: string;
    total: number;
    grade: string;
    remark: string;
  }[];
  average: number;
  overallGrade: string;
  overallRemark: string;
};

type PrintView = "full-record" | "class-sheet" | "subject-card";

function SchoolPrintHeader({ school, title, subtitle }: { school: FullRecord["school"]; title: string; subtitle: string }) {
  return <header className="mb-5 border-b-2 border-slate-800 pb-4 text-center">
    <div className="mb-3 flex items-center justify-center gap-4">
      <img src={`/api/branding/logo?v=${school.logoVersion ?? 0}`} alt="" className="h-14 w-14 object-contain" onError={(event) => { event.currentTarget.style.display = "none"; }} />
      <div><h1 className="text-xl font-extrabold uppercase tracking-wide">{school.name}</h1>{school.motto && <p className="text-xs italic">{school.motto}</p>}{school.address && <p className="text-xs">{school.address}</p>}</div>
    </div>
    <h2 className="text-lg font-bold uppercase tracking-wider">{title}</h2>
    <p className="mt-1 text-sm font-semibold">{subtitle}</p>
  </header>;
}

function FullRecordPrintView({ record }: { record: FullRecord }) {
  return <article className="full-record-print mx-auto max-w-4xl bg-white text-slate-900">
    <SchoolPrintHeader school={record.school} title="Complete Student Academic Record" subtitle={`${record.term.session} · ${record.term.name}`} />
    <div className="mb-5 grid grid-cols-2 gap-x-8 gap-y-2 border border-slate-400 p-3 text-sm"><p><b>Student:</b> {record.student.fullName}</p><p><b>Admission No.:</b> {record.student.username}</p><p><b>Class:</b> {record.class.name}</p><p><b>Subjects recorded:</b> {record.subjects.length}</p></div>
    {record.subjects.length === 0 ? <p>No published assessments or offline CA records were found for this student in this term.</p> : record.subjects.map((subject) => <section key={subject.subject.id} className="mb-5 break-inside-avoid">
      <div className="flex items-center justify-between border border-slate-500 bg-slate-100 px-3 py-2"><h3 className="font-bold">{subject.subject.name}{subject.subject.code ? ` · ${subject.subject.code}` : ""}</h3><span className="text-sm font-semibold">{subject.total} / 100 · {subject.grade} · {subject.remark}</span></div>
      <table className="w-full border-collapse text-xs"><thead><tr className="bg-slate-50"><th className="border border-slate-400 p-2 text-left">Assessment</th><th className="border border-slate-400 p-2">Type</th><th className="border border-slate-400 p-2">Score</th><th className="border border-slate-400 p-2">Weight</th><th className="border border-slate-400 p-2">Contribution</th></tr></thead><tbody>{subject.assessments.map((assessment) => <tr key={assessment.id}><td className="border border-slate-400 p-2">{assessment.title}</td><td className="border border-slate-400 p-2 text-center">{assessment.source === "MANUAL" ? "Offline CA" : assessment.kind}</td><td className="border border-slate-400 p-2 text-center">{assessment.entered ? `${assessment.rawScore} / ${assessment.maxMarks}` : `Not recorded / ${assessment.maxMarks}`}</td><td className="border border-slate-400 p-2 text-center">{assessment.weightMarks}%</td><td className="border border-slate-400 p-2 text-center">{assessment.weightedMarks}</td></tr>)}</tbody></table>
      {subject.comment && <p className="border border-t-0 border-slate-400 p-2 text-xs"><b>Teacher comment:</b> {subject.comment}</p>}
    </section>)}
    {record.subjects.length > 0 && <div className="mt-5 grid grid-cols-3 gap-3 border-2 border-slate-700 bg-slate-50 p-3 text-center"><div><p className="text-[10px] uppercase">Overall average</p><p className="text-lg font-bold">{record.average}%</p></div><div><p className="text-[10px] uppercase">Overall grade</p><p className="text-lg font-bold">{record.overallGrade}</p></div><div><p className="text-[10px] uppercase">Overall remark</p><p className="font-semibold">{record.overallRemark}</p></div></div>}
    <div className="mt-12 grid grid-cols-2 gap-20 text-center text-xs"><p className="border-t border-slate-600 pt-2">Class teacher’s signature and date</p><p className="border-t border-slate-600 pt-2">Principal’s signature and date</p></div>
    <p className="mt-5 text-right text-[10px] text-slate-500">Generated {new Date().toLocaleDateString()}</p>
  </article>;
}

function ClassMarkSheetPrintView({ data }: { data: ScoreSheetData }) {
  return <article className="class-mark-sheet bg-white text-slate-900">
    <SchoolPrintHeader school={data.school} title="Class Assessment Mark Sheet" subtitle={`${data.class.name} · ${data.subject.name} · ${data.term.session} · ${data.term.name}`} />
    <div className="mb-3 grid grid-cols-3 gap-3 border border-slate-400 p-2 text-xs"><p><b>Class:</b> {data.class.name}</p><p><b>Subject:</b> {data.subject.name}</p><p><b>Session / term:</b> {data.term.session} / {data.term.name}</p></div>
    {!data.weightValidation.valid && <p className="mb-2 border border-amber-500 p-2 text-xs"><b>Weight check:</b> {data.weightValidation.warning} Configured total: {data.weightValidation.totalWeight}%.</p>}
    <table className="w-full border-collapse text-[9px]"><thead><tr className="bg-slate-100"><th className="border border-slate-500 p-1">No.</th><th className="min-w-24 border border-slate-500 p-1 text-left">Admission No.</th><th className="min-w-36 border border-slate-500 p-1 text-left">Student name</th>{data.exams.map((exam) => <th key={exam.id} className="min-w-20 border border-slate-500 p-1 text-center"><div>{exam.title}</div><div className="font-normal">{exam.source === "MANUAL" ? "Offline CA" : exam.kind} · Max {exam.totalMarks}</div><div className="font-normal">Weight {exam.weightMarks}%</div></th>)}<th className="min-w-14 border border-slate-500 p-1">Term total</th><th className="min-w-12 border border-slate-500 p-1">Grade</th><th className="min-w-28 border border-slate-500 p-1 text-left">Staff comment</th></tr></thead>
      <tbody>{data.students.map((student, index) => <tr key={student.studentId} className="break-inside-avoid"><td className="border border-slate-400 p-1 text-center">{index + 1}</td><td className="border border-slate-400 p-1 font-mono">{student.username}</td><td className="border border-slate-400 p-1">{student.fullName}</td>{data.exams.map((exam) => { const score = student.scores[exam.id]; const value = exam.source === "MANUAL" ? (score?.entered ? `${score.rawScore}/${score.maxMarks}` : "____________") : (score?.entered ? `${score.rawScore}/${score.maxMarks}` : "—"); return <td key={exam.id} className="border border-slate-400 p-1 text-center">{value}</td>; })}<td className="border border-slate-400 p-1 text-center font-semibold">{student.termTotal}</td><td className="border border-slate-400 p-1 text-center">{student.grade}</td><td className="border border-slate-400 p-1">{student.teacherComment}</td></tr>)}</tbody>
    </table>
    {data.students.length === 0 && <p className="border border-t-0 border-slate-500 p-3 text-center text-sm">No enrolled students found for this class and term.</p>}
    <div className="mt-3 grid grid-cols-2 gap-10 text-xs"><p>Offline CA marks may be uploaded later: select that CA, download its score template, fill the <b>username,score</b> columns, then import the CSV.</p><p className="text-right">Prepared by: ____________________ &nbsp; Date: __________</p></div>
    <div className="mt-8 grid grid-cols-2 gap-20 text-center text-xs"><p className="border-t border-slate-600 pt-2">Subject teacher’s signature</p><p className="border-t border-slate-600 pt-2">HOD / administrator’s verification</p></div>
  </article>;
}

export default function TermScoreSheetTab() {
  const [opts, setOpts] = useState<Options | null>(null);
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [termId, setTermId] = useState("");
  const [data, setData] = useState<ScoreSheetData | null>(null);
  const [manualTitle, setManualTitle] = useState("");
  const [manualMaxMarks, setManualMaxMarks] = useState("");
  const [manualWeightMarks, setManualWeightMarks] = useState("");
  const [draftScores, setDraftScores] = useState<Record<string, string>>({});
  const [importAssessmentId, setImportAssessmentId] = useState("");
  const [importMessage, setImportMessage] = useState("");
  const [scoreSaveMessage, setScoreSaveMessage] = useState("");
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [selectedCardStudentId, setSelectedCardStudentId] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [cardSearch, setCardSearch] = useState("");
  const [recordClassId, setRecordClassId] = useState("");
  const [recordTermId, setRecordTermId] = useState("");
  const [recordStudents, setRecordStudents] = useState<{ id: string; username: string; fullName: string }[]>([]);
  const [recordStudentId, setRecordStudentId] = useState("");
  const [recordSearch, setRecordSearch] = useState("");
  const [fullRecord, setFullRecord] = useState<FullRecord | null>(null);
  const [printView, setPrintView] = useState<PrintView | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    api<Options>("/teaching/options").then((res) => {
      setOpts(res);
      const cur = res.terms.find((t) => t.isCurrent);
      if (cur) { setTermId(cur.id); setRecordTermId(cur.id); }
    });
  }, []);

  useEffect(() => {
    setRecordStudents([]); setRecordStudentId(""); setFullRecord(null);
    if (!recordClassId || !recordTermId) return;
    api<{ students: { id: string; username: string; fullName: string }[] }>(`/teaching/student-term-record?classId=${recordClassId}&termId=${recordTermId}`)
      .then((result) => setRecordStudents(result.students))
      .catch(() => setRecordStudents([]));
  }, [recordClassId, recordTermId]);

  useEffect(() => {
    if (!printView) return;
    const finishPrint = () => {
      delete document.body.dataset.printView;
      setPrintView(null);
    };
    window.addEventListener("afterprint", finishPrint);
    return () => window.removeEventListener("afterprint", finishPrint);
  }, [printView]);

  const fetchSheet = () => api<ScoreSheetData>(`/teaching/score-sheet?classId=${classId}&subjectId=${subjectId}&termId=${termId}`);
  const loadSheet = () => {
    if (!classId || !subjectId || !termId) return;
    run(fetchSheet).then((res) => { if (res) setData(res); });
  };

  const createManualAssessment = async () => {
    const res = await run(() => api("/teaching/manual-assessments", "POST", {
      title: manualTitle,
      classId,
      subjectId,
      termId,
      maxMarks: Number(manualMaxMarks),
      weightMarks: Number(manualWeightMarks),
    }));
    if (res) {
      setManualTitle(""); setManualMaxMarks(""); setManualWeightMarks("");
      loadSheet();
    }
  };

  const saveManualScores = async () => {
    if (!data) return;
    setScoreSaveMessage("");
    const manual = new Map(data.exams.filter((exam) => exam.source === "MANUAL").map((exam) => [exam.id, exam]));
    const grouped = new Map<string, { studentId: string; score: number }[]>();
    for (const [key, value] of Object.entries(draftScores)) {
      if (value.trim() === "") continue;
      const [assessmentId, studentId] = key.split(":");
      const assessment = manual.get(assessmentId);
      const score = Number(value);
      if (!assessment || !Number.isFinite(score) || score < 0 || score > assessment.totalMarks) {
        setScoreSaveMessage(`Enter a mark from 0 to ${assessment?.totalMarks ?? "the assessment maximum"}.`);
        return;
      }
      grouped.set(assessmentId, [...(grouped.get(assessmentId) || []), { studentId, score }]);
    }
    if (grouped.size === 0) return;
    const res = await run(async () => {
      await Promise.all([...grouped].map(([assessmentId, scores]) => api(`/teaching/manual-assessments/${assessmentId}/scores`, "PUT", { scores })));
      return fetchSheet();
    });
    if (res) { setData(res); setDraftScores({}); setScoreSaveMessage("Marks saved."); }
  };

  const saveComment = async (studentId: string) => {
    if (!data) return;
    const comment = commentDrafts[studentId] ?? data.students.find((student) => student.studentId === studentId)?.teacherComment ?? "";
    const saved = await run(() => api("/teaching/score-sheet/comment", "PUT", { studentId, classId, subjectId, termId, comment }));
    if (saved) {
      setData((current) => current ? { ...current, students: current.students.map((student) => student.studentId === studentId ? { ...student, teacherComment: comment.trim() } : student) } : current);
      setCommentDrafts((current) => { const next = { ...current }; delete next[studentId]; return next; });
    }
  };

  const importManualScores = async (file: File) => {
    if (!importAssessmentId) return;
    setImportMessage("");
    const res = await run(async () => {
      const result = await api<{ saved: number; skipped: { row: number; reason: string }[] }>(
        `/teaching/manual-assessments/${importAssessmentId}/import`, "POST", { csv: await file.text() },
      );
      return { result, sheet: await fetchSheet() };
    });
    if (res) {
      setData(res.sheet);
      setImportMessage(`Saved ${res.result.saved} score(s). Skipped ${res.result.skipped.length}${res.result.skipped.length ? `: ${res.result.skipped.map((item) => `row ${item.row} (${item.reason})`).join(", ")}` : "."}`);
    }
  };

  const downloadScoreTemplate = () => {
    if (!data || !importAssessmentId) return;
    const assessment = data.exams.find((exam) => exam.id === importAssessmentId);
    const escapeCsv = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const csv = ["username,score", ...data.students.map((student) => `${escapeCsv(student.username)},`)].join("\r\n");
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `manual-ca-scores-${data.class.name}-${data.subject.name}-${assessment?.title || "assessment"}.csv`.replace(/[^a-zA-Z0-9_.-]/g, "_");
    link.click();
    URL.revokeObjectURL(url);
  };

  const allowedClasses = opts ? opts.classes.filter((c) => !opts.pairs || !subjectId || opts.pairs.some((p) => p.classId === c.id && p.subjectId === subjectId)) : [];
  const filteredStudents = data?.students.filter((student) => `${student.fullName} ${student.username}`.toLocaleLowerCase().includes(studentSearch.trim().toLocaleLowerCase())) ?? [];
  const cardCandidates = data?.students.filter((student) => `${student.fullName} ${student.username}`.toLocaleLowerCase().includes(cardSearch.trim().toLocaleLowerCase())) ?? [];
  const recordCandidates = recordStudents.filter((student) => `${student.fullName} ${student.username}`.toLocaleLowerCase().includes(recordSearch.trim().toLocaleLowerCase()));
  const loadFullRecord = async () => {
    if (!recordClassId || !recordTermId || !recordStudentId) return;
    const result = await run(() => api<FullRecord>(`/teaching/student-term-record?classId=${recordClassId}&termId=${recordTermId}&studentId=${recordStudentId}`));
    if (result) setFullRecord(result);
  };
  const printDocument = (view: PrintView) => {
    document.body.dataset.printView = view;
    setPrintView(view);
    requestAnimationFrame(() => window.print());
  };

  const printLayer = printView && (
    <div className={`print-layer ${printView}`}>
      {printView === "full-record" && fullRecord && <FullRecordPrintView record={fullRecord} />}
      {printView === "class-sheet" && data && <ClassMarkSheetPrintView data={data} />}
      {printView === "subject-card" && data && selectedCardStudentId && (() => {
        const student = data.students.find((row) => row.studentId === selectedCardStudentId);
        return student ? <div className="subject-card-print mx-auto max-w-3xl bg-white p-4 text-slate-900"><SchoolPrintHeader school={data.school} title="Student Subject Result" subtitle={`${data.term.session} · ${data.term.name}`} /><div className="mb-5 grid grid-cols-2 gap-2 border border-slate-400 p-3 text-sm"><p><b>Student:</b> {student.fullName}</p><p><b>Admission No.:</b> {student.username}</p><p><b>Class:</b> {data.class.name}</p><p><b>Subject:</b> {data.subject.name}</p></div><table className="w-full border-collapse text-sm"><thead><tr><th className="border border-slate-400 p-2 text-left">Assessment</th><th className="border border-slate-400 p-2">Score</th><th className="border border-slate-400 p-2">Weight</th><th className="border border-slate-400 p-2">Contribution</th></tr></thead><tbody>{data.exams.map((exam) => { const score = student.scores[exam.id]; return <tr key={exam.id}><td className="border border-slate-400 p-2">{exam.title}</td><td className="border border-slate-400 p-2 text-center">{score ? `${score.rawScore} / ${score.maxMarks}` : `0 / ${exam.totalMarks}`}</td><td className="border border-slate-400 p-2 text-center">{exam.weightMarks}%</td><td className="border border-slate-400 p-2 text-center">{score?.weightedMarks ?? 0}</td></tr>; })}<tr className="font-bold"><td colSpan={3} className="border border-slate-400 p-2 text-right">Term total</td><td className="border border-slate-400 p-2 text-center">{student.termTotal} / 100</td></tr></tbody></table><div className="mt-4 grid grid-cols-2 gap-3 border border-slate-400 p-3"><p><b>Grade:</b> {student.grade}</p><p><b>Remark:</b> {student.remark}</p><p className="col-span-2"><b>Teacher’s comment:</b> {student.teacherComment || "No comment entered."}</p></div><div className="mt-14 grid grid-cols-2 gap-16 text-center text-xs"><p className="border-t border-slate-600 pt-2">Subject teacher’s signature and date</p><p className="border-t border-slate-600 pt-2">Principal’s signature and date</p></div></div> : null;
      })()}
    </div>
  );

  return (
    <div className="space-y-5">
      <style>{`@media print {
        @page { size: A4 portrait; margin: 12mm; }
        @page landscape { size: A4 landscape; margin: 8mm; }
        body[data-print-view] > :not(.print-layer) { display: none !important; }
        body[data-print-view] > .print-layer { display: block !important; }
        .print-layer { display: none; color: #111827; font-family: Arial, sans-serif; }
        body[data-print-view="class-sheet"] .class-mark-sheet { page: landscape; }
        .full-record-print, .class-mark-sheet, .subject-card-print { width: 100%; }
        .class-mark-sheet { font-size: 9pt; }
        .class-mark-sheet thead { display: table-header-group; }
        .class-mark-sheet tr { break-inside: avoid; }
        body[data-print-view] { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
      }`}</style>
      {printLayer && createPortal(printLayer, document.body)}
      <Card title="Term Score Sheet (CA + Exam)">
        <p className="mb-4 text-xs text-slate-500">
          View, enter, and export CA and exam scores for a class and subject. Scores are combined using each assessment’s term weight and the school grading scale.
        </p>

        <div className="grid gap-3 sm:grid-cols-4 items-end">
          <Field label="Subject">
            <select
              className={inputCls}
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setClassId("");
                setData(null);
                setDraftScores({}); setImportAssessmentId(""); setImportMessage("");
              }}
            >
              <option value="">Select subject…</option>
              {opts?.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Class">
            <select
              className={inputCls}
              value={classId}
              disabled={!subjectId}
              onChange={(e) => {
                setClassId(e.target.value);
                setData(null);
                setDraftScores({}); setImportAssessmentId(""); setImportMessage("");
              }}
            >
              <option value="">Select class…</option>
              {allowedClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Term">
            <select
              className={inputCls}
              value={termId}
              onChange={(e) => {
                setTermId(e.target.value);
                setData(null);
                setDraftScores({}); setImportAssessmentId(""); setImportMessage("");
              }}
            >
              <option value="">Select term…</option>
              {opts?.terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>

          <div>
            <button
              className={`${btnCls} w-full`}
              disabled={busy || !classId || !subjectId || !termId}
              onClick={loadSheet}
            >
              Generate Score Sheet
            </button>
          </div>
        </div>
        {classId && subjectId && termId && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <p className="mb-2 text-sm font-semibold text-slate-800">Add CA scores for an assessment held manually</p>
            <div className="grid gap-2 sm:grid-cols-4 sm:items-end">
              <Field label="Assessment title"><input className={inputCls} value={manualTitle} onChange={(e) => setManualTitle(e.target.value)} placeholder="e.g. First CA (paper)" /></Field>
              <Field label="Maximum mark"><input className={inputCls} type="number" min="0.01" step="0.01" value={manualMaxMarks} onChange={(e) => setManualMaxMarks(e.target.value)} /></Field>
              <Field label="Term weight (%)"><input className={inputCls} type="number" min="1" max="100" step="1" value={manualWeightMarks} onChange={(e) => setManualWeightMarks(e.target.value)} /></Field>
              <button className={btnCls} disabled={busy || manualTitle.trim().length < 2 || Number(manualMaxMarks) <= 0 || Number(manualWeightMarks) < 1} onClick={createManualAssessment}>Add offline CA</button>
            </div>
            <p className="mt-2 text-xs text-slate-600">The weight is the percentage this CA contributes to the term total. Include it with the online assessment weights so all assessment weights total 100%.</p>
          </div>
        )}
      </Card>

      <Card title="Full student academic record">
        <p className="mb-4 text-xs text-slate-600">Find a student by class and term to view every available CA and examination result across the student’s subjects.</p>
        <div className="grid items-end gap-3 sm:grid-cols-4">
          <Field label="Class">
            <select className={inputCls} value={recordClassId} onChange={(event) => setRecordClassId(event.target.value)}>
              <option value="">Select class…</option>
              {opts?.classes.filter((klass) => !opts.pairs || opts.pairs.some((pair) => pair.classId === klass.id)).map((klass) => <option key={klass.id} value={klass.id}>{klass.name}</option>)}
            </select>
          </Field>
          <Field label="Term">
            <select className={inputCls} value={recordTermId} onChange={(event) => setRecordTermId(event.target.value)}>
              <option value="">Select term…</option>
              {opts?.terms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
            </select>
          </Field>
          <Field label="Search student by name or reg. no.">
            <input className={inputCls} value={recordSearch} onChange={(event) => setRecordSearch(event.target.value)} placeholder="Type a name or admission number" disabled={!recordClassId || !recordTermId} />
          </Field>
          <div className="flex gap-2">
            <Field label="Student">
              <select className={inputCls} value={recordStudentId} onChange={(event) => { setRecordStudentId(event.target.value); setFullRecord(null); }} disabled={!recordClassId || !recordTermId}>
                <option value="">Choose ({recordCandidates.length})</option>
                {recordCandidates.map((student) => <option key={student.id} value={student.id}>{student.fullName} ({student.username})</option>)}
              </select>
            </Field>
            <button className={`${btnCls} self-end whitespace-nowrap`} disabled={busy || !recordStudentId} onClick={loadFullRecord}>View full record</button>
          </div>
        </div>
        {recordClassId && recordTermId && recordStudents.length === 0 && <p className="mt-3 text-xs text-slate-500">No enrolled students are available for this class and term.</p>}
      </Card>

      {error && <Notice kind="error">{error}</Notice>}

      {fullRecord && (
        <Card title={<div className="flex flex-wrap items-center justify-between gap-2"><span>Complete student result · {fullRecord.student.fullName}</span><button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 print:hidden" onClick={() => printDocument("full-record")}>Print full result</button></div>}>
          <section className="full-student-record">
            <header className="mb-6 border-b-2 border-slate-800 pb-5 text-center">
              <div className="mb-3 flex items-center justify-center gap-4"><img src={`/api/branding/logo?v=${fullRecord.school.logoVersion ?? 0}`} alt="" className="h-16 w-16 object-contain" onError={(event) => { event.currentTarget.style.display = "none"; }} /><div><h2 className="text-2xl font-extrabold uppercase tracking-wide">{fullRecord.school.name}</h2>{fullRecord.school.motto && <p className="mt-1 text-sm italic">{fullRecord.school.motto}</p>}{fullRecord.school.address && <p className="mt-1 text-xs">{fullRecord.school.address}</p>}</div></div>
              <h3 className="mt-3 inline-block border-y border-slate-500 px-8 py-2 text-xl font-bold uppercase tracking-widest">Complete Student Result</h3><p className="mt-2 font-semibold">{fullRecord.term.session} · {fullRecord.term.name}</p>
            </header>
            <div className="mb-5 grid grid-cols-2 gap-3 rounded-lg border border-slate-300 p-4 text-sm"><p><b>Student:</b> {fullRecord.student.fullName}</p><p><b>Admission number:</b> {fullRecord.student.username}</p><p><b>Class:</b> {fullRecord.class.name}</p><p><b>Subjects with results:</b> {fullRecord.subjects.length}</p></div>
            {fullRecord.subjects.length === 0 ? <p className="rounded border border-amber-300 bg-amber-50 p-4 text-sm">No published or closed exams, and no offline CA records, were found for this student in this term.</p> : fullRecord.subjects.map((subject) => (
              <section key={subject.subject.id} className="mb-5 break-inside-avoid">
                <div className="flex items-center justify-between border border-slate-400 bg-slate-100 px-3 py-2"><h4 className="font-bold">{subject.subject.name}{subject.subject.code ? ` · ${subject.subject.code}` : ""}</h4><span className="text-sm font-semibold">{subject.total} / 100 · {subject.grade} ({subject.remark})</span></div>
                <table className="w-full border-collapse text-sm"><thead><tr><th className="border border-slate-300 p-2 text-left">Assessment</th><th className="border border-slate-300 p-2">Type</th><th className="border border-slate-300 p-2">Score</th><th className="border border-slate-300 p-2">Weight</th><th className="border border-slate-300 p-2">Contribution</th></tr></thead><tbody>{subject.assessments.map((assessment) => <tr key={assessment.id}><td className="border border-slate-300 p-2">{assessment.title}</td><td className="border border-slate-300 p-2 text-center">{assessment.source === "MANUAL" ? "Offline CA" : assessment.kind}</td><td className="border border-slate-300 p-2 text-center">{assessment.entered ? `${assessment.rawScore} / ${assessment.maxMarks}` : `Not recorded / ${assessment.maxMarks}`}</td><td className="border border-slate-300 p-2 text-center">{assessment.weightMarks}%</td><td className="border border-slate-300 p-2 text-center">{assessment.weightedMarks}</td></tr>)}</tbody></table>
                {subject.comment && <p className="border border-t-0 border-slate-300 p-2 text-sm"><b>Teacher comment:</b> {subject.comment}</p>}
              </section>
            ))}
            {fullRecord.subjects.length > 0 && <div className="mt-6 grid grid-cols-3 gap-3 rounded-lg border-2 border-slate-700 bg-slate-50 p-4 text-center"><div><p className="text-xs uppercase">Overall average</p><p className="text-xl font-bold">{fullRecord.average}%</p></div><div><p className="text-xs uppercase">Overall grade</p><p className="text-xl font-bold">{fullRecord.overallGrade}</p></div><div><p className="text-xs uppercase">Overall remark</p><p className="font-semibold">{fullRecord.overallRemark}</p></div></div>}
            <div className="mt-16 grid grid-cols-2 gap-16 text-center text-sm"><p className="border-t border-slate-500 pt-2">Class teacher’s signature</p><p className="border-t border-slate-500 pt-2">Principal’s signature</p></div><p className="mt-8 text-right text-xs text-slate-500">Printed {new Date().toLocaleDateString()}</p>
          </section>
        </Card>
      )}

      {data && (
        <>
        <Card
          title={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-bold text-slate-800">{data.class.name} · {data.subject.name}</span>
                <span className="ml-2 text-xs text-slate-500 font-normal">({data.term.session} · {data.term.name})</span>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <Field label="Find student for result card">
                  <div className="flex gap-1">
                    <input className={`${inputCls} w-40`} aria-label="Search students for result card" placeholder="Name or reg. no." value={cardSearch} onChange={(e) => setCardSearch(e.target.value)} />
                    <select className={`${inputCls} max-w-48`} aria-label="Choose student report card" value={selectedCardStudentId} onChange={(e) => setSelectedCardStudentId(e.target.value)}>
                      <option value="">Choose ({cardCandidates.length})</option>
                      {cardCandidates.map((student) => <option key={student.studentId} value={student.studentId}>{student.fullName} ({student.username})</option>)}
                    </select>
                  </div>
                </Field>
                <button disabled={!selectedCardStudentId} onClick={() => printDocument("subject-card")} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-50">Print Student Card</button>
                <a
                  href={`/api/teaching/score-sheet/csv?classId=${classId}&subjectId=${subjectId}&termId=${termId}`}
                  download
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Download CSV (Excel)
                </a>
                <button
                  onClick={() => printDocument("class-sheet")}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Print Class Mark Sheet
                </button>
              </div>
            </div>
          }
        >
          {/* Weight validation warning if total != 100 */}
          {!data.weightValidation.valid && (
            <div className="mb-4 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 print:hidden">
              <span className="font-bold">Notice:</span> {data.weightValidation.warning} Current configured weights total: <strong>{data.weightValidation.totalWeight}%</strong>.
            </div>
          )}

          {data.exams.length === 0 ? (
            <p className="py-4 text-center text-sm text-slate-500">
              No published CA or examinations found for this class, subject and term.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <div className="mb-3 flex items-end justify-between gap-3 print:hidden">
                <Field label={`Find student in ${data.class.name}`}>
                  <input className={`${inputCls} w-full sm:w-80`} aria-label="Search class roster" placeholder="Type student name or registration number" value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} />
                </Field>
                <p className="text-xs text-slate-500">Showing {filteredStudents.length} of {data.students.length} students</p>
              </div>
              {data.exams.some((exam) => exam.source === "MANUAL") && (
                <div className="mb-3 flex flex-wrap items-end gap-3 print:hidden">
                  <Field label="Import score CSV for">
                    <select className={inputCls} value={importAssessmentId} onChange={(e) => setImportAssessmentId(e.target.value)}>
                      <option value="">Select offline CA…</option>
                      {data.exams.filter((exam) => exam.source === "MANUAL").map((exam) => <option key={exam.id} value={exam.id}>{exam.title}</option>)}
                    </select>
                  </Field>
                  <Field label="CSV (username,score)">
                    <input type="file" accept=".csv,text/csv" disabled={busy || !importAssessmentId} className="block w-full text-sm" onChange={(e) => { const file = e.target.files?.[0]; if (file) importManualScores(file); e.target.value = ""; }} />
                  </Field>
                  <button type="button" className={btnGhost} disabled={!importAssessmentId} onClick={downloadScoreTemplate}>Download score template</button>
                  {Object.keys(draftScores).length > 0 && <button className={btnCls} disabled={busy} onClick={saveManualScores}>Save entered marks</button>}
                  {importMessage && <span className="text-xs text-emerald-800">{importMessage}</span>}
                  {scoreSaveMessage && <span className="text-xs text-emerald-800">{scoreSaveMessage}</span>}
                </div>
              )}
              {data.exams.some((exam) => exam.source === "MANUAL") && <p className="mb-3 text-xs text-slate-500 print:hidden">Paper workflow: print the class mark sheet. To upload handwritten offline CA marks later, select that CA above, download its CSV template, fill in <b>username</b> and <b>score</b>, then upload the CSV.</p>}
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-2 px-3">#</th>
                    <th className="py-2 px-3">Reg No</th>
                    <th className="py-2 px-3">Student Name</th>
                    {data.exams.map((ex) => (
                      <th key={ex.id} className="py-2 px-3 text-center border-l border-slate-200">
                        <div>{ex.title}</div>
                        <div className="text-[10px] font-normal text-slate-500">
                          <span className={`rounded px-1 text-[9px] font-bold ${ex.kind === "CA" ? "bg-amber-100 text-amber-800" : "bg-purple-100 text-purple-800"}`}>
                            {ex.source === "MANUAL" ? "OFFLINE CA" : ex.kind}
                          </span>{" "}
                          ({ex.weightMarks}%)
                        </div>
                      </th>
                    ))}
                    <th className="py-2 px-3 text-center border-l border-slate-200 bg-slate-100 font-bold">
                      Total (100%)
                    </th>
                    <th className="py-2 px-3 text-center">Grade</th>
                    <th className="py-2 px-3">Remark</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((st, i) => (
                    <tr key={st.studentId} className={`hover:bg-slate-50 ${selectedCardStudentId && selectedCardStudentId !== st.studentId ? "print:hidden" : ""}`}>
                      <td className="py-2 px-3 text-slate-400 text-xs">{i + 1}</td>
                      <td className="py-2 px-3 font-mono text-xs font-medium text-slate-600">{st.username}</td>
                      <td className="py-2 px-3 font-semibold text-slate-800">{st.fullName}</td>
                      {data.exams.map((ex) => {
                        const s = st.scores[ex.id];
                        return (
                          <td key={ex.id} className="py-2 px-3 text-center border-l border-slate-200">
                            {ex.source === "MANUAL" ? (
                              <input
                                aria-label={`${st.fullName} ${ex.title} mark`}
                                className={`${inputCls} mx-auto max-w-24 text-center print:hidden`}
                                type="number" min="0" max={ex.totalMarks} step="0.01"
                                placeholder="—"
                                value={draftScores[`${ex.id}:${st.studentId}`] ?? (s?.entered ? String(s.rawScore) : "")}
                                onChange={(e) => setDraftScores((current) => ({ ...current, [`${ex.id}:${st.studentId}`]: e.target.value }))}
                              />
                            ) : <span className="font-semibold text-slate-800">{s ? s.weightedMarks : 0}</span>}
                            <span className="text-[10px] text-slate-400 block">
                              {ex.source === "MANUAL"
                                ? (s?.entered ? `${s.rawScore}/${s.maxMarks} · ${s.weightedMarks} weighted` : `No mark entered · max ${ex.totalMarks}`)
                                : `(${s ? `${s.rawScore}/${s.maxMarks}` : `0/${ex.totalMarks}`})`}
                            </span>
                          </td>
                        );
                      })}
                      <td className="py-2 px-3 text-center border-l border-slate-200 bg-slate-50 font-bold text-slate-900">
                        {st.termTotal}
                      </td>
                      <td className="py-2 px-3 text-center font-bold text-emerald-800">{st.grade}</td>
                      <td className="py-2 px-3 text-xs text-slate-600">
                        <div>{st.remark}</div>
                        <textarea aria-label={`${st.fullName} teacher comment`} className={`${inputCls} mt-1 min-w-48 print:hidden`} rows={2} maxLength={1000} placeholder="Staff comment" value={commentDrafts[st.studentId] ?? st.teacherComment} onChange={(event) => setCommentDrafts((current) => ({ ...current, [st.studentId]: event.target.value }))} />
                        <button type="button" className="mt-1 text-xs font-semibold text-blue-700 hover:underline print:hidden" disabled={busy} onClick={() => saveComment(st.studentId)}>Save comment</button>
                        {st.teacherComment && <div className="mt-1 max-w-xs whitespace-pre-wrap text-xs">{st.teacherComment}</div>}
                      </td>
                    </tr>
                  ))}
                  {filteredStudents.length === 0 && (
                    <tr>
                      <td colSpan={data.exams.length + 6} className="py-4 text-center text-slate-500">
                        {data.students.length === 0 ? "No enrolled students in this class for the current academic session." : "No students match that search."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          {selectedCardStudentId && (() => {
            const student = data.students.find((entry) => entry.studentId === selectedCardStudentId);
            if (!student) return null;
            return <section className="student-report-card mt-8 hidden border-t-2 border-slate-800 pt-6 print:block">
              <header className="mb-7 border-b-2 border-slate-800 pb-5 text-center">
                <div className="mb-3 flex items-center justify-center gap-4">
                  <img src={`/api/branding/logo?v=${data.school.logoVersion ?? 0}`} alt="" className="h-16 w-16 object-contain" onError={(event) => { event.currentTarget.style.display = "none"; }} />
                  <div><h2 className="text-2xl font-extrabold uppercase tracking-wide">{data.school.name}</h2>{data.school.motto && <p className="mt-1 text-sm italic">{data.school.motto}</p>}{data.school.address && <p className="mt-1 text-xs">{data.school.address}</p>}</div>
                </div>
                <h3 className="mt-4 inline-block border-y border-slate-500 px-8 py-2 text-xl font-bold uppercase tracking-widest">Student Result Card</h3>
                <p className="mt-2 font-semibold">{data.term.session} · {data.term.name}</p>
              </header>
              <div className="mb-6 grid grid-cols-2 gap-x-8 gap-y-3 rounded-lg border border-slate-300 p-4 text-sm">
                <p><b>Student name:</b> {student.fullName}</p><p><b>Admission number:</b> {student.username}</p><p><b>Class:</b> {data.class.name}</p><p><b>Subject:</b> {data.subject.name}{data.subject.code ? ` (${data.subject.code})` : ""}</p>
              </div>
              <table className="w-full border-collapse text-sm"><thead><tr className="bg-slate-100"><th className="border border-slate-400 p-3 text-left">Assessment</th><th className="border border-slate-400 p-3">Score</th><th className="border border-slate-400 p-3">Weight</th><th className="border border-slate-400 p-3">Contribution</th></tr></thead><tbody>{data.exams.map((exam) => { const score = student.scores[exam.id]; return <tr key={exam.id}><td className="border border-slate-400 p-3">{exam.title}</td><td className="border border-slate-400 p-3 text-center">{score ? `${score.rawScore} / ${score.maxMarks}` : `0 / ${exam.totalMarks}`}</td><td className="border border-slate-400 p-3 text-center">{exam.weightMarks}%</td><td className="border border-slate-400 p-3 text-center">{score?.weightedMarks ?? 0}</td></tr>; })}<tr className="bg-slate-50 font-bold"><td colSpan={3} className="border border-slate-400 p-3 text-right">Term total</td><td className="border border-slate-400 p-3 text-center">{student.termTotal} / 100</td></tr></tbody></table>
              <div className="mt-5 grid grid-cols-2 gap-4 rounded-lg border border-slate-300 p-4"><p><b>Grade:</b> <span className="text-lg font-bold">{student.grade}</span></p><p><b>Performance:</b> {student.remark}</p></div>
              <div className="mt-5 min-h-24 rounded-lg border border-slate-300 p-4"><b>Teacher’s comment</b><p className="mt-2 whitespace-pre-wrap">{student.teacherComment || "No comment entered."}</p></div>
              <div className="mt-16 grid grid-cols-2 gap-16 text-center text-sm"><p className="border-t border-slate-500 pt-2">Subject teacher’s signature</p><p className="border-t border-slate-500 pt-2">Principal’s signature</p></div>
              <p className="mt-8 text-right text-xs text-slate-500">Printed {new Date().toLocaleDateString()}</p>
            </section>;
          })()}
        </Card>
        </>
      )}
    </div>
  );
}
