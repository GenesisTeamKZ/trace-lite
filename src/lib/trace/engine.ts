export type LevelKey = "low" | "medium" | "high";

export type RawTx = {
  transaction_id: string;
  timestampLabel: string;
  timestampMs: number;
  hour: number;
  sender_account: string;
  receiver_account: string;
  amount: number;
  channel: string;
  city: string;
  sender_account_age_days: number;
};

export type Reason = { code: string; text: string; points: number };

export type ScoredTx = RawTx & {
  score: number;
  level: LevelKey;
  levelLabel: string;
  reasons: Reason[];
};

export type ScoredAccount = {
  id: string;
  score: number;
  level: LevelKey;
  levelLabel: string;
  reasons: Reason[];
  role: string;
  inCount: number;
  outCount: number;
  inSum: number;
  outSum: number;
  counterparties: number;
  ageDays: number | null;
};

export type MuleChain = {
  id: string;
  accounts: string[];
  txIds: string[];
  amounts: number[];
  spanMin: number;
  passed: number;
  note: string;
};

export type Community = {
  id: string;
  accounts: string[];
  score: number;
  label: string;
};

export type GraphEdge = {
  from: string;
  to: string;
  amount: number;
  count: number;
  score: number;
  txId: string;
};

export type Analysis = {
  txs: ScoredTx[];
  accounts: ScoredAccount[];
  chains: MuleChain[];
  communities: Community[];
  edges: GraphEdge[];
  summary: {
    nTx: number;
    nAccounts: number;
    totalAmount: number;
    nHigh: number;
    nMedium: number;
    nLow: number;
    highAmount: number;
  };
};

const REQUIRED = [
  "transaction_id",
  "timestamp",
  "sender_account",
  "receiver_account",
  "amount",
  "channel",
  "city",
  "sender_account_age_days",
] as const;

const CHANNEL_RU: Record<string, string> = {
  mobile: "телефон",
  atm: "банкомат",
  card: "карта",
  web: "веб",
};

const NIGHT_POINTS: Record<string, number> = {
  atm: 22,
  card: 14,
  web: 10,
  mobile: 6,
};

const BURST_MULT: Record<string, number> = {
  atm: 1.4,
  card: 1.2,
  web: 1,
  mobile: 1,
};

export function levelOf(score: number): LevelKey {
  if (score >= 70) return "high";
  if (score >= 40) return "medium";
  return "low";
}

export function levelLabel(level: LevelKey): string {
  if (level === "high") return "Высокий";
  if (level === "medium") return "Средний";
  return "Низкий";
}

export function channelRu(channel: string): string {
  return CHANNEL_RU[channel] ?? channel;
}

function money(n: number): string {
  return Math.round(n).toLocaleString("ru-RU");
}

function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === "," || ch === ";") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    if (row.some((c) => c.trim() !== "")) rows.push(row);
  }
  return rows;
}

