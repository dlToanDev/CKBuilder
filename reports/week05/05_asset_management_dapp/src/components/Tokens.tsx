import { useState } from "react";
import { useApp } from "../state/context";
import { formatCkb, formatUnits, parseRecipient, parseUnits, shortHex } from "../services/format";
import { buildTokenTransfer, groupTokens, type TokenBalance } from "../services/tokens";
import { canStart } from "../state/txFlow";
import { Badge, Empty, ErrorNote, Loading } from "./common";

export function Tokens() {
  const { summary, loading, loadError, mode, refresh } = useApp();
  if (mode === "disconnected") return <Empty>Connect the dev wallet or watch an address.</Empty>;
  if (loadError) return <ErrorNote error={loadError} onRetry={refresh} />;
  if (loading || !summary) return <Loading what="token cells" />;
  const tokens = groupTokens(summary.cells);

  return (
    <div className="grid">
      <section className="card span2" aria-labelledby="tl">
        <h2 id="tl">Token balances</h2>
        {tokens.length === 0 ? <Empty>No sUDT or xUDT cells for this account.</Empty> : (
          <table>
            <thead><tr><th>Token</th><th>Standard</th><th>Balance</th><th>Cells</th><th>Type hash</th></tr></thead>
            <tbody>
              {tokens.map(t => (
                <tr key={t.typeHash}>
                  <td><strong>{t.meta?.symbol ?? "Unknown"}</strong> <span className="muted small">{t.meta?.name ?? "no metadata: raw units shown"}</span></td>
                  <td>{t.standard}{t.xudtFlags && <span className="muted small"> flags {t.xudtFlags}{t.xudtFlags === "0x00000000" ? " (no extensions)" : ""}</span>}</td>
                  <td className="num">{t.meta ? formatUnits(t.amount, t.meta.decimals) : t.amount.toString()}</td>
                  <td className="num">{t.cells}</td>
                  <td><code title={t.typeHash}>{shortHex(t.typeHash)}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted small">Tokens are identified by the full type script hash (code hash + hash type + args), never by symbol.</p>
      </section>
      {tokens.length > 0 && <TransferForm tokens={tokens} />}
    </div>
  );
}

function TransferForm({ tokens }: { tokens: TokenBalance[] }) {
  const { client, signer, mode, tx } = useApp();
  const [selected, setSelected] = useState<string>(tokens[0].typeHash);
  const [recipient, setRecipient] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string>();
  const token = tokens.find(t => t.typeHash === selected) ?? tokens[0];
  const decimals = token.meta?.decimals ?? 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!client || !signer) return setError("Connect the dev wallet to transfer");
    try {
      const units = parseUnits(amount, decimals);
      if (units === 0n) throw new Error("Amount must be greater than zero");
      if (units > token.amount) throw new Error("Amount exceeds balance");
      const to = await parseRecipient(client, recipient);
      const symbol = token.meta?.symbol ?? "units";
      await tx.prepare(`Transfer ${amount} ${symbol}`, async () => {
        const p = await buildTokenTransfer(signer, token, to.script, units);
        return {
          tx: p.tx,
          summary: [
            ["Token", `${symbol} (${token.standard}) ${shortHex(token.typeHash)}`],
            ["Amount", `${formatUnits(units, decimals)} ${symbol} (${units} base units)`],
            ["Recipient", to.toString()],
            ["Token change to you", `${formatUnits(p.change, decimals)} ${symbol}`],
            ["Inputs / outputs", `${p.tx.inputs.length} (${p.tokenInputs} token) / ${p.tx.outputs.length}`],
            ["Capacity in → out", `${formatCkb(p.inputsCapacity)} → ${formatCkb(p.outputsCapacity)}`],
            ["Network fee", formatCkb(p.fee)],
          ],
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section className="card span2" aria-labelledby="tf">
      <h2 id="tf">Transfer tokens {mode === "watch" && <Badge tone="info">watch-only: signing disabled</Badge>}</h2>
      <form onSubmit={submit} className="form" noValidate>
        <label className="field">
          <span>Token</span>
          <select value={selected} onChange={e => setSelected(e.target.value)}>
            {tokens.map(t => <option key={t.typeHash} value={t.typeHash}>{t.meta?.symbol ?? shortHex(t.typeHash)} ({t.standard})</option>)}
          </select>
        </label>
        <label className="field">
          <span>Recipient address</span>
          <input value={recipient} onChange={e => setRecipient(e.target.value)} placeholder="ckt1…" autoComplete="off" spellCheck={false} required />
        </label>
        <label className="field">
          <span>Amount ({decimals} decimals, balance {token.meta ? formatUnits(token.amount, decimals) : token.amount.toString()})</span>
          <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" placeholder="0.0" required />
        </label>
        {error && <div className="note error" role="alert">{error}</div>}
        <button className="primary" type="submit" disabled={mode !== "wallet" || !canStart(tx.state.phase)}>Review transfer</button>
      </form>
    </section>
  );
}
