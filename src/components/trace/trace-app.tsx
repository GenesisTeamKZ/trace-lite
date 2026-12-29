import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Bookmark,
  Download,
  GitBranch,
  Network,
  Table2,
  Upload,
  Users,
  Wallet,
} from "lucide-react";
import { GraphPane } from "@/components/trace/graph-pane";
import {
  RULES,
  analyze,
  channelRu,
  parseTransactions,
  toAccountReport,
  toDetailedCsv,
  toResultsCsv,
  type Analysis,
  type LevelKey,
  type ScoredTx,
} from "@/lib/trace/engine";

type Tab = "data" | "risks" | "graph" | "accounts";
const MARK_KEY = "trace-lite-marks-v1";
const PAGE = 18;

function money(n: number): string {
  return Math.round(n).toLocaleString("ru-RU");
}

function download(filename: string, text: string) {
  const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function pillClass(level: LevelKey): string {
  if (level === "high") return "bg-high-bg text-high";
  if (level === "medium") return "bg-mid-bg text-mid";
  return "bg-low-bg text-low";
}

function ScorePill({ score, level, label }: { score: number; level: LevelKey; label: string }) {
  return (
    <span className={`inline-flex min-h-8 items-center gap-2 rounded-full px-3 text-xs font-semibold ${pillClass(level)}`}>
      {score}
      <span className="font-medium">{label}</span>
    </span>
  );
}

export function TraceApp() {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [fileLabel, setFileLabel] = useState("учебный файл");
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [tab, setTab] = useState<Tab>("risks");
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<"all" | LevelKey>("high");
  const [page, setPage] = useState(0);
  const [selectedTx, setSelectedTx] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [chainId, setChainId] = useState<string | null>(null);
  const [depth, setDepth] = useState<1 | 2>(1);
  const [marks, setMarks] = useState<string[]>([]);
  const [marksReady, setMarksReady] = useState(false);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(MARK_KEY) || "[]");
      if (Array.isArray(saved)) setMarks(saved.filter((x) => typeof x === "string"));
    } catch {
      /* ignore broken storage */
    }
    setMarksReady(true);
    void (async () => {
      setPhase("loading");
      setError(null);
      try {
        const res = await fetch("/demo/transactions.csv");
        if (!res.ok) throw new Error("Не удалось открыть учебный файл.");
        const text = await res.text();
        const parsed = parseTransactions(text);
        if ("error" in parsed) {
          setError(parsed.error);
          setPhase("error");
          return;
        }
        const next = analyze(parsed.rows);
        const top = next.txs.reduce((best, tx) => (tx.score > best.score ? tx : best), next.txs[0]);
        setAnalysis(next);
        setFileLabel("transactions.csv · 1000 учебных операций");
        setSelectedTx(top?.transaction_id ?? null);
        setChainId(next.chains[0]?.id ?? null);
        setFocusId(next.chains[0]?.accounts[1] ?? next.accounts[0]?.id ?? null);
        setPhase("ready");
      } catch (err) {
        setPhase("error");
        setError(err instanceof Error ? err.message : "Не удалось открыть учебный файл.");
      }
    })();
  }, []);

  useEffect(() => {
    if (!marksReady) return;
    localStorage.setItem(MARK_KEY, JSON.stringify(marks));
  }, [marks, marksReady]);

  async function loadDemo() {
    setPhase("loading");
    setError(null);
    try {
      const res = await fetch("/demo/transactions.csv");
      if (!res.ok) throw new Error("Не удалось открыть учебный файл.");
      ingest(await res.text(), "transactions.csv · 1000 учебных операций");
    } catch (err) {
      setPhase("error");
      setError(err instanceof Error ? err.message : "Не удалось открыть учебный файл.");
    }
  }

  function ingest(text: string, label: string) {
    const parsed = parseTransactions(text);
    if ("error" in parsed) {
      setError(parsed.error);
      setPhase(analysis ? "ready" : "error");
      return;
    }
    const next = analyze(parsed.rows);
    setAnalysis(next);
    setFileLabel(label);
    setError(null);
    setPhase("ready");
    setPage(0);
    const top = next.txs.reduce((best, tx) => (tx.score > best.score ? tx : best), next.txs[0]);
    setSelectedTx(top?.transaction_id ?? null);
    setChainId(next.chains[0]?.id ?? null);
    setFocusId(next.chains[0]?.accounts[1] ?? next.accounts[0]?.id ?? null);
  }

  function onFile(file: File) {
    const reader = new FileReader();
    reader.onload = () => ingest(String(reader.result ?? ""), file.name);
    reader.readAsText(file);
  }

  function toggleMark(key: string) {
    setMarks((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  }

  const filtered = useMemo(() => {
    if (!analysis) return [];
    const q = query.trim().toLowerCase();
    return analysis.txs.filter((tx) => {
      if (level !== "all" && tx.level !== level) return false;
      if (!q) return true;
      const blob = `${tx.transaction_id} ${tx.sender_account} ${tx.receiver_account} ${tx.city} ${tx.channel} ${tx.reasons.map((r) => r.text).join(" ")}`.toLowerCase();
      return blob.includes(q);
    });
  }, [analysis, query, level]);

  const sortedRisks = useMemo(() => {
    return [...filtered].sort((a, b) => b.score - a.score || a.transaction_id.localeCompare(b.transaction_id));
  }, [filtered]);

  const pageRows = tab === "risks" ? sortedRisks : filtered;
  const pages = Math.max(1, Math.ceil(pageRows.length / PAGE));
  const slice = pageRows.slice(page * PAGE, page * PAGE + PAGE);
  const activeTx = analysis?.txs.find((tx) => tx.transaction_id === selectedTx) ?? null;
  const activeAcc = analysis?.accounts.find((acc) => acc.id === focusId) ?? null;

  const bins = useMemo(() => {
    if (!analysis) return [];
    return Array.from({ length: 10 }, (_, i) => {
      const lo = i * 10;
      const hi = i === 9 ? 101 : lo + 10;
      return {
        name: `${lo}`,
        count: analysis.txs.filter((tx) => tx.score >= lo && tx.score < hi).length,
      };
    });
  }, [analysis]);

  function openAccount(id: string) {
    setFocusId(id);
    setChainId(null);
    setDepth(1);
    setTab("graph");
  }

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="font-mono text-xs tracking-widest text-accent">TRACE LITE</p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">Follow the money</h1>
            <p className="mt-1 max-w-xl text-sm text-muted">
              Подсказка аналитику: где начать проверку, кто связан с кем и почему счёт выглядит странно. Решение остаётся за человеком.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 text-sm">
              <Upload className="size-4 text-accent" />
              Другой CSV
              <input
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) onFile(file);
                  event.target.value = "";
                }}
              />
            </label>
            <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={() => void loadDemo()}>
              Учебный файл
            </button>
            <button
              type="button"
              disabled={!analysis}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-accent-ink disabled:opacity-40"
              onClick={() => analysis && download("results.csv", toResultsCsv(analysis))}
            >
              <Download className="size-4" />
              results.csv
            </button>
            <button
              type="button"
              disabled={!analysis}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line px-3 text-sm disabled:opacity-40"
              onClick={() => analysis && download("results_detailed.csv", toDetailedCsv(analysis))}
            >
              Подробный CSV
            </button>
          </div>
        </div>
        <p className="border-t border-line bg-surface px-4 py-3 text-sm text-muted">
          Скор — подсказка, где смотреть внимательнее. Это не обвинение и не основание блокировать деньги. Файл считается на этом устройстве и никуда не отправляется.
        </p>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-5">
        {error && (
          <p className="rounded-lg border border-high bg-high-bg px-4 py-3 text-sm text-high" role="alert">
            {error}
          </p>
        )}
        {phase === "loading" && <p className="text-sm text-muted">Считаем операции…</p>}
        {analysis && (
          <>
            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Операции" value={money(analysis.summary.nTx)} note={fileLabel} />
              <Stat label="Счета" value={money(analysis.summary.nAccounts)} note={`всего ${money(analysis.summary.totalAmount)} ₸`} />
              <Stat label="Высокий риск" value={String(analysis.summary.nHigh)} note={`${money(analysis.summary.highAmount)} ₸ к проверке`} tone="high" />
              <Stat label="Цепочки" value={String(analysis.chains.length)} note={`${analysis.communities.length} групп счетов`} tone="mid" />
            </section>

            <div className="flex gap-2 overflow-x-auto">
              <TabButton active={tab === "data"} onClick={() => { setTab("data"); setPage(0); setLevel("all"); }} icon={<Table2 className="size-4" />}>Данные</TabButton>
              <TabButton active={tab === "risks"} onClick={() => { setTab("risks"); setPage(0); setLevel("high"); }} icon={<Wallet className="size-4" />}>Риски</TabButton>
              <TabButton active={tab === "graph"} onClick={() => setTab("graph")} icon={<Network className="size-4" />}>Граф</TabButton>
              <TabButton active={tab === "accounts"} onClick={() => setTab("accounts")} icon={<Users className="size-4" />}>Счета</TabButton>
            </div>

            {tab === "data" && (
              <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
                <div className="rounded-lg border border-line bg-surface p-4">
                  <h2 className="text-sm font-semibold">Распределение скоров</h2>
                  <p className="mt-1 text-xs text-muted">По оси — начало диапазона, столбец — сколько операций.</p>
                  <div className="mt-3 h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={bins}>
                        <XAxis dataKey="name" stroke="var(--color-muted)" fontSize={12} tickLine={false} axisLine={false} />
                        <YAxis stroke="var(--color-muted)" fontSize={12} tickLine={false} axisLine={false} width={32} />
                        <Tooltip
                          cursor={{ fill: "var(--color-surface-2)" }}
                          contentStyle={{ background: "var(--color-surface-2)", border: "1px solid var(--color-line)", borderRadius: 8, color: "var(--color-fg)" }}
                        />
                        <Bar dataKey="count" fill="var(--color-accent)" radius={4} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <aside className="rounded-lg border border-line bg-surface p-4 text-sm">
                  <h2 className="font-semibold">Где система ошибается</h2>
                  <ul className="mt-3 flex flex-col gap-2 text-muted">
                    <li>Крупная обычная покупка — машина, жильё — выглядит как аномалия суммы. Поэтому одна сумма не делает скор высоким.</li>
                    <li>Ночной перевод с телефона весит меньше ночного снятия в банкомате. Канал, город и возраст сами по себе высокий риск не ставят.</li>
                    <li>Возраст получателя виден только если этот счёт сам что-то отправлял в файле.</li>
                    <li>Разметки «что правда подозрительно» в файле нет, поэтому precision и recall честно не считаются.</li>
                  </ul>
                </aside>
              </section>
            )}

            {(tab === "data" || tab === "risks") && (
              <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
                <div className="min-w-0">
                  <div className="mb-3 flex flex-col gap-2 sm:flex-row">
                    <input
                      value={query}
                      onChange={(event) => { setQuery(event.target.value); setPage(0); }}
                      placeholder="Счёт, операция, город, причина"
                      className="min-h-11 flex-1 rounded-lg border border-line bg-surface px-3 text-sm outline-none"
                      aria-label="Поиск по операциям"
                    />
                    <select
                      value={level}
                      onChange={(event) => { setLevel(event.target.value as "all" | LevelKey); setPage(0); }}
                      className="min-h-11 rounded-lg border border-line bg-surface px-3 text-sm"
                      aria-label="Фильтр по уровню"
                    >
                      <option value="all">Все уровни</option>
                      <option value="high">Высокий</option>
                      <option value="medium">Средний</option>
                      <option value="low">Низкий</option>
                    </select>
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-line">
                    <table className="w-full min-w-[720px] text-left text-sm">
                      <thead className="bg-surface text-xs text-muted">
                        <tr>
                          <th className="px-3 py-3 font-medium">Операция</th>
                          <th className="px-3 py-3 font-medium">Время</th>
                          <th className="px-3 py-3 font-medium">Откуда → куда</th>
                          <th className="px-3 py-3 font-medium">Сумма</th>
                          <th className="px-3 py-3 font-medium">Скор</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slice.map((tx) => (
                          <tr
                            key={tx.transaction_id}
                            className={`cursor-pointer border-t border-line ${selectedTx === tx.transaction_id ? "bg-surface-2" : "bg-bg"}`}
                            onClick={() => setSelectedTx(tx.transaction_id)}
                          >
                            <td className="px-3 py-3 font-mono text-xs">
                              {tx.transaction_id}
                              {marks.includes(`tx:${tx.transaction_id}`) && <span className="ml-2 text-accent">к проверке</span>}
                            </td>
                            <td className="px-3 py-3 font-mono text-xs text-muted">{tx.timestampLabel.slice(5, 16)}</td>
                            <td className="px-3 py-3 font-mono text-xs">{tx.sender_account} → {tx.receiver_account}</td>
                            <td className="px-3 py-3">{money(tx.amount)}</td>
                            <td className="px-3 py-3"><ScorePill score={tx.score} level={tx.level} label={tx.levelLabel} /></td>
                          </tr>
                        ))}
                        {!slice.length && (
                          <tr>
                            <td colSpan={5} className="px-3 py-8 text-center text-muted">Ничего не найдено.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 flex items-center justify-between text-sm text-muted">
                    <span>{pageRows.length} операций</span>
                    <div className="flex gap-2">
                      <button type="button" className="min-h-11 rounded-lg border border-line px-3 disabled:opacity-40" disabled={page <= 0} onClick={() => setPage((p) => p - 1)}>Назад</button>
                      <span className="inline-flex min-h-11 items-center">{page + 1} / {pages}</span>
                      <button type="button" className="min-h-11 rounded-lg border border-line px-3 disabled:opacity-40" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Дальше</button>
                    </div>
                  </div>
                </div>
                <Inspector
                  tx={activeTx}
                  marked={activeTx ? marks.includes(`tx:${activeTx.transaction_id}`) : false}
                  onMark={() => activeTx && toggleMark(`tx:${activeTx.transaction_id}`)}
                  onOpenSender={() => activeTx && openAccount(activeTx.sender_account)}
                  onOpenReceiver={() => activeTx && openAccount(activeTx.receiver_account)}
                />
              </section>
            )}

            {tab === "graph" && (
              <section className="grid gap-4 lg:grid-cols-[300px_minmax(0,1fr)]">
                <div className="flex flex-col gap-3">
                  <div className="flex gap-2">
                    <button type="button" className="min-h-11 flex-1 rounded-lg border border-line px-3 text-sm" onClick={() => setChainId(null)}>Все схемы</button>
                    <button type="button" className={`min-h-11 flex-1 rounded-lg border px-3 text-sm ${depth === 1 ? "border-accent text-accent" : "border-line"}`} onClick={() => { setDepth(1); setChainId(null); }}>1 шаг</button>
                    <button type="button" className={`min-h-11 flex-1 rounded-lg border px-3 text-sm ${depth === 2 ? "border-accent text-accent" : "border-line"}`} onClick={() => { setDepth(2); setChainId(null); }}>2 шага</button>
                  </div>
                  <div className="rounded-lg border border-line bg-surface p-3">
                    <h2 className="flex items-center gap-2 text-sm font-semibold"><GitBranch className="size-4 text-accent" /> Цепочки посредников</h2>
                    <div className="mt-3 flex flex-col gap-2">
                      {analysis.chains.map((chain) => (
                        <button
                          key={chain.id}
                          type="button"
                          onClick={() => { setChainId(chain.id); setFocusId(chain.accounts[Math.min(1, chain.accounts.length - 1)]); }}
                          className={`rounded-lg border px-3 py-3 text-left ${chainId === chain.id ? "border-accent bg-surface-2" : "border-line"}`}
                        >
                          <span className="font-mono text-xs text-accent">{chain.id}</span>
                          <span className="mt-1 block text-sm">{chain.accounts.join(" → ")}</span>
                          <span className="mt-1 block text-xs text-muted">{chain.note}</span>
                        </button>
                      ))}
                      {!analysis.chains.length && <p className="text-sm text-muted">Цепочек не найдено.</p>}
                    </div>
                  </div>
                  {analysis.communities.length > 0 && (
                    <div className="rounded-lg border border-line bg-surface p-3">
                      <h2 className="text-sm font-semibold">Группы счетов</h2>
                      <ul className="mt-2 flex flex-col gap-2 text-sm text-muted">
                        {analysis.communities.map((group) => (
                          <li key={group.id}>
                            <button type="button" className="text-left" onClick={() => { setChainId(null); setFocusId(group.accounts[0]); }}>
                              {group.label}. Макс. скор {group.score}.
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
                <div className="flex flex-col gap-3">
                  <GraphPane analysis={analysis} focusId={focusId} depth={depth} chainId={chainId} onFocus={(id) => { setFocusId(id); setChainId(null); }} />
                  {activeAcc && (
                    <AccountCard
                      analysis={analysis}
                      accountId={activeAcc.id}
                      marked={marks.includes(`acc:${activeAcc.id}`)}
                      onMark={() => toggleMark(`acc:${activeAcc.id}`)}
                    />
                  )}
                </div>
              </section>
            )}

            {tab === "accounts" && (
              <section className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-surface text-xs text-muted">
                    <tr>
                      <th className="px-3 py-3 font-medium">Счёт</th>
                      <th className="px-3 py-3 font-medium">Роль</th>
                      <th className="px-3 py-3 font-medium">Вход / выход</th>
                      <th className="px-3 py-3 font-medium">Скор</th>
                      <th className="px-3 py-3 font-medium" />
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.accounts.filter((acc) => acc.score >= 40).map((acc) => (
                      <tr key={acc.id} className="border-t border-line bg-bg">
                        <td className="px-3 py-3 font-mono text-xs">{acc.id}</td>
                        <td className="px-3 py-3">{acc.role}</td>
                        <td className="px-3 py-3 text-muted">{acc.inCount} / {acc.outCount}</td>
                        <td className="px-3 py-3"><ScorePill score={acc.score} level={acc.level} label={acc.levelLabel} /></td>
                        <td className="px-3 py-3 text-right">
                          <button type="button" className="min-h-11 rounded-lg border border-line px-3" onClick={() => openAccount(acc.id)}>На графе</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            <section className="rounded-lg border border-line bg-surface p-4">
              <h2 className="text-sm font-semibold">Как складывается скор</h2>
              <p className="mt-1 text-sm text-muted">
                Признаки не суммируются вслепую. Один сигнал почти никогда не поднимает скор выше среднего. Три и больше усиливают друг друга. Город не используется.
              </p>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {RULES.map((rule) => (
                  <article key={rule.title} className="rounded-lg border border-line bg-bg p-3">
                    <h3 className="text-sm font-semibold">
                      {rule.title}
                      {rule.own && <span className="ml-2 text-xs font-medium text-accent">свой</span>}
                    </h3>
                    <p className="mt-1 text-sm text-muted">{rule.text}</p>
                  </article>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "high" | "mid" }) {
  const color = tone === "high" ? "text-high" : tone === "mid" ? "text-mid" : "text-fg";
  return (
    <article className="rounded-lg border border-line bg-surface px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={`mt-1 font-mono text-2xl font-semibold ${color}`}>{value}</p>
      <p className="mt-1 truncate text-xs text-muted">{note}</p>
    </article>
  );
}

function TabButton({ active, onClick, icon, children }: { active: boolean; onClick: () => void; icon: ReactNode; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm ${active ? "border-accent bg-surface text-fg" : "border-line text-muted"}`}
    >
      {icon}
      {children}
    </button>
  );
}

function Inspector({
  tx,
  marked,
  onMark,
  onOpenSender,
  onOpenReceiver,
}: {
  tx: ScoredTx | null;
  marked: boolean;
  onMark: () => void;
  onOpenSender: () => void;
  onOpenReceiver: () => void;
}) {
  if (!tx) {
    return (
      <aside className="rounded-lg border border-dashed border-line p-4 text-sm text-muted">
        Выберите операцию — справа появятся причины скора. Отметить можно только для проверки, не как виновного.
      </aside>
    );
  }
  return (
    <aside className="rounded-lg border border-line bg-surface p-4">
      <p className="font-mono text-xs text-muted">{tx.transaction_id}</p>
      <div className="mt-2"><ScorePill score={tx.score} level={tx.level} label={tx.levelLabel} /></div>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-xs text-muted">Сумма</dt><dd>{money(tx.amount)} ₸</dd></div>
        <div><dt className="text-xs text-muted">Канал</dt><dd>{channelRu(tx.channel)}</dd></div>
        <div><dt className="text-xs text-muted">Время</dt><dd className="font-mono text-xs">{tx.timestampLabel}</dd></div>
        <div><dt className="text-xs text-muted">Возраст счёта</dt><dd>{tx.sender_account_age_days} дн.</dd></div>
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={onOpenSender}>{tx.sender_account}</button>
        <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={onOpenReceiver}>{tx.receiver_account}</button>
      </div>
      <h3 className="mt-4 text-sm font-semibold">Почему такой скор</h3>
      {tx.reasons.length ? (
        <ul className="mt-2 flex flex-col gap-2 text-sm text-muted">
          {tx.reasons.map((reason) => <li key={reason.code}>{reason.text}</li>)}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted">Похоже на обычную операцию: сильных сочетаний признаков нет.</p>
      )}
      <button type="button" className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-accent-ink" onClick={onMark}>
        <Bookmark className="size-4" />
        {marked ? "Снять отметку" : "Отметить для проверки"}
      </button>
    </aside>
  );
}

function AccountCard({
  analysis,
  accountId,
  marked,
  onMark,
}: {
  analysis: Analysis;
  accountId: string;
  marked: boolean;
  onMark: () => void;
}) {
  const acc = analysis.accounts.find((item) => item.id === accountId);
  if (!acc) return null;
  const neighbors = analysis.edges
    .filter((edge) => edge.from === accountId || edge.to === accountId)
    .map((edge) => ({
      id: edge.from === accountId ? edge.to : edge.from,
      amount: edge.amount,
      score: edge.score,
      dir: edge.from === accountId ? "исходящий" : "входящий",
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
  return (
    <article className="rounded-lg border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-mono text-sm">{acc.id}</p>
          <p className="text-sm text-muted">{acc.role}{acc.ageDays != null ? ` · около ${acc.ageDays} дн.` : ""}</p>
        </div>
        <ScorePill score={acc.score} level={acc.level} label={acc.levelLabel} />
      </div>
      <ul className="mt-3 flex flex-col gap-1 text-sm text-muted">
        {acc.reasons.map((reason) => <li key={reason.text}>{reason.text}</li>)}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-3 text-sm font-semibold text-accent-ink" onClick={onMark}>
          <Bookmark className="size-4" />
          {marked ? "Снять отметку" : "Отметить для проверки"}
        </button>
        <button type="button" className="min-h-11 rounded-lg border border-line px-3 text-sm" onClick={() => download(`report-${acc.id}.csv`, toAccountReport(analysis, acc.id))}>
          Скачать отчёт
        </button>
      </div>
      {neighbors.length > 0 && (
        <ul className="mt-4 flex flex-col gap-1 text-sm">
          {neighbors.map((item) => (
            <li key={`${item.dir}-${item.id}`} className="flex justify-between gap-3 border-t border-line py-2">
              <span className="font-mono text-xs">{item.dir} {item.id}</span>
              <span className="text-muted">{money(item.amount)} ₸ · скор {item.score}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