export function parseTransactions(text: string): { rows: RawTx[] } | { error: string } {
  const table = parseCsv(text);
  if (table.length < 2) return { error: "Файл пустой или в нём нет строк с операциями." };
  const header = table[0].map((h) => h.trim());
  const missing = REQUIRED.filter((name) => !header.includes(name));
  if (missing.length) {
    return {
      error: `Не хватает колонок: ${missing.join(", ")}. Нужны ${REQUIRED.join(", ")}.`,
    };
  }
  const idx = Object.fromEntries(header.map((h, i) => [h, i])) as Record<string, number>;
  const rows: RawTx[] = [];
  const seen = new Set<string>();
  for (let r = 1; r < table.length; r++) {
    const line = table[r];
    const get = (name: string) => (line[idx[name]] ?? "").trim();
    const id = get("transaction_id");
    if (!id) return { error: `Строка ${r + 1}: пустой transaction_id.` };
    if (seen.has(id)) return { error: `Строка ${r + 1}: повторяется transaction_id ${id}.` };
    seen.add(id);
    const tsMatch = get("timestamp").match(
      /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/,
    );
    if (!tsMatch) return { error: `Строка ${r + 1}: непонятная дата «${get("timestamp")}».` };
    const timestampMs = Date.UTC(
      Number(tsMatch[1]),
      Number(tsMatch[2]) - 1,
      Number(tsMatch[3]),
      Number(tsMatch[4]),
      Number(tsMatch[5]),
      Number(tsMatch[6]),
    );
    const amount = Number(get("amount").replace(/\s/g, "").replace(",", "."));
    if (!Number.isFinite(amount) || amount < 0) {
      return { error: `Строка ${r + 1}: сумма «${get("amount")}» не число.` };
    }
    const age = Number(get("sender_account_age_days"));
    if (!Number.isFinite(age) || age < 0) {
      return { error: `Строка ${r + 1}: возраст счёта «${get("sender_account_age_days")}» не число.` };
    }
    const sender = get("sender_account");
    const receiver = get("receiver_account");
    if (!sender || !receiver) return { error: `Строка ${r + 1}: пустой счёт отправителя или получателя.` };
    rows.push({
      transaction_id: id,
      timestampLabel: `${tsMatch[1]}-${tsMatch[2]}-${tsMatch[3]} ${tsMatch[4]}:${tsMatch[5]}:${tsMatch[6]}`,
      timestampMs,
      hour: Number(tsMatch[4]),
      sender_account: sender,
      receiver_account: receiver,
      amount,
      channel: get("channel").toLowerCase(),
      city: get("city"),
      sender_account_age_days: Math.round(age),
    });
  }
  return { rows };
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function nearRound(amount: number): boolean {
  const bases = [10_000, 20_000, 50_000, 100_000, 200_000, 500_000, 1_000_000];
  return bases.some((base) => amount >= base * 0.98 && amount < base);
}

type Fam = Map<string, { points: number; text: string }>;

function addFam(fam: Fam, code: string, points: number, text: string) {
  const prev = fam.get(code);
  if (!prev || points > prev.points) fam.set(code, { points: Math.round(points), text });
}

function finalize(fam: Fam): { score: number; reasons: Reason[] } {
  const entries = [...fam.entries()].filter(([, v]) => v.points > 0);
  const families = entries.length;
  let score = entries.reduce((sum, [, v]) => sum + v.points, 0);
  if (families >= 4) score = Math.round(score * 1.32);
  else if (families >= 3) score = Math.round(score * 1.2);
  if (families <= 1) score = Math.min(score, 46);
  else if (families === 2) score = Math.min(score, 74);
  score = Math.max(0, Math.min(100, score));
  const reasons = entries
    .map(([code, v]) => ({ code, text: v.text, points: v.points }))
    .sort((a, b) => b.points - a.points)
    .slice(0, 3);
  return { score, reasons };
}

type Link = { from: string; to: string; txId: string; ts: number; amount: number };

export function analyze(rows: RawTx[]): Analysis {
  const bySender = new Map<string, number[]>();
  const byRecv = new Map<string, number[]>();
  rows.forEach((row, i) => {
    const s = bySender.get(row.sender_account) ?? [];
    s.push(i);
    bySender.set(row.sender_account, s);
    const r = byRecv.get(row.receiver_account) ?? [];
    r.push(i);
    byRecv.set(row.receiver_account, r);
  });

  const created = new Map<string, number[]>();
  rows.forEach((row) => {
    const list = created.get(row.sender_account) ?? [];
    list.push(row.timestampMs - row.sender_account_age_days * 86_400_000);
    created.set(row.sender_account, list);
  });
  const born = new Map<string, number>();
  for (const [acc, samples] of created) born.set(acc, median(samples));

  const ageAt = (acc: string, ts: number): number | null => {
    const b = born.get(acc);
    if (b == null) return null;
    return Math.max(0, Math.round((ts - b) / 86_400_000));
  };

  const medOut = new Map<string, number>();
  for (const [acc, idxs] of bySender) {
    medOut.set(acc, median(idxs.map((i) => rows[i].amount)));
  }
  const globalMed = median(rows.map((r) => r.amount)) || 1;

  const structCount = new Map<string, number>();
  for (const row of rows) {
    if (nearRound(row.amount)) {
      structCount.set(row.sender_account, (structCount.get(row.sender_account) ?? 0) + 1);
    }
  }

  const sprayTx = new Map<number, { countPts: number; scalePts: number; n: number; sum: number; span: number }>();
  for (const [, idxs] of bySender) {
    const sorted = [...idxs].sort((a, b) => rows[a].timestampMs - rows[b].timestampMs);
    let cluster: number[] = [];
    const flush = () => {
      if (cluster.length < 5) {
        cluster = [];
        return;
      }
      const receivers = new Set(cluster.map((i) => rows[i].receiver_account));
      const sum = cluster.reduce((s, i) => s + rows[i].amount, 0);
      const span = (rows[cluster[cluster.length - 1]].timestampMs - rows[cluster[0]].timestampMs) / 60_000;
      if (receivers.size >= 5) {
        const countPts = receivers.size >= 8 ? 26 : 20;
        const scalePts = receivers.size >= 8 && sum >= 1_000_000 && span <= 90 ? 28 : 0;
        for (const i of cluster) {
          sprayTx.set(i, { countPts, scalePts, n: receivers.size, sum, span: Math.max(1, Math.round(span)) });
        }
      }
      cluster = [];
    };
    for (const i of sorted) {
      if (!cluster.length) {
        cluster = [i];
        continue;
      }
      const gap = rows[i].timestampMs - rows[cluster[cluster.length - 1]].timestampMs;
      if (gap <= 45 * 60_000) cluster.push(i);
      else {
        flush();
        cluster = [i];
      }
    }
    flush();
  }

  const fams: Fam[] = rows.map(() => new Map());

  rows.forEach((row, i) => {
    const fam = fams[i];
    const senderIdx = bySender.get(row.sender_account) ?? [];
    const base = medOut.get(row.sender_account) ?? globalMed;
    const ratio = row.amount / Math.max(base, 1);
    let amountPts = 0;
    if (ratio >= 15) amountPts = 38;
    else if (ratio >= 8) amountPts = 28;
    else if (ratio >= 5) amountPts = 18;
    if (senderIdx.length < 4) amountPts = Math.round(amountPts * 0.55);
    if (amountPts > 0) {
      const shown = ratio >= 10 ? ratio.toFixed(0) : ratio.toFixed(1);
      addFam(fam, "amount", amountPts, `Сумма в ${shown} раз выше обычной для этого счёта`);
    }

    if (row.hour < 6) {
      const pts = NIGHT_POINTS[row.channel] ?? 8;
      const hh = row.timestampLabel.slice(11, 16);
      addFam(
        fam,
        "night",
        pts,
        `Перевод в ${hh} ночи через ${channelRu(row.channel)}: ночью банкомат весит больше, чем телефон`,
      );
    }

    const near = senderIdx.filter(
      (j) => j !== i && Math.abs(rows[j].timestampMs - row.timestampMs) <= 10 * 60_000,
    );
    const tight = near.filter((j) => Math.abs(rows[j].timestampMs - row.timestampMs) <= 5 * 60_000);
    let burst = 0;
    if (near.length + 1 >= 5 && tight.length + 1 >= 5) burst = 26;
    else if (near.length + 1 >= 3) burst = 16;
    if (burst) {
      burst = Math.round(burst * (BURST_MULT[row.channel] ?? 1));
      addFam(
        fam,
        "burst",
        burst,
        `Серия из ${near.length + 1} исходящих за несколько минут, канал — ${channelRu(row.channel)}`,
      );
    }

    let newPts = 0;
    let newText = "";
    if (row.sender_account_age_days < 7 && row.amount >= 30_000) {
      newPts = 32;
      newText = `Новый счёт (${row.sender_account_age_days} дн.) сразу отправляет крупную сумму`;
    } else if (row.sender_account_age_days < 30 && row.amount >= 200_000) {
      newPts = 30;
      newText = `Молодой счёт (${row.sender_account_age_days} дн.) отправляет очень крупную сумму`;
    } else if (row.sender_account_age_days < 30 && row.amount >= 50_000) {
      newPts = 24;
      newText = `Молодой счёт (${row.sender_account_age_days} дн.) отправляет крупную сумму`;
    }
    if (newPts && row.channel === "atm") {
      newPts += 8;
      newText += " через банкомат";
    }
    if (newPts) addFam(fam, "new", newPts, newText);

    if (nearRound(row.amount)) {
      let pts = 12;
      if ((structCount.get(row.sender_account) ?? 0) >= 2) pts += 8;
      if (row.channel === "atm") pts += 4;
      addFam(fam, "struct", pts, `Сумма ${money(row.amount)} чуть ниже круглого порога`);
    }

    const inflows = (byRecv.get(row.sender_account) ?? []).filter((j) => {
      const dt = row.timestampMs - rows[j].timestampMs;
      return dt >= 0 && dt <= 60 * 60_000;
    });
    const sumIn = inflows.reduce((s, j) => s + rows[j].amount, 0);
    const distinctIn = new Set(inflows.map((j) => rows[j].sender_account)).size;
    if (sumIn >= 10_000 && row.amount >= 0.8 * sumIn) {
      let pts = 30;
      if (distinctIn >= 3) pts += 12;
      const pct = Math.round((row.amount / sumIn) * 100);
      addFam(fam, "transit", pts, `Деньги пришли и ${pct}% ушли дальше в течение часа`);
    }

    const in24 = (byRecv.get(row.sender_account) ?? []).filter((j) => {
      const dt = row.timestampMs - rows[j].timestampMs;
      return dt >= 0 && dt <= 24 * 60 * 60_000;
    });
    const d24 = new Set(in24.map((j) => rows[j].sender_account)).size;
    if (d24 >= 10) addFam(fam, "fanin", 26, `На счёт за сутки пришли переводы от ${d24} разных людей`);
    else if (d24 >= 5) addFam(fam, "fanin", 16, `На счёт за сутки пришли переводы от ${d24} разных людей`);

    const in30 = inflows.filter((j) => row.timestampMs - rows[j].timestampMs <= 30 * 60_000 && rows[j].amount >= 30_000);
    if (row.sender_account_age_days < 14 && in30.length) {
      const biggest = in30.reduce((best, j) => (rows[j].amount > rows[best].amount ? j : best), in30[0]);
      if (row.amount >= 0.7 * rows[biggest].amount) {
        const recvAge = ageAt(row.receiver_account, row.timestampMs);
        const srcYoung = rows[biggest].sender_account_age_days < 30;
        const dstYoung = recvAge != null && recvAge < 30;
        if (srcYoung || dstYoung) {
          const pct = Math.round((row.amount / rows[biggest].amount) * 100);
          const mins = Math.max(1, Math.round((row.timestampMs - rows[biggest].timestampMs) / 60_000));
          const who = dstYoung ? "молодой получатель" : "молодой источник";
          addFam(
            fam,
            "custom",
            40,
            `Быстрый оборот: счёт ${row.sender_account_age_days} дн. переслал ${pct}% дальше за ${mins} мин (${who})`,
          );
        }
      }
    }

    const spray = sprayTx.get(i);
    if (spray) {
      addFam(
        fam,
        "spray",
        spray.countPts,
        `За короткое время ушло ${spray.n} переводов разным людям`,
      );
      if (spray.scalePts) {
        addFam(
          fam,
          "spray-scale",
          spray.scalePts,
          `Серия распылила ${money(spray.sum)} за ${spray.span} мин`,
        );
      }
    }
  });

  const links: Link[] = [];
  rows.forEach((row, i) => {
    const fam = fams[i];
    const qualifying =
      fam.has("transit") ||
      fam.has("custom") ||
      (fam.has("new") && row.amount >= 150_000);
    if (!qualifying) return;
    links.push({
      from: row.sender_account,
      to: row.receiver_account,
      txId: row.transaction_id,
      ts: row.timestampMs,
      amount: row.amount,
    });
  });
  const linksFrom = new Map<string, Link[]>();
  for (const link of links) {
    const list = linksFrom.get(link.from) ?? [];
    list.push(link);
    linksFrom.set(link.from, list);
  }

  type Path = { accounts: string[]; txs: string[]; amounts: number[]; times: number[] };
  const found: Path[] = [];
  const walk = (node: string, path: Path, seen: Set<string>) => {
    const outs = linksFrom.get(node) ?? [];
    for (const link of outs) {
      if (seen.has(link.to)) continue;
      const lastTs = path.times[path.times.length - 1] ?? 0;
      if (lastTs && link.ts + 1000 < lastTs) continue;
      if (lastTs && link.ts - lastTs > 3 * 60 * 60_000) continue;
      seen.add(link.to);
      path.accounts.push(link.to);
      path.txs.push(link.txId);
      path.amounts.push(link.amount);
      path.times.push(link.ts);
      if (path.txs.length >= 2) {
        found.push({
          accounts: [...path.accounts],
          txs: [...path.txs],
          amounts: [...path.amounts],
          times: [...path.times],
        });
      }
      if (path.txs.length < 5) walk(link.to, path, seen);
      path.accounts.pop();
      path.txs.pop();
      path.amounts.pop();
      path.times.pop();
      seen.delete(link.to);
    }
  };
  for (const start of linksFrom.keys()) {
    walk(start, { accounts: [start], txs: [], amounts: [], times: [] }, new Set([start]));
  }

  const isSub = (short: string[], long: string[]) => {
    if (short.length >= long.length) return false;
    outer: for (let i = 0; i <= long.length - short.length; i++) {
      for (let k = 0; k < short.length; k++) if (long[i + k] !== short[k]) continue outer;
      return true;
    }
    return false;
  };
  const ordered = [...found].sort((a, b) => b.txs.length - a.txs.length || b.amounts.reduce((s, n) => s + n, 0) - a.amounts.reduce((s, n) => s + n, 0));
  const kept: Path[] = [];
  for (const path of ordered) {
    if (kept.some((other) => isSub(path.txs, other.txs))) continue;
    kept.push(path);
  }

  const txById = new Map(rows.map((row, i) => [row.transaction_id, i]));
  const chainTx = new Set<string>();
  for (const path of kept) for (const id of path.txs) chainTx.add(id);

  for (const path of kept) {
    const firstIdx = txById.get(path.txs[0]);
    if (firstIdx == null) continue;
    const first = rows[firstIdx];
    const inbound = (byRecv.get(path.accounts[0]) ?? [])
      .map((j) => rows[j])
      .filter((src) => {
        const dt = first.timestampMs - src.timestampMs;
        return dt >= 0 && dt <= 90 * 60_000 && src.amount >= 150_000 && src.amount >= 0.7 * first.amount;
      })
      .sort((a, b) => b.amount - a.amount)[0];
    if (!inbound || chainTx.has(inbound.transaction_id)) continue;
    const idx = txById.get(inbound.transaction_id);
    if (idx == null) continue;
    chainTx.add(inbound.transaction_id);
    path.accounts.unshift(inbound.sender_account);
    path.txs.unshift(inbound.transaction_id);
    path.amounts.unshift(inbound.amount);
    path.times.unshift(inbound.timestampMs);
    addFam(
      fams[idx],
      "handoff",
      22,
      "Крупный перевод на счёт, который почти сразу переслал деньги дальше по цепочке",
    );
  }

  for (const id of chainTx) {
    const idx = txById.get(id);
    if (idx == null) continue;
    const hops = kept.find((p) => p.txs.includes(id));
    const n = hops ? hops.accounts.length : 3;
    addFam(fams[idx], "path", 22, `Операция входит в цепочку посредников из ${n} счетов`);
  }

  const scored: ScoredTx[] = rows.map((row, i) => {
    const { score, reasons } = finalize(fams[i]);
    const level = levelOf(score);
    return { ...row, score, level, levelLabel: levelLabel(level), reasons };
  });

  const accountIds = new Set<string>();
  for (const row of rows) {
    accountIds.add(row.sender_account);
    accountIds.add(row.receiver_account);
  }

  const chainAccounts = new Set<string>();
  for (const path of kept) for (const acc of path.accounts) chainAccounts.add(acc);

  const interior = new Set<string>();
  const chainStart = new Set<string>();
  const chainEnd = new Set<string>();
  for (const path of kept) {
    chainStart.add(path.accounts[0]);
    chainEnd.add(path.accounts[path.accounts.length - 1]);
    for (let i = 1; i < path.accounts.length - 1; i++) interior.add(path.accounts[i]);
  }

  const accounts: ScoredAccount[] = [...accountIds].map((id) => {
    const outs = scored.filter((t) => t.sender_account === id);
    const ins = scored.filter((t) => t.receiver_account === id);
    let score = outs.reduce((m, t) => Math.max(m, t.score), 0);
    if (chainAccounts.has(id)) {
      const touch = scored
        .filter((t) => chainTx.has(t.transaction_id) && (t.sender_account === id || t.receiver_account === id))
        .reduce((m, t) => Math.max(m, t.score), 0);
      score = Math.max(score, Math.round(touch * 0.9));
    }
    score = Math.max(0, Math.min(100, score));
    const best = outs.slice().sort((a, b) => b.score - a.score)[0];
    const reasons: Reason[] = best ? best.reasons.slice(0, 2) : [];
    let role = "обычный";
    if (interior.has(id)) role = "посредник";
    else if (chainEnd.has(id) && !outs.some((t) => chainTx.has(t.transaction_id))) role = "конечный получатель";
    else if (chainStart.has(id)) role = "вход цепочки";
    else if (outs.some((t) => t.reasons.some((r) => r.code === "spray" || r.code === "spray-scale"))) role = "распылитель";
    else if (outs.some((t) => t.reasons.some((r) => r.code === "transit"))) role = "транзитный";
    else if (outs.some((t) => t.reasons.some((r) => r.code === "fanin"))) role = "сборщик";
    if (role !== "обычный") {
      reasons.unshift({ code: "role", text: `Роль в схеме: ${role}`, points: 0 });
    }
    const parties = new Set<string>();
    for (const t of outs) parties.add(t.receiver_account);
    for (const t of ins) parties.add(t.sender_account);
    const level = levelOf(score);
    const ages = outs.map((t) => t.sender_account_age_days);
    return {
      id,
      score,
      level,
      levelLabel: levelLabel(level),
      reasons: reasons.slice(0, 3),
      role,
      inCount: ins.length,
      outCount: outs.length,
      inSum: ins.reduce((s, t) => s + t.amount, 0),
      outSum: outs.reduce((s, t) => s + t.amount, 0),
      counterparties: parties.size,
      ageDays: ages.length ? Math.min(...ages) : ageAt(id, rows[rows.length - 1]?.timestampMs ?? 0),
    };
  });
  accounts.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));

  const chains: MuleChain[] = kept.map((path, n) => {
    const spanMin = Math.max(1, Math.round((path.times[path.times.length - 1] - path.times[0]) / 60_000));
    const passed = path.amounts[0] ?? 0;
    return {
      id: `C${n + 1}`,
      accounts: path.accounts,
      txIds: path.txs,
      amounts: path.amounts,
      spanMin,
      passed,
      note: `${path.accounts.length} счетов за ${spanMin} мин, на входе около ${money(passed)} ₸`,
    };
  });
  chains.sort((a, b) => b.passed - a.passed);

  const edgeMap = new Map<string, GraphEdge>();
  for (const tx of scored) {
    const key = `${tx.sender_account}|${tx.receiver_account}`;
    const prev = edgeMap.get(key);
    if (!prev) {
      edgeMap.set(key, {
        from: tx.sender_account,
        to: tx.receiver_account,
        amount: tx.amount,
        count: 1,
        score: tx.score,
        txId: tx.transaction_id,
      });
    } else {
      prev.amount += tx.amount;
      prev.count += 1;
      if (tx.score > prev.score) {
        prev.score = tx.score;
        prev.txId = tx.transaction_id;
      }
    }
  }
  const edges = [...edgeMap.values()];

  const hotAccounts = new Set(accounts.filter((a) => a.score >= 40 || chainAccounts.has(a.id)).map((a) => a.id));
  const commEdges: [string, string][] = [];
  for (const path of kept) {
    for (let i = 0; i < path.accounts.length - 1; i++) commEdges.push([path.accounts[i], path.accounts[i + 1]]);
  }
  for (const edge of edges) {
    if (edge.score >= 55 && hotAccounts.has(edge.from) && hotAccounts.has(edge.to)) {
      commEdges.push([edge.from, edge.to]);
    }
  }
  const communities = connected(hotAccounts, commEdges)
    .filter((group) => group.length >= 3)
    .map((group, n) => {
      const score = Math.max(...group.map((id) => accounts.find((a) => a.id === id)?.score ?? 0));
      return {
        id: `G${n + 1}`,
        accounts: group,
        score,
        label: `Группа ${n + 1}: ${group.length} тесно связанных счетов`,
      };
    });

  const nHigh = scored.filter((t) => t.level === "high").length;
  const nMedium = scored.filter((t) => t.level === "medium").length;
  const nLow = scored.length - nHigh - nMedium;
  return {
    txs: scored,
    accounts,
    chains,
    communities,
    edges,
    summary: {
      nTx: scored.length,
      nAccounts: accountIds.size,
      totalAmount: scored.reduce((s, t) => s + t.amount, 0),
      nHigh,
      nMedium,
      nLow,
      highAmount: scored.filter((t) => t.level === "high").reduce((s, t) => s + t.amount, 0),
    },
  };
}

