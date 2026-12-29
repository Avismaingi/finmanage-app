import { CreditCard, Landmark } from 'lucide-react';

import { ScreenHeader } from '@/components/ds/screen-header';
import { StatPill } from '@/components/ds/stat-pill';
import { isDemoMode } from '@/lib/demo/mode';
import { daysAgo, inrCompact, inrWhole, istShortY, stalenessLabel } from '@/lib/format';
import { closingBalance, splitDebits, type DebitSplit } from '@/lib/spend';
import { createClient } from '@/lib/supabase/server';

interface Statement {
  period_start: string | null;
  period_end: string | null;
  total_due: number | null;
  min_due: number | null;
  due_date: string | null;
}

interface AcctAgg {
  id: string;
  display_name: string;
  kind: string;
  vendor: string;
  spend: number;
  debits: DebitSplit;
  count: number;
  lastTxn: string | null;
  balance: number | null;
  balanceAsOf: string | null;
  statements: Statement[];
}

export default async function CardsPage() {
  if (isDemoMode()) {
    return (
      <main className="md:mx-auto md:max-w-[720px]">
        <ScreenHeader kicker="Cards" title="Cards & accounts" />
        <div className="mx-5 mt-4 rounded-[24px] border border-dashed border-divider px-5 py-6 md:mx-0">
          <p className="text-muted text-[12.5px]">
            Your linked cards and bank accounts appear here — spend per card, balances, and (once
            you add a card statement) dues and due dates. Sign in for real to see your own.
          </p>
        </div>
      </main>
    );
  }

  const supabase = await createClient();

  const { data: acctRaw } = await supabase
    .from('accounts')
    .select('id, display_name, kind, vendor, status, external_id')
    .in('kind', ['credit_card', 'bank'])
    .order('created_at');
  const accounts =
    (acctRaw as Array<{
      id: string;
      display_name: string;
      kind: string;
      vendor: string;
      status: string;
      external_id: string | null;
    }>) ?? [];

  // The broker account is labelled with the holder's own name — the same string a
  // bank puts on a self-transfer.
  const { data: holderRaw } = await supabase
    .from('accounts')
    .select('display_name')
    .eq('kind', 'broker')
    .limit(1)
    .maybeSingle();
  const holderName = (holderRaw as { display_name: string } | null)?.display_name ?? null;

  // Every row is needed to aggregate per account, and PostgREST caps a single
  // response at `max_rows` (1000 — supabase/config.toml). Without paging, the
  // oldest rows fell off silently and every figure below was understated.
  type TxnAggRow = {
    account_id: string;
    amount: number;
    direction: 'debit' | 'credit';
    txn_at: string;
    running_balance: number | null;
    ledger_seq: number | null;
    channel: string | null;
    merchant_raw: string | null;
  };
  const PAGE = 1000;
  const txns: TxnAggRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select(
        'account_id, amount, direction, txn_at, running_balance, ledger_seq, channel, merchant_raw',
      )
      .eq('excluded', false)
      // Same tiebreak as the dashboard's balance query (see the note there), so
      // the two screens can never disagree about an account's latest balance.
      .order('txn_at', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + PAGE - 1);
    if (error) {
      console.error('[cards] failed to page transactions:', error);
      break;
    }
    const batch = (data as TxnAggRow[]) ?? [];
    txns.push(...batch);
    if (batch.length < PAGE) break;
  }

  // Billing summaries (credit cards) — newest first, grouped per account.
  const { data: stmtRaw } = await supabase
    .from('card_statements')
    .select('account_id, period_start, period_end, total_due, min_due, due_date')
    .order('period_end', { ascending: false, nullsFirst: false });
  const stmtByAccount = new Map<string, Statement[]>();
  for (const s of (stmtRaw as Array<Statement & { account_id: string }>) ?? []) {
    const list = stmtByAccount.get(s.account_id) ?? [];
    list.push(s);
    stmtByAccount.set(s.account_id, list);
  }

  // Anything that identifies one of this user's own accounts, so a transfer to
  // themselves can be labelled instead of inflating an outflow figure. The broker
  // account carries the holder's real name, which is exactly how the bank
  // describes a self-transfer ("Account Holder").
  const ownRefs = [
    ...accounts.map((a) => a.external_id).filter((v): v is string => !!v),
    ...(holderName ? [holderName] : []),
  ];

  const aggs: AcctAgg[] = accounts.map((a) => {
    const mine = txns.filter((t) => t.account_id === a.id);
    const spend = mine
      .filter((t) => t.direction === 'debit')
      .reduce((s, t) => s + Math.abs(Number(t.amount)), 0);
    const debits = splitDebits(
      mine.map((t) => ({
        direction: t.direction,
        amount: t.amount,
        channel: t.channel,
        merchant: t.merchant_raw,
      })),
      ownRefs,
    );
    // newest first; closingBalance resolves a same-day tie rather than taking
    // whichever row the sort happened to put first (see lib/spend.ts).
    const balRows = mine.filter((t) => t.running_balance !== null);
    const withBal = balRows[0];
    return {
      statements: stmtByAccount.get(a.id) ?? [],
      debits,
      id: a.id,
      display_name: a.display_name,
      kind: a.kind,
      vendor: a.vendor,
      spend,
      count: mine.length,
      lastTxn: mine[0]?.txn_at ?? null,
      balance: closingBalance(balRows as Parameters<typeof closingBalance>[0]),
      balanceAsOf: withBal?.txn_at ?? null,
    };
  });

  const cards = aggs.filter((a) => a.kind === 'credit_card');
  const banks = aggs.filter((a) => a.kind === 'bank');
  const bankBalances = banks.filter((b) => b.balance !== null);
  const totalBalance = bankBalances.reduce((s, b) => s + (b.balance ?? 0), 0);

  return (
    <main className="md:mx-auto md:max-w-[720px]">
      <ScreenHeader kicker="Cards" title="Cards & accounts" />

      {accounts.length === 0 ? (
        <div className="mx-5 mt-4 rounded-[24px] border border-dashed border-divider px-5 py-6 md:mx-0">
          <p className="text-muted text-[12.5px]">
            No cards or accounts yet. Connect email in Settings and run a spend sync — cards and
            bank accounts are created automatically from your transaction alerts and statements.
          </p>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-6">
          {bankBalances.length > 0 && (
            <section className="mx-5 rounded-[28px] bg-surface px-6 pb-5 pt-5 md:mx-0">
              <div className="text-[12.5px] text-muted">Total bank balance</div>
              <div className="mt-1 font-heading text-[36px] leading-none tracking-tight md:text-[44px]">
                {inrWhole(totalBalance).replace(/\.00$/, '')}
              </div>
              <p className="text-muted mt-2 text-[11px]">
                Across {bankBalances.length} account{bankBalances.length === 1 ? '' : 's'}, each as
                of its latest statement/alert. Investment balances (PPF, FDs) aren&apos;t included yet.
              </p>
            </section>
          )}

          {cards.length > 0 && (
            <Section title="Credit cards" icon={<CreditCard size={18} strokeWidth={2.6} />}>
              {cards.map((c) => (
                <AccountCard key={c.id} a={c} />
              ))}
              {cards.every((c) => c.statements.length === 0) && (
                <p className="text-muted mt-1 px-1 text-[11.5px]">
                  Dues, due dates and reminders appear once you add a card statement (Settings → Bank
                  statements). Card alerts alone don&apos;t carry the due date.
                </p>
              )}
            </Section>
          )}

          {banks.length > 0 && (
            <Section title="Bank accounts" icon={<Landmark size={18} strokeWidth={2.6} />}>
              {banks.map((b) => (
                <AccountCard key={b.id} a={b} />
              ))}
            </Section>
          )}
        </div>
      )}
    </main>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mx-5 md:mx-0">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-accent-700">{icon}</span>
        <h3 className="text-[17px]">{title}</h3>
      </div>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

/**
 * "due in 5 days" / "due today" / "overdue by 3 days", or null when the date is
 * too far out (or so far past that the statement itself is stale — that case is
 * reported separately by `staleNote`, because a months-old due date tells you
 * our data stopped, not that the bill is unpaid).
 */
function dueReminder(dueDate: string): { text: string; tone: 'loss' | 'flat' } | null {
  const days = daysAgo(dueDate); // positive = in the past
  if (days < -7) return null;
  if (days < -1) return { text: `due in ${-days} days`, tone: 'flat' };
  if (days === -1) return { text: 'due tomorrow', tone: 'loss' };
  if (days === 0) return { text: 'due today', tone: 'loss' };
  if (days <= 60) return { text: `overdue by ${days} day${days === 1 ? '' : 's'}`, tone: 'loss' };
  return null;
}

function AccountCard({ a }: { a: AcctAgg }) {
  const isCard = a.kind === 'credit_card';
  const latest = a.statements[0];
  const reminder = latest?.due_date ? dueReminder(latest.due_date) : null;
  // How out of date the newest statement is. A months-old statement means our
  // ingestion stopped, not that the bill is outstanding — say so rather than
  // presenting its due date as if it were live.
  const staleNote = latest?.period_end ? stalenessLabel(latest.period_end) : null;
  const outstanding = latest?.total_due != null ? Number(latest.total_due) : 0;
  // 1a "dues first": the dark hero is the attention state, so earn it — a real
  // outstanding balance on a current statement. A ₹0 or ₹1 card, or one whose
  // last statement is six months old, is not what you need to look at today.
  const dark = isCard && outstanding > 0 && !staleNote;

  // Surface-agnostic: inside the dark hero, `.on-dark` re-tunes .text-muted and .rule.
  const history =
    a.statements.length > 0 ? (
      <details className="mt-3">
        <summary className="text-muted cursor-pointer text-[12px] font-semibold">
          Statement history · {a.statements.length}
        </summary>
        <div className="mt-2 flex flex-col gap-1">
          {a.statements.slice(0, 12).map((s, i) => (
            <div
              key={i}
              className="rule flex items-center justify-between py-1.5 text-[12px] first:border-t-0"
            >
              <span className="text-muted">
                {s.period_start ? `${istShortY(s.period_start)} – ` : ''}
                {s.period_end ? istShortY(s.period_end) : '—'}
              </span>
              <span className="font-semibold tabular-nums">
                {s.total_due !== null ? inrWhole(Number(s.total_due)) : '—'}
              </span>
            </div>
          ))}
        </div>
      </details>
    ) : null;

  if (dark) {
    return (
      <div className="on-dark elev-md rounded-[28px] bg-text px-5 py-5">
        <div className="flex items-start justify-between gap-3">
          <div className="kicker">{a.display_name}</div>
          {reminder && (
            <span className={`tag ${reminder.tone === 'loss' ? 'tag-accent' : 'tag-neutral'}`}>
              {reminder.text}
            </span>
          )}
        </div>
        <div className="mt-2 font-heading text-[34px] leading-none tabular-nums">
          {inrWhole(Number(latest.total_due))}
        </div>
        <div className="mt-1.5 text-[12.5px] font-semibold text-accent-300">
          Total due{latest.due_date ? ` · pay by ${istShortY(latest.due_date)}` : ''}
          {latest.min_due !== null ? (
            <span className="text-muted"> · min {inrWhole(Number(latest.min_due))}</span>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <span className="tag tag-neutral">Spent {inrCompact(a.spend)}</span>
          <span className="tag tag-neutral">{a.count} txns</span>
          {a.lastTxn && <span className="tag tag-neutral">last {istShortY(a.lastTxn)}</span>}
        </div>
        {history}
      </div>
    );
  }

  const balanceStale = a.balanceAsOf ? stalenessLabel(a.balanceAsOf) : null;

  return (
    <div className="panel">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold">{a.display_name}</div>
          <div className="text-muted text-[11px] capitalize">{a.vendor}</div>
          {isCard && latest && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11.5px] font-semibold">
                {outstanding > 0 ? `${inrWhole(outstanding)} due` : 'Nothing due'}
                {latest.due_date ? ` · ${istShortY(latest.due_date)}` : ''}
              </span>
              {reminder && (
                <span className={`tag ${reminder.tone === 'loss' ? 'tag-accent' : 'tag-neutral'}`}>
                  {reminder.text}
                </span>
              )}
            </div>
          )}
          {staleNote && (
            <div className="text-muted mt-1 text-[11px]">Latest statement is {staleNote}</div>
          )}
        </div>
        {a.balance !== null && (
          <div className="flex-none text-right">
            <div className="text-muted text-[10.5px]">Balance</div>
            <div className="text-[15px] font-semibold tabular-nums">{inrWhole(a.balance)}</div>
            {a.balanceAsOf && (
              <div className={`text-[10px] ${balanceStale ? 'text-accent-700' : 'text-muted'}`}>
                as of {istShortY(a.balanceAsOf)}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap gap-[10px]">
        {/* A bank account's debits are mostly not spending — on this data every
            rupee leaving HDFC A/c is a transfer to the holder's own SBI account,
            which then shows again as UPI spend there. One "debited" total quietly
            counted those rupees twice, so the two are split. */}
        <StatPill
          label={isCard ? 'Spent (tracked)' : 'Spent'}
          value={inrCompact(isCard ? a.spend : a.debits.spent)}
        />
        {!isCard && a.debits.transfersOut > 0 && (
          <StatPill
            label={a.debits.selfTransfers > a.debits.transfersOut / 2 ? 'Moved to own a/cs' : 'Transfers out'}
            value={inrCompact(a.debits.transfersOut)}
            delta={
              a.debits.selfTransfers > 0 && a.debits.selfTransfers < a.debits.transfersOut
                ? `${inrCompact(a.debits.selfTransfers)} to yourself`
                : undefined
            }
          />
        )}
        <StatPill label="Transactions" value={String(a.count)} />
        {a.lastTxn && <StatPill label="Last activity" value={istShortY(a.lastTxn)} />}
      </div>
      {history}
    </div>
  );
}
