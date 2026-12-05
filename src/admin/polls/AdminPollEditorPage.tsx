import { ArrowLeft, Lock, Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { PollPhaseBadge } from "../../components/civic/PollPhaseBadge";
import { PollResults } from "../../components/civic/PollResults";
import { fetchBarangays } from "../../lib/auth/api";
import type { Barangay } from "../../lib/auth/types";
import {
  MAX_POLL_OPTIONS,
  closePollNow,
  deletePoll,
  emptyPoll,
  fetchPoll,
  fetchResults,
  fetchResultsByBarangay,
  pollInput,
  pollPhase,
  savePoll,
  validatePoll,
} from "../../lib/civic/polls";
import { moveItem } from "../../lib/civic/services";
import type {
  BarangayResult,
  PollDetail,
  PollInput,
  PollResult,
} from "../../lib/civic/types";
import { formatDateTime } from "../../lib/format";
import { translateServerError } from "../../lib/serverErrors";
import { useAsyncData } from "../../lib/useAsyncData";
import { ItemButtons } from "../services/AdminServicesPage";

/** /admin/polls/new and /admin/polls/:id */
export function AdminPollEditorPage() {
  const { t } = useTranslation();
  const { id = "new" } = useParams();
  const isNew = id === "new";
  const location = useLocation();
  const poll = useAsyncData(
    () => (isNew ? Promise.resolve(null) : fetchPoll(id)),
    [id],
  );
  const barangays = useAsyncData(fetchBarangays, []);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  // A new poll navigates from /new to its id while the page stays mounted.
  const created =
    (location.state as { created?: number } | null)?.created ?? null;
  const locked = (poll.data?.vote_count ?? 0) > 0;

  return (
    <section className="stack">
      <Link to="/admin/polls" className="back-link with-icon">
        <ArrowLeft size={18} aria-hidden="true" />
        {t("admin.polls.back")}
      </Link>
      <header className="page-header">
        <h1>{isNew ? t("admin.polls.newPoll") : t("admin.polls.editPoll")}</h1>
      </header>
      {(savedAt ?? created) !== null && (
        <p className="alert alert--success small" role="status">
          {t("admin.polls.saved")}
        </p>
      )}
      {poll.error && (
        <div className="alert alert--error" role="alert">
          <p>{poll.error}</p>
          <button
            type="button"
            className="button button--small"
            onClick={poll.reload}
          >
            {t("common.tryAgain")}
          </button>
        </div>
      )}
      {!isNew && !poll.loading && !poll.error && !poll.data && (
        <p className="card">{t("admin.polls.notFound")}</p>
      )}
      {(isNew || poll.data) && (
        <div className="two-column">
          {locked && poll.data ? (
            <LockedPoll
              poll={poll.data}
              barangays={barangays.data ?? []}
              onClosed={poll.reload}
            />
          ) : (
            <PollForm
              key={poll.data?.id ?? "new"}
              poll={poll.data}
              barangays={barangays.data ?? []}
              onSaved={() => {
                setSavedAt(Date.now());
                poll.reload();
              }}
            />
          )}
          {poll.data ? (
            <AdminResults poll={poll.data} />
          ) : (
            <p className="card muted">{t("admin.polls.saveFirst")}</p>
          )}
        </div>
      )}
    </section>
  );
}

function PollForm({
  poll,
  barangays,
  onSaved,
}: {
  poll: PollDetail | null;
  barangays: Barangay[];
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [input, setInput] = useState<PollInput>(
    poll ? pollInput(poll) : emptyPoll(),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof PollInput>(key: K, value: PollInput[K]) =>
    setInput((i) => ({ ...i, [key]: value }));
  const setOption = (index: number, value: string) =>
    set(
      "options",
      input.options.map((o, i) => (i === index ? value : o)),
    );
  const toggleBarangay = (id: number) =>
    set(
      "targetBarangayIds",
      input.targetBarangayIds.includes(id)
        ? input.targetBarangayIds.filter((b) => b !== id)
        : [...input.targetBarangayIds, id],
    );

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problem = validatePoll(input);
    setError(problem);
    if (problem) return;
    setBusy(true);
    try {
      const id = await savePoll(input, poll?.id ?? null);
      if (poll) onSaved();
      else
        navigate(`/admin/polls/${id}`, {
          replace: true,
          state: { created: Date.now() },
        });
    } catch (err) {
      setError(
        err instanceof Error
          ? translateServerError(err.message)
          : t("admin.polls.notSaved"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!poll || !window.confirm(t("admin.polls.deleteConfirm"))) return;
    setBusy(true);
    try {
      await deletePoll(poll.id);
      navigate("/admin/polls", { replace: true });
    } catch (err) {
      setError(
        err instanceof Error
          ? translateServerError(err.message)
          : t("admin.polls.notSaved"),
      );
      setBusy(false);
    }
  }

  return (
    <form
      className="card stack"
      onSubmit={submit}
      aria-labelledby="poll-form-title"
      noValidate
    >
      <h2 id="poll-form-title">{t("admin.polls.details")}</h2>
      <label className="field">
        <span>{t("admin.polls.question")}</span>
        <input
          value={input.question}
          maxLength={300}
          onChange={(e) => set("question", e.target.value)}
        />
      </label>
      <label className="field">
        <span>{t("admin.polls.description")}</span>
        <textarea
          rows={3}
          value={input.description}
          maxLength={1000}
          onChange={(e) => set("description", e.target.value)}
        />
      </label>

      <fieldset className="stack-tight">
        <legend>{t("admin.polls.options", { max: MAX_POLL_OPTIONS })}</legend>
        <ol className="editable-list">
          {input.options.map((option, index) => {
            const label = t("admin.polls.optionLabel", { number: index + 1 });
            return (
              <li key={index} className="editable-list__item">
                <label className="field">
                  <span>{label}</span>
                  <input
                    value={option}
                    maxLength={150}
                    onChange={(e) => setOption(index, e.target.value)}
                  />
                </label>
                <ItemButtons
                  item={label}
                  index={index}
                  count={input.options.length}
                  onMove={(d) =>
                    set("options", moveItem(input.options, index, d))
                  }
                  onRemove={() =>
                    set(
                      "options",
                      input.options.filter((_, i) => i !== index),
                    )
                  }
                />
              </li>
            );
          })}
        </ol>
        <div className="button-row">
          <button
            type="button"
            className="button button--small with-icon"
            disabled={input.options.length >= MAX_POLL_OPTIONS}
            onClick={() => set("options", [...input.options, ""])}
          >
            <Plus size={16} aria-hidden="true" />
            {t("admin.polls.addOption")}
          </button>
        </div>
      </fieldset>

      <fieldset className="segmented">
        <legend>{t("admin.polls.audience")}</legend>
        <label className="segmented__option">
          <input
            type="radio"
            name="audience"
            checked={input.allBarangays}
            onChange={() => set("allBarangays", true)}
          />
          {t("admin.announcements.allBarangays")}
        </label>
        <label className="segmented__option">
          <input
            type="radio"
            name="audience"
            checked={!input.allBarangays}
            onChange={() => set("allBarangays", false)}
          />
          {t("admin.announcements.selectedBarangays")}
        </label>
      </fieldset>
      {!input.allBarangays && (
        <fieldset className="checkbox-grid">
          <legend>{t("admin.announcements.barangays")}</legend>
          {barangays.map((b) => (
            <label key={b.id} className="checkbox">
              <input
                type="checkbox"
                checked={input.targetBarangayIds.includes(b.id)}
                onChange={() => toggleBarangay(b.id)}
              />
              <span>{b.name}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="date-fields">
        <label className="field">
          <span>{t("admin.polls.opensAt")}</span>
          <input
            type="datetime-local"
            value={input.opensAt}
            onChange={(e) => set("opensAt", e.target.value)}
          />
        </label>
        <label className="field">
          <span>{t("admin.polls.closesAt")}</span>
          <input
            type="datetime-local"
            value={input.closesAt}
            onChange={(e) => set("closesAt", e.target.value)}
          />
        </label>
      </div>
      <p className="muted small">{t("admin.polls.timeNote")}</p>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={input.isPublished}
          onChange={(e) => set("isPublished", e.target.checked)}
        />
        <span>{t("admin.polls.isPublished")}</span>
      </label>
      <p className="muted small">{t("admin.polls.lockNote")}</p>

      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      <div className="button-row">
        <button
          type="submit"
          className="button button--primary"
          disabled={busy}
        >
          {busy ? t("admin.polls.saving") : t("admin.polls.save")}
        </button>
        {poll && (
          <button
            type="button"
            className="button button--danger with-icon"
            disabled={busy}
            onClick={() => void remove()}
          >
            <Trash2 size={16} aria-hidden="true" />
            {t("admin.polls.delete")}
          </button>
        )}
      </div>
    </form>
  );
}

/** A poll with votes: read-only, and it can only be closed early. */
function LockedPoll({
  poll,
  barangays,
  onClosed,
}: {
  poll: PollDetail;
  barangays: Barangay[];
  onClosed: () => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const names = new Map(barangays.map((b) => [b.id, b.name]));
  const phase = pollPhase(poll);

  async function close() {
    if (!window.confirm(t("admin.polls.closeConfirm"))) return;
    setBusy(true);
    setError(null);
    try {
      await closePollNow(poll.id);
      onClosed();
    } catch (err) {
      setError(
        err instanceof Error
          ? translateServerError(err.message)
          : t("admin.polls.notSaved"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack" aria-labelledby="locked-title">
      <h2 id="locked-title" className="with-icon">
        <Lock size={20} aria-hidden="true" />
        {t("admin.polls.lockedTitle")}
      </h2>
      <p className="muted small">{t("admin.polls.lockedNote")}</p>
      <p className="badge-row">
        <PollPhaseBadge phase={phase} />
      </p>
      <p>
        <strong>{poll.question}</strong>
      </p>
      {poll.description && <p>{poll.description}</p>}
      <ol className="poll-option-list">
        {poll.options.map((o) => (
          <li key={o.id}>{o.label}</li>
        ))}
      </ol>
      <dl className="service-facts">
        <div>
          <dt>{t("admin.polls.audience")}</dt>
          <dd>
            {poll.target_barangay_ids.length === 0
              ? t("admin.announcements.allBarangays")
              : poll.target_barangay_ids
                  .map((id) => names.get(id) ?? id)
                  .join(", ")}
          </dd>
        </div>
        <div>
          <dt>{t("admin.polls.opensAt")}</dt>
          <dd>{formatDateTime(poll.opens_at)}</dd>
        </div>
        <div>
          <dt>{t("admin.polls.closesAt")}</dt>
          <dd>{formatDateTime(poll.closes_at)}</dd>
        </div>
      </dl>
      {error && (
        <p className="alert alert--error small" role="alert">
          {error}
        </p>
      )}
      {phase === "open" && (
        <div className="button-row">
          <button
            type="button"
            className="button button--danger with-icon"
            disabled={busy}
            onClick={() => void close()}
          >
            <Lock size={16} aria-hidden="true" />
            {t("admin.polls.closeNow")}
          </button>
        </div>
      )}
    </section>
  );
}

function AdminResults({ poll }: { poll: PollDetail }) {
  const { t } = useTranslation();
  const results = useAsyncData(
    () => fetchResults(poll.id),
    [poll.id, poll.updated_at],
  );
  const byBarangay = useAsyncData(
    () => fetchResultsByBarangay(poll.id),
    [poll.id, poll.updated_at],
  );
  return (
    <section className="card stack" aria-labelledby="admin-results-title">
      <h2 id="admin-results-title">{t("admin.polls.results")}</h2>
      <p className="muted small">{t("admin.polls.secretNote")}</p>
      {(results.error || byBarangay.error) && (
        <p className="alert alert--error small" role="alert">
          {results.error ?? byBarangay.error}
        </p>
      )}
      {results.data && <PollResults results={results.data} />}
      {results.data && byBarangay.data && (
        <BarangayTable options={results.data} rows={byBarangay.data} />
      )}
    </section>
  );
}

/** Totals per barangay (rows) and option (columns); counts only. */
export function BarangayTable({
  options,
  rows,
}: {
  options: PollResult[];
  rows: BarangayResult[];
}) {
  const { t } = useTranslation();
  if (rows.length === 0)
    return <p className="muted small">{t("admin.polls.noVotesYet")}</p>;
  const groups = new Map<
    string,
    { name: string; votes: Map<string, number> }
  >();
  for (const row of rows) {
    const key = row.barangay_id === null ? "grouped" : String(row.barangay_id);
    const group = groups.get(key) ?? {
      name: row.barangay_name ?? t("admin.polls.groupedBarangays"),
      votes: new Map(),
    };
    group.votes.set(
      row.option_id,
      (group.votes.get(row.option_id) ?? 0) + row.votes,
    );
    groups.set(key, group);
  }
  return (
    <div className="stack-tight">
      <div className="table-wrap">
        <table className="data-table">
          <caption>{t("admin.polls.byBarangay")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("admin.polls.barangay")}</th>
              {options.map((o) => (
                <th key={o.option_id} scope="col">
                  {o.label}
                </th>
              ))}
              <th scope="col">{t("admin.polls.total")}</th>
            </tr>
          </thead>
          <tbody>
            {[...groups.entries()].map(([key, group]) => (
              <tr key={key}>
                <th scope="row">{group.name}</th>
                {options.map((o) => (
                  <td key={o.option_id}>{group.votes.get(o.option_id) ?? 0}</td>
                ))}
                <td>{[...group.votes.values()].reduce((a, b) => a + b, 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">{t("admin.polls.groupedNote")}</p>
    </div>
  );
}