function connected(nodes: Set<string>, edges: [string, string][]): string[][] {
  const adj = new Map<string, Set<string>>();
  for (const id of nodes) adj.set(id, new Set());
  for (const [a, b] of edges) {
    if (!adj.has(a) || !adj.has(b) || a === b) continue;
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  }
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const start of nodes) {
    if (seen.has(start)) continue;
    const stack = [start];
    seen.add(start);
    const group: string[] = [];
    while (stack.length) {
      const cur = stack.pop()!;
      group.push(cur);
      for (const next of adj.get(cur) ?? []) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }
    groups.push(group);
  }
  groups.sort((a, b) => b.length - a.length);
  return groups;
}

function csvCell(value: string | number): string {
  const s = String(value);
  if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toResultsCsv(analysis: Analysis): string {
  const lines = ["transaction_id,risk_score"];
  for (const tx of analysis.txs) lines.push(`${csvCell(tx.transaction_id)},${tx.score}`);
  return lines.join("\n") + "\n";
}

export function toDetailedCsv(analysis: Analysis): string {
  const lines = ["transaction_id,risk_score,risk_level,reasons"];
  for (const tx of analysis.txs) {
    const why = tx.reasons.map((r) => r.text).join(" | ");
    lines.push(
      [csvCell(tx.transaction_id), tx.score, csvCell(tx.levelLabel), csvCell(why)].join(","),
    );
  }
  return lines.join("\n") + "\n";
}

export function toAccountReport(analysis: Analysis, accountId: string): string {
  const acc = analysis.accounts.find((a) => a.id === accountId);
  const lines = [
    "section,field,value",
    `account,id,${csvCell(accountId)}`,
    `account,score,${acc?.score ?? 0}`,
    `account,level,${csvCell(acc?.levelLabel ?? "")}`,
    `account,role,${csvCell(acc?.role ?? "")}`,
    `account,reasons,${csvCell((acc?.reasons ?? []).map((r) => r.text).join(" | "))}`,
    "tx,direction,transaction_id,counterparty,timestamp,amount,channel,score,level,reasons",
  ];
  const related = analysis.txs.filter((t) => t.sender_account === accountId || t.receiver_account === accountId);
  for (const tx of related) {
    const out = tx.sender_account === accountId;
    lines.push(
      [
        "tx",
        out ? "out" : "in",
        csvCell(tx.transaction_id),
        csvCell(out ? tx.receiver_account : tx.sender_account),
        csvCell(tx.timestampLabel),
        tx.amount,
        csvCell(tx.channel),
        tx.score,
        csvCell(tx.levelLabel),
        csvCell(tx.reasons.map((r) => r.text).join(" | ")),
      ].join(","),
    );
  }
  return lines.join("\n") + "\n";
}

export const RULES: { title: string; text: string; own?: boolean }[] = [
  {
    title: "Сумма выше обычной для счёта",
    text: "Смотрим медиану исходящих этого счёта. В 5, 8 и 15 раз выше — растущие баллы. Одной суммы недостаточно для высокого риска.",
  },
  {
    title: "Ночь с учётом канала",
    text: "00:00–06:00. Банкомат весит сильнее карты, веб — сильнее, телефон почти не весит. Канал сам по себе риск не поднимает.",
  },
  {
    title: "Серия за несколько минут",
    text: "Три и больше исходящих за 10 минут. Через банкомат серия усиливается, через телефон — нет.",
  },
  {
    title: "Молодой счёт и крупная сумма",
    text: "Счёт младше 30 дней отправляет крупную сумму. Возраст без крупной суммы не учитывается.",
  },
  {
    title: "Транзитный счёт",
    text: "Пришло и 80%+ ушло дальше в течение часа. Если входов от трёх разных людей — балл выше.",
  },
  {
    title: "Много входящих от разных людей",
    text: "Пять и больше разных отправителей на один счёт за сутки.",
  },
  {
    title: "Чуть ниже круглого порога",
    text: "Сумма вплотную под 10 000, 50 000, 100 000 и другими круглыми порогами. Повтор и банкомат усиливают признак.",
  },
  {
    title: "Быстрый оборот через новый счёт",
    own: true,
    text: "Свой признак. Счёт младше 14 дней получил крупную сумму и за 30 минут переслал 70%+ на другой молодой счёт. Простые правила по одной сумме такое пропускают.",
  },
  {
    title: "Распыление за короткий срок",
    own: true,
    text: "Свой признак. Пять и больше переводов разным людям за час, а если сумма серии от миллиона — ещё сильнее. Медиана счёта тут не помогает: все платежи одинаково крупные.",
  },
  {
    title: "Цепочка посредников",
    text: "Связанные транзитные переводы на 2+ шага за три часа. Узлы цепочки поднимаются вместе, а не поодиночке.",
  },
];
