"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import clsx from "clsx";
import { Lightbulb, Volume2 } from "lucide-react";
import { romajiToKana } from "@/lib/core/romaji";
import { TopBar } from "@/components/TopBar";
import { Button, Card, Pill, Progress } from "@/components/ui";
import { AidedInput } from "@/components/AidedInput";
import { Feedback } from "@/components/Exercise";
import { Mascot } from "@/components/Mascot";
import { sentenceText } from "@/components/Reader";
import { nextRev, useApp, type StoredCard } from "@/lib/store";
import { useActive, useStats } from "@/lib/hooks";
import { buildDeck, type DeckCard } from "@/lib/deck";
import { formatInterval, preview, review, Rating, State, timestamp, type Grade } from "@/lib/core/fsrs";
import { judgeTyped, type Verdict } from "@/lib/core/answer";
import { shouldOfferMnemonic } from "@/lib/core/leech";
import { useL } from "@/lib/l10n";
import { speak } from "@/lib/speech";
import { LANG_FONT, LANG_VAR } from "@/lib/langStyle";
import { journalReviewLog } from "@/lib/sync";
import { clockElapsed, clockMinutes, clockStarted, clockTick } from "@/lib/core/activeTime";

/** A card rated "again" comes back once at the end of the same run, with its updated schedule. */
type QueueCard = DeckCard & { requeued?: boolean };

const GRADE_KEYS = ["again", "hard", "good", "easy"] as const;

export default function ReviewRun() {
  const t = useTranslations("review");
  const router = useRouter();
  const L = useL();
  const app = useApp();
  const { code, langName } = useActive();
  const stats = useStats(code);
  const [deck] = useState(() => buildDeck(code, app.wordStatus, app.silent, Math.min(8, Math.max(4, stats.sessionCards)), new Date(), app.cards, app.customWords));
  const [queue, setQueue] = useState<QueueCard[]>(deck);
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [typed, setTyped] = useState("");
  const [verdict, setVerdict] = useState<Verdict | null>(null);
  const [showMn, setShowMn] = useState(false);
  const [tally, setTally] = useState({ again: 0, ok: 0 });

  const card = queue[i];
  const clock = useRef(clockStarted(Date.now()));
  const marked = useRef(false);
  // Count study time only while the page is visible.
  useEffect(() => {
    const onVisibility = () => { clock.current = clockTick(clock.current, document.visibilityState === "visible", Date.now()); };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  const minutes = clockMinutes(clockElapsed(clock.current, Date.now()));
  // The session counts as done as soon as the last card is rated, even if the page is closed right there.
  useEffect(() => {
    if (card || marked.current || !deck.length) return;
    marked.current = true;
    useApp.getState().markDone("B", minutes, code);
  }, [card, deck.length, minutes, code]);
  const shownAt = useRef(Date.now());
  const shownNow = useMemo(() => new Date(), [i]); // eslint-disable-line react-hooks/exhaustive-deps
  const options = useMemo(() => (card ? preview(card.card, shownNow) : []), [card, shownNow]);
  useEffect(() => {
    shownAt.current = Date.now();
  }, [card?.id]);
  useEffect(() => {
    setTyped(card?.type === "E" ? card.error!.wrong : "");
  }, [card?.id, card?.type, card?.error]);

  if (!card) {
    const empty = deck.length === 0;
    return (
      <div className="flex min-h-dvh flex-col items-center px-5 pb-8 pt-16 text-center">
        <Mascot mood={empty ? "rest" : "celebrate"} size={112} accent={LANG_VAR[code]} />
        <h1 className="mt-4 text-2xl font-bold">{empty ? t("noneTitle") : t("doneTitle")}</h1>
        <p className="mt-1 text-ink-2">{empty ? t("noneSub") : t("doneSub", { n: deck.length, ok: tally.ok })}</p>
        <div className="flex-1" />
        <Button block onClick={() => router.push(empty ? "/review" : "/today")}>{t("backHome")}</Button>
      </div>
    );
  }

  const typedCard = card.type === "R3" || card.type === "K" || card.type === "E";
  const answer = card.type === "K" ? card.word.reading! : card.type === "E" ? card.error!.right : card.word.lemma;
  const flip = () => {
    if (card.type === "E") {
      const verdicts = [card.error!.right, ...(card.error!.accept ?? [])].map((expected) => judgeTyped(typed, expected));
      setVerdict(verdicts.includes("correct") ? "correct" : verdicts.includes("near") ? "near" : "wrong");
    } else if (typedCard) {
      setVerdict(judgeTyped(card.type === "K" ? romajiToKana(typed) : typed, answer));
    }
    setFlipped(true);
  };
  const rate = (g: Grade, k: (typeof GRADE_KEYS)[number]) => {
    // Schedule from the moment of rating, not from when the card was shown: a card opened before
    // midnight and rated after it must carry the new day's timestamp. The same moment versions the card.
    const ratedAt = new Date();
    const before = useApp.getState();
    // The queue can outlive a pull. Rate the current schedule, including any review
    // adopted since this card was shown, and advance its logical revision.
    const current = before.cards.find((item) => item.lang === code && item.wordId === card.word.id && item.type === card.type) ?? card;
    const updatedCard: StoredCard = {
      id: `${code}:${card.type}:${card.word.id}`,
      lang: code,
      wordId: card.word.id,
      type: card.type,
      lapses: current.lapses + (k === "again" ? 1 : 0),
      card: review(current.card, g, ratedAt),
      rev: nextRev(current.rev ?? timestamp(current.card.last_review), ratedAt.getTime()),
      dev: before.deviceId,
    };
    before.set({
      cards: [...before.cards.filter((item) => !(item.lang === code && item.wordId === card.word.id && item.type === card.type)), updatedCard],
    });
    useApp.getState().recordReview(code, g !== Rating.Again);
    // The card and the log travel through the owner's journal and are retried until the cloud takes them.
    if (before.ownerId) {
      useApp.setState({ outbox: journalReviewLog(useApp.getState().outbox, before.ownerId, {
        user_id: before.ownerId,
        language: code,
        card_type: card.type,
        target_id: card.word.id,
        rating: g,
        elapsed_ms: Math.max(0, Date.now() - shownAt.current),
        reviewed_at: ratedAt.toISOString(),
      }, ratedAt.getTime()) });
    }
    setTally((x) => ({ again: x.again + (k === "again" ? 1 : 0), ok: x.ok + (k === "again" ? 0 : 1) }));
    if (k === "again" && !card.requeued) {
      setQueue((q) => [...q, { ...card, lapses: updatedCard.lapses, card: updatedCard.card, rev: updatedCard.rev, dev: updatedCard.dev, requeued: true }]);
    }
    setI(i + 1);
    setFlipped(false);
    setTyped("");
    setVerdict(null);
    setShowMn(false);
  };
  const leech = shouldOfferMnemonic(card.lapses);
  const font = LANG_FONT[code];
  const article = card.word.gender ? (code === "fr" ? (card.word.gender === "m" ? "le" : "la") : card.word.gender === "m" ? "el" : "la") : "";

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar where={t("runWhere", { lang: langName, i: i + 1, n: queue.length })} close={() => router.push("/review")} right={<span className="pr-3 text-xs text-ink-3">{t("autosaved")}</span>} />
      <div className="px-5"><Progress value={i / queue.length} tone="sound" /></div>
      <div className="flex flex-1 flex-col px-5 pb-6 pt-4">
        <div className="flex items-center gap-2">
          <Pill tone={card.type === "E" ? "output" : "sound"}>{t(`type_${card.type}`)}</Pill>
          {leech && <Pill tone="output">{t("leech")}</Pill>}
        </div>

        <Card className="mt-3 flex min-h-56 flex-col items-center justify-center p-6 text-center">
          {card.type === "R1" && <p className={clsx("text-4xl font-bold", font)}>{card.word.lemma}</p>}
          {card.type === "K" && <p className={clsx("text-4xl font-bold", font)}>{card.word.lemma}</p>}
          {card.type === "R2" && (
            <button onClick={() => speak(card.word.lemma, code)} className="flex h-20 w-20 items-center justify-center rounded-full bg-sound-soft text-sound-ink" aria-label={t("listen")}>
              <Volume2 size={36} />
            </button>
          )}
          {card.type === "R3" && (
            <>
              <p className="text-2xl font-semibold">{L(card.word.gloss)}</p>
              {card.source && <p className={clsx("mt-3 text-sm text-ink-2", font)}>{sentenceText(card.source.s, code).replace(new RegExp(card.word.lemma.slice(0, 2) + "\\S*"), "＿＿")}</p>}
            </>
          )}
          {card.type === "G" && <p className={clsx("text-4xl font-bold", font)}>___ {card.word.lemma}</p>}
          {card.type === "E" && (
            <>
              <p className="text-xs text-ink-3">{t("fixThis")}</p>
              <p className={clsx("mt-2 text-2xl", font)}>{card.error!.wrong}</p>
            </>
          )}
          <p className="mt-3 text-xs text-ink-3">{t(`q_${card.type}`)}</p>

          {flipped && (
            <div className="mt-5 w-full animate-fade border-t border-line pt-4">
              <p className={clsx("text-2xl font-bold", font)}>
                {card.type === "G" ? `${article} ${card.word.lemma}` : card.type === "E" ? card.error!.right : card.type === "K" ? card.word.reading : card.word.lemma}
              </p>
              {card.word.reading && card.type !== "K" && card.word.reading !== card.word.lemma && <p className="font-jp text-ink-2">{card.word.reading}</p>}
              <p className="mt-1">{L(card.word.gloss)}</p>
              {card.source && <p className={clsx("mt-3 rounded-xl bg-surface-2 p-2 text-sm text-ink-2", font)}>“{sentenceText(card.source.s, code)}”</p>}
            </div>
          )}
        </Card>

        {typedCard && !flipped && (
          <div className="mt-4">
            <AidedInput lang={code} value={typed} onChange={setTyped} onEnter={flip} rows={card.type === "E" ? 2 : 1} submitOnEnter={card.type === "E"} placeholder={t("typeHere")} />
          </div>
        )}
        {card.type === "G" && !flipped && (
          <div className="mt-4 grid grid-cols-2 gap-2">
            {(code === "fr" ? ["le", "la"] : ["el", "la"]).map((a) => (
              <button key={a} onClick={() => { setVerdict(a === article ? "correct" : "wrong"); setFlipped(true); }} className="min-h-13 rounded-2xl bg-surface text-xl shadow-card">
                {a}
              </button>
            ))}
          </div>
        )}
        {verdict && <Feedback verdict={verdict} answer={card.type === "G" ? article : answer} />}

        {flipped && leech && (
          <div className="mt-3">
            {showMn ? (
              <Card tone="vocab" className="animate-rise text-sm text-vocab-ink">
                <p className="text-xs font-semibold">{t("mnemonic")}</p>
                <p className="mt-1">{L(card.word.mnemonic) || L({ zh: `把“${card.word.lemma}”的发音和“${card.word.gloss.zh}”编进一个画面（AI 草稿）`, en: `Link the sound of "${card.word.lemma}" to "${card.word.gloss.en}" in one image (AI draft)` })}</p>
              </Card>
            ) : (
              <button onClick={() => setShowMn(true)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-vocab text-sm text-vocab-ink">
                <Lightbulb size={16} /> {t("tryMnemonic")}
              </button>
            )}
          </div>
        )}

        <div className="flex-1" />
        {!flipped ? (
          card.type !== "G" && (
            <Button block tone="sound" className="mt-6" onClick={flip} disabled={typedCard && !typed.trim()}>
              {typedCard ? t("check") : t("show")}
            </Button>
          )
        ) : (
          <div className="mt-6 grid grid-cols-4 gap-2">
            {options.map((o, k) => (
              <button
                key={k}
                onClick={() => rate(o.grade, GRADE_KEYS[k])}
                className={clsx(
                  "flex min-h-16 flex-col items-center justify-center rounded-2xl text-sm font-semibold",
                  k === 0 ? "bg-bad-soft text-bad" : k === 1 ? "bg-near-soft text-near" : k === 2 ? "bg-ok-soft text-ok" : "bg-sound-soft text-sound-ink",
                  verdict && ((verdict === "wrong" && k === 0) || (verdict === "near" && k === 1) || (verdict === "correct" && k === 2)) && "ring-2 ring-ink",
                )}
              >
                {t(`g_${GRADE_KEYS[k]}`)}
                <span className="text-[11px] font-normal opacity-80">
                  {k === 0
                    // "Forgot" brings the card back once more in this run; on that repeat it waits until tomorrow like any other.
                    ? card.requeued ? t("untilTomorrow") : t("againInRun")
                    : o.card.state === State.Learning || o.card.state === State.Relearning
                      ? t("untilTomorrow")
                      : formatInterval(shownNow, o.due, app.uiLang)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
